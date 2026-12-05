// @ts-ignore
import { start } from 'monaco-editor/editor/editor.worker.start.js';
import { createTypeScriptWorkerLanguageService } from '@volar/monaco/worker';
import type { LanguageServiceEnvironment, LanguageServicePlugin } from '@volar/monaco/worker';
import { create as createTypeScriptServicePlugin } from 'volar-service-typescript';
import { createNpmFileSystem } from '@volar/jsdelivr';
import { createVueLanguageServicePlugins } from '@vue/language-service';
import { createVueLanguagePlugin } from '@vue/language-core';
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
  return createTypeScriptWorkerLanguageService({
    typescript: ts,
    compilerOptions,
    env,
    uriConverter: {
      asUri: (fileName) => URI.file(fileName),
      asFileName: (uri) => uri.fsPath,
    },
    workerContext: ctx,
    languagePlugins: [
      // VueCompilerOptions 交由语言插件内部补全默认值，仅指定 Vue 3 目标
      createVueLanguagePlugin(ts, compilerOptions, { target: 3 } as any, (uri) => uri.fsPath),
    ],
    languageServicePlugins: [
      ...createVueLanguageServicePlugins(ts),
      ...(createTypeScriptServicePlugin(ts) as LanguageServicePlugin[]),
    ],
  });
});
