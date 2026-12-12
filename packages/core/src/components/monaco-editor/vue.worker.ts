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
  // 关键：worker 模式下 volar 不像 LSP 模式那样自动补 allowNonTsExtensions，
  // 缺失会导致 .vue/.css 等非 TS 扩展名的相对导入解析失败（TS2307）
  allowNonTsExtensions: true,
  allowJs: true,
  checkJs: false,
  jsx: ts.JsxEmit.Preserve,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  target: ts.ScriptTarget.ESNext,
  // 不显式设置 lib：默认按 target 解析为 lib.esnext.full.d.ts（已含 DOM/WebWorker/
  // ScriptHost），volar sys 在浏览器会将其重定向到 jsDelivr 的 typescript/lib 读取；
  // 若显式传 lib 数组，TS 需 host.getDefaultLibLocation 定位（volar 未提供该方法），
  // 会因 lib 文件读取失败导致基础类型全灭、级联大量 TS2307。
  strict: false,
  skipLibCheck: true,
  noImplicitAny: false,
  esModuleInterop: true,
  isolatedModules: true,
} as unknown as ts.CompilerOptions;

// TS 构造 program host 时即从 sys 绑定 getDefaultLibLocation（默认 lib 文件的
// 定位基准）。TS 6 的浏览器 bundle 不提供 ts.sys（Node-only），此时跳过补丁——
// volar 的 sys 会把默认 lib 路径重定向到 jsDelivr 虚拟 node_modules（版本由
// 下方 env.fs 的 typescript 兜底保证与打包编译器一致）。
const tsSys = (ts as unknown as { sys?: { getDefaultLibLocation?: () => string } }).sys;
if (tsSys) {
  tsSys.getDefaultLibLocation = () => '/node_modules/typescript/lib';
}

const env: LanguageServiceEnvironment = {
  workspaceFolders: [URI.file('/')],
  // npm 包声明文件按需从 jsDelivr 拉取（离线时降级为无类型提示，不影响功能运行）。
  // typescript 版本兜底与 worker 内打包的 TS 保持一致：volar sys 读取默认 lib 文件
  // （lib.esnext.full.d.ts 等）走该版本，避免 latest 与本地编译器版本不匹配。
  fs: createNpmFileSystem(undefined, (pkgName) =>
    pkgName === 'typescript' && !dependencies[pkgName] ? '6.0.3' : dependencies[pkgName]
  ),
};

