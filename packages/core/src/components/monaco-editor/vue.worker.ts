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

// jsDelivr 全域名（cdn/data/fastly）在部分网络环境不可达，统一改写为国内可达源：
// - 文件内容：cdn/fastly.jsdelivr.net/npm/... → cdn.jsdmirror.com/npm/...（jsDelivr 文件镜像）
// - data.jsdelivr.com 元数据 API → registry.npmmirror.com（npm 文件镜像，含目录树 API）：
//   · /v1/package/resolve/npm/{name}@{tag} → /{name}/{tag}（取 manifest 的 version 字段）
//   · /v1/package/npm/{name}@{version}/flat → /{name}/{version}/files/（目录树）
//     并把 npmmirror 的树形结构转换为 jsDelivr 的 flat 格式（volar fs 的消费契约：
//     files[].name 以 / 开头，time/size 供 stat 使用）
type NpmMirrorNode = {
  path: string;
  type?: string;
  size?: number;
  lastModified?: string;
  files?: NpmMirrorNode[];
};

function treeToFlat(
  node: NpmMirrorNode,
  out: Array<{ name: string; time?: string; size?: number }> = []
) {
  for (const f of node.files ?? []) {
    if (f.type === 'directory') {
      treeToFlat(f, out);
    } else {
      out.push({ name: f.path, time: f.lastModified, size: f.size });
    }
  }
  return out;
}

globalThis.fetch = async (
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  try {
    const u = new URL(url);
    if (u.hostname === 'cdn.jsdelivr.net' || u.hostname === 'fastly.jsdelivr.net') {
      u.hostname = 'cdn.jsdmirror.com';
      return originalFetch(u.toString(), init);
    }
    if (u.hostname === 'data.jsdelivr.com') {
      // /v1/package/resolve/npm/{name}@{tag} → npmmirror dist-tag（取 version）。
      // {name} 允许含 / 以兼容 scoped 包（@scope/name@tag），取最后一个 @ 分隔
      const resolveMatch = u.pathname.match(/^\/v1\/package\/resolve\/npm\/(.+)$/);
      if (resolveMatch) {
        const pkgPath = resolveMatch[1];
        const at = pkgPath.lastIndexOf('@');
        const name = at > 0 ? pkgPath.slice(0, at) : pkgPath;
        const tag = at > 0 ? pkgPath.slice(at + 1) : 'latest';
        const res = await originalFetch(`https://registry.npmmirror.com/${name}/${tag}`);
        const body = res.ok ? JSON.stringify({ version: (await res.json()).version }) : '{}';
        return new Response(body, { status: 200, headers: { 'content-type': 'application/json' } });
      }
      // /v1/package/npm/{name}@{version}/flat → npmmirror 目录树转 jsdelivr flat
      const flatMatch = u.pathname.match(/^\/v1\/package\/npm\/([^/]+(?:\/[^/]+)?)@([^/]+)\/flat$/);
      if (flatMatch) {
        const res = await originalFetch(
          `https://registry.npmmirror.com/${flatMatch[1]}/${flatMatch[2]}/files/`
        );
        const body = res.ok
          ? JSON.stringify({ files: treeToFlat(await res.json()) })
          : JSON.stringify({ files: [] });
        return new Response(body, { status: 200, headers: { 'content-type': 'application/json' } });
      }
    }
  } catch {
    // 改写异常时按原 URL 继续（volar 对请求失败已有降级）
  }
  return originalFetch(input, init);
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

  // 源文件存在性兜底：内层 languageServiceHost 的 fileExists 基于 sys 注册表。
  // 注意：此覆盖写在展开副本上，volar 内部使用自身引用（相对导入的实际修复
  // 是模板 env.d.ts 的 declare module 通配声明）；保留作为结构变化兜底。
  const lh = tsHost.languageServiceHost as Record<string, any> | undefined;
  if (lh) {
    const origFileExists = typeof lh.fileExists === 'function' ? lh.fileExists.bind(lh) : undefined;
    lh.fileExists = (fileName: string) => {
      if (language.scripts.get(URI_Ctor.file(fileName))) return true;
      return origFileExists ? origFileExists(fileName) : false;
    };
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
  // vue 类型链的 @vue/* 同版本注入：避免逐层走 latest 解析
  if (dependencies['vue']) {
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
