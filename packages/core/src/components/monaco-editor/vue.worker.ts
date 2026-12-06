// process 垫片必须最先加载并显式调用（volar 依赖链在浏览器 worker 中访问 process.*）
import { installProcessShim } from './process-shim';
installProcessShim();
// @ts-ignore
import { start } from 'monaco-editor/editor/editor.worker.start.js';
import { WorkerLanguageService, createTypeScriptWorkerLanguageService } from '@volar/monaco/worker';
import type { LanguageServiceEnvironment, LanguageServicePlugin } from '@volar/monaco/worker';
import { create as createTypeScriptServicePlugin } from 'volar-service-typescript';
import { createNpmFileSystem } from '@volar/jsdelivr';
import { createVueLanguageServicePlugins } from '@vue/language-service';
import { createVueLanguagePlugin, getDefaultCompilerOptions } from '@vue/language-core';
import { URI } from 'vscode-uri';
import type * as monaco from 'monaco-editor';
// TypeScript 编译器直接打包进 worker，不再从 CDN 远程加载（离线可用、无供应链风险）
import * as ts from 'typescript';

const originalFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  const rewrite = (url: string) => {
    try {
      const u = new URL(url);
      if (u.hostname === 'cdn.jsdelivr.net') {
        u.hostname = 'fastly.jsdelivr.net';
        return u.toString();
      }
      return url;
    } catch {
      return url;
    }
  };

  if (typeof input === 'string') {
    return originalFetch(rewrite(input), init);
  }

  if (input instanceof URL) {
    return originalFetch(new URL(rewrite(input.toString())), init);
  }

  const req = input as Request;
  const nextUrl = rewrite(req.url);
  if (nextUrl === req.url) {
    return originalFetch(req, init);
  }
  return originalFetch(new Request(nextUrl, req.clone()), init);
};

// npm 包类型获取（ATA）的版本提示，来源为主线程同步的 import-map 解析结果
let dependencies: Record<string, string> = {};

self.addEventListener('message', (e: MessageEvent) => {
  const data = e.data as { __codeplayer_dependencies?: Record<string, string> } | undefined;
  if (data?.__codeplayer_dependencies) {
    dependencies = data.__codeplayer_dependencies;
  }
});

const compilerOptions = {
  ...ts.getDefaultCompilerOptions(),
  allowImportingTsExtensions: true,
  allowJs: true,
  checkJs: false,
  jsx: ts.JsxEmit.Preserve,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  target: ts.ScriptTarget.ESNext,
  strict: false,
  skipLibCheck: true,
  noImplicitAny: false,
  esModuleInterop: true,
  isolatedModules: true,
};

const env: LanguageServiceEnvironment = {
  workspaceFolders: [URI.file('/')],
  // npm 包声明文件按需从 jsDelivr 拉取（离线时降级为无类型提示，不影响功能运行）
  fs: createNpmFileSystem(undefined, (pkgName) => dependencies[pkgName]),
};

start((ctx: monaco.worker.IWorkerContext) => {
  // monaco 0.58 新协议：start 回调在 WebWorkerServer 构造函数内同步执行，此时外层
  // webWorkerServer 常量尚未完成赋值（TDZ），而 volar 服务初始化会同步查询
  // getProjectVersion → getMirrorModels → requestHandler，立即崩溃
  // （Cannot access 'n' before initialization）。因此把服务创建延迟到首次 RPC——
  // 消息分发都发生在 initialize() 返回之后，届时 requestHandler 已就绪。
  let service: WorkerLanguageService | null = null;
  const ensureService = () => {
    if (!service) {
      service = createTypeScriptWorkerLanguageService({
        typescript: ts,
        compilerOptions,
        env,
        uriConverter: {
          asUri: (fileName) => URI.file(fileName),
          asFileName: (uri) => uri.fsPath,
        },
        workerContext: ctx,
        languagePlugins: [
          // getDefaultCompilerOptions 填充全部 VueCompilerOptions 默认值（plugins/extensions/lib/macros 等），
          // 避免手传部分字段导致内部 .map()/.slice() 崩溃
          createVueLanguagePlugin(
            ts,
            compilerOptions,
            getDefaultCompilerOptions(3),
            (uri) => uri.fsPath
          ),
        ],
        languageServicePlugins: [
          // 浏览器端必须剔除 pug 相关插件：volar-service-pug 的 browser stub（empty.js）返回
          // { create: () => ({}) }，而 vue-template (jade) 初始化时会访问其实例的
          // provide['html/languageService'] → undefined → worker 启动即崩溃，全部补全失效。
          // 保留 vue-template (html)（Vue 模板内 HTML 补全的核心）。
          ...createVueLanguageServicePlugins(ts).filter(
            (p) => p.name !== 'vue-template (jade)' && p.name !== 'pug-beautify'
          ),
          ...(createTypeScriptServicePlugin(ts) as LanguageServicePlugin[]),
        ],
      });
    }
    return service;
  };

  // 仅暴露 WorkerLanguageService 的已知 RPC 方法名，避免拦截 then/getModels 等特殊属性
  const serviceMethods = Object.getOwnPropertyNames(WorkerLanguageService.prototype);
  return new Proxy(
    {},
    {
      get(_target, prop) {
        if (typeof prop === 'string' && serviceMethods.includes(prop)) {
          return (...args: unknown[]) => {
            const svc = ensureService() as unknown as Record<string, (...a: unknown[]) => unknown>;
            return svc[prop](...args);
          };
        }
        return undefined;
      },
    }
  ) as WorkerLanguageService;
});