// ATA 感知 + 源文件感知的 host 修正。
// 提取为模块级命名函数：内联箭头函数曾被 rolldown tree-shake 掉实参属性。
const ataAwareSetup = ({
  language,
  project,
}: {
  language: { scripts: { get: (uri: unknown) => unknown } };
  project: unknown;
}) => {
  const tsHost = (project as { typescript?: Record<string, any> }).typescript;
  if (!tsHost) return;
  const URI_Ctor = URI;
  // 防御性覆盖：volar createLanguageServiceHost 的内部 host 原生已合成
  // sys.version（ATA 类型到达会触发 program 重建），此副本覆盖非必需、
  // 保留作为结构变化的兜底。实测关键修复是 asFileName posix 化与 @vue/* 注入。
  const sys = tsHost.sys;
  tsHost.getProjectVersion = () => {
    const files = tsHost.getScriptFileNames();
    let fp = 0;
    for (const f of files) {
      fp += Number(tsHost.getScriptVersion?.(f) ?? 0) || 0;
      fp += f.length;
    }
    return `${sys.version}:${files.length}:${fp}`;
  };

  // 源文件存在性兜底：镜像模型里有的文件一律当作存在。
  // volar 的模块解析器对 fileExists 是调用时才取 host 上的方法，这里的覆盖是生效的
  const lh = tsHost.languageServiceHost as Record<string, any> | undefined;
  if (lh) {
    const origFileExists = typeof lh.fileExists === 'function' ? lh.fileExists.bind(lh) : undefined;
    lh.fileExists = (fileName: string) => {
      if (language.scripts.get(URI_Ctor.file(fileName))) return true;
      return origFileExists ? origFileExists(fileName) : false;
    };
  }

  // TypeScript 解析相对导入前会先确认"所在目录存在"。volar 只给第二级起的目录做了登记，
  // 项目文件直接放在虚拟根目录 / 下时，根目录被登记成空串，于是 TS 认为 "/" 不存在，
  // 同一项目里的文件互相 import 全部报「找不到模块」，跳转定义、跨文件类型和补全也随之失效。
  // 必须补在 sys 上：volar 创建模块解析器时就把 host.directoryExists 绑定成了具体函数，
  // 之后再替换 host 上的同名方法，解析器看不到
  const origDirectoryExists =
    typeof sys.directoryExists === 'function' ? sys.directoryExists.bind(sys) : undefined;
  if (origDirectoryExists) {
    sys.directoryExists = (dirName: string) =>
      dirName === '/' ? true : origDirectoryExists(dirName);
  }

  // ATA 死锁缓解：递归预读 import-map 依赖（含类型依赖链）的 package.json 与
  // types 入口，把类型文件尽早写入 volar sys 缓存（触发 version++ 与懒加载）。
  // vue 类型链跨多层包（vue → @vue/runtime-dom → @vue/runtime-core → csstype），
  // 从 d.ts 内容提取裸导入逐层下探（深度 4）；vue 链的 @vue/* 注入同版本提示，
  // 避免逐层走 latest 解析。若负缓存已形成，由 env.ts 的定时 mirror touch 触发重试。
  const warmed = new Set<string>();
  const warmPkg = async (pkg: string, depth: number) => {
    if (warmed.has(pkg) || depth > 2 || !sys.readFile) return;
    warmed.add(pkg);
    const base = `/node_modules/${pkg}`;
    try {
      const pjRaw = await sys.readFile(`${base}/package.json`);
      if (!pjRaw) return;
      const pj = JSON.parse(pjRaw) as {
        types?: string;
        typings?: string;
        exports?: Record<string, unknown>;
      };
      const entries = [pj.types, pj.typings].filter((x): x is string => typeof x === 'string');
      const exp = pj.exports?.['.'] as { import?: { types?: string }; types?: string } | undefined;
      const importTypes = exp?.import?.types ?? exp?.types;
      if (typeof importTypes === 'string') entries.push(importTypes);
      for (const entry of entries) {
        const entryPath = `${base}/${entry.replace(/^\.\//, '')}`;
        const text = await sys.readFile(entryPath);
        if (text) {
          const bare = new Set<string>();
          for (const m of String(text).matchAll(/(?:from|import)\s+['"]([^'"]+?)['"]/g)) {
            const spec = m[1];
            if (/^[./]/.test(spec)) continue;
            bare.add(
              spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]
            );
          }
          for (const pkgName of bare) {
            await warmPkg(pkgName, depth + 1);
          }
        }
      }
    } catch {
      // 单个包预读失败忽略（离线降级）
    }
  };
  // vue 类型链的 @vue/* 同版本注入：避免逐层走 latest 解析。
  // 只对 Vue 3 生效：Vue 2 的类型都在 vue 包自身里，这些 @vue/* 包根本没有 2.x 的版本，
  // 按 2.x 的版本号去查只会每个包白报一个 404
  if (dependencies['vue'] && !dependencies['vue'].startsWith('2')) {
    const v = dependencies['vue'];
    for (const p of [
      '@vue/runtime-dom',
      '@vue/runtime-core',
      '@vue/shared',
      '@vue/compiler-dom',
      '@vue/compiler-core',
      '@vue/compiler-sfc',
    ]) {
      if (!dependencies[p]) dependencies[p] = v;
    }
  }
  const warmTimer = setTimeout(() => {
    for (const pkg of Object.keys(dependencies)) {
      void warmPkg(pkg, 0);
    }
  }, 1500);
  // worker 生命周期与自身一致，无需清理
  void warmTimer;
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
          // 关键：不能用 uri.fsPath——Windows 下 fsPath 返回反斜杠路径且
          // URI.file('/') 的 fsPath 为 '\'，会污染 volar sys 的 getCurrentDirectory
          // 与 TS 模块解析的路径拼接（node_modules 查找的 URI 构造错乱，
          // 查询静默失败 → 稳态 TS2307）。volar 内部约定使用 posix 斜杠路径。
          asFileName: (uri) => uri.path,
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
        setup: ataAwareSetup as any,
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
