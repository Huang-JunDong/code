import { registerProviders } from '@volar/monaco';
import type { WorkerLanguageService } from '@volar/monaco/worker';
// activateMarkers / activateAutoInsertion 使用本地防护版：
// 上游实现对已销毁 model 访问 getVersionId 会抛 "Model is disposed!"（见 volar-activation.ts）
import { activateAutoInsertionSafe, activateMarkersSafe } from './volar-activation';
import { editor, languages, Uri } from 'monaco-editor';
import * as monaco from 'monaco-editor';
// monaco 0.58+：css/html/json 语言特性（补全/悬停/颜色/诊断）由各特性模块导入时自激活，
// 必须保留副作用导入（子路径按 exports map 书写：monaco-editor/languages/... → esm/vs/languages/...）
import 'monaco-editor/languages/features/css/register.js';
import 'monaco-editor/languages/features/html/register.js';
import 'monaco-editor/languages/features/json/register.js';
// 内置 typescript/javascript 模式的诊断开关（导入即自激活该特性）：
// 其 worker 没有 import-map 的类型映射，会对模板依赖（vue/arco 等）报
// 稳态的 TS2307「Cannot find module」——与 volar 的诊断冲突。这里仅保留
// 语法高亮，诊断全部交给 volar worker（下方 setDiagnosticsOptions 关闭）。
import {
  javascriptDefaults,
  typescriptDefaults,
} from 'monaco-editor/languages/features/typescript/register.js';
import editorWorker from 'monaco-editor/editor/editor.worker.js?worker';
import cssWorker from 'monaco-editor/language/css/css.worker.js?worker';
import htmlWorker from 'monaco-editor/language/html/html.worker.js?worker';
import jsonWorker from 'monaco-editor/language/json/json.worker.js?worker';
import tsWorker from 'monaco-editor/language/typescript/ts.worker.js?worker';
import * as onigasm from 'onigasm';
import onigasmWasm from 'onigasm/lib/onigasm.wasm?url';
import { effectScope, watchEffect } from 'vue';
import { getOrCreateModel } from './utils';
import { registerEmbeddedStyleColorProvider } from './color-provider';
import { registerVueTemplateCompletionFallback } from './vue-template-completions';
import { mergeCompletionResults } from './completion-merge';
import { startMonacoLocalization } from './localize';
import { Store } from '@/store';
import vueWorker from './vue.worker?worker';
import { getFileLanguage } from '@/compiler';
import { parseImportMapDependencies } from './import-map-deps';

let initted = false;
let wasmPromise: Promise<void> | undefined;

/**
 * 补全入口的统一收口，必须先于任何语言 provider 注册生效（包一层 monaco.languages.registerCompletionItemProvider）：
 *
 * 1. 去重与合并（mergeCompletionResults）：Monaco 会把同一语言上各个 provider 的结果直接拼接，
 *    不去重。语言服务里同一份补全会被多个插件各给一遍（TS 的语法层与语义层），模板区还叠加了
 *    离线兜底的静态属性表，于是列表里每项出现两三次。这里改成同一语言只向 Monaco 注册一个入口。
 *
 * 2. snippet 规则修正（同在 mergeCompletionResults 里）：部分语言服务适配层把 insertTextRules
 *    写死成 0，带 $1 占位符的 snippet 被当成纯文本插入。占位符在而规则不在的，补上 InsertAsSnippet。
 */
export function installSnippetNormalization() {
  const languagesApi = monaco.languages as any;
  const original = languagesApi.registerCompletionItemProvider;
  if (typeof original !== 'function' || original.__snippetPatched) return;

  // 按语言归组：同一语言下登记的各个 provider，以及对外注册的合并入口。
  // 不能按"选择器"原样归组——语言服务用的是数组选择器 ['vue','javascript','typescript']，
  // 内置 TS 模式与兜底表各用字符串，写法不同但落在同一种语言上
  const groups = new Map<string, { providers: Set<any>; merged: { dispose(): void } | null }>();

  // 选择器 → 它覆盖的语言 id 列表；归不了语言的（通配、按 scheme / pattern 匹配）返回 null，不合并
  const languagesOf = (selector: unknown): string[] | null => {
    if (typeof selector === 'string') return selector === '*' ? null : [selector];
    if (Array.isArray(selector)) {
      const out: string[] = [];
      for (const item of selector) {
        const ids = languagesOf(item);
        if (!ids) return null;
        out.push(...ids);
      }
      return out;
    }
    const language = (selector as { language?: unknown } | null)?.language;
    return typeof language === 'string' && language !== '*' ? [language] : null;
  };

  const mergedProviderFor = (language: string) => {
    const entry = groups.get(language);
    if (!entry) return null;
    // 每个补全项来自哪个 provider：resolveCompletionItem 要交回给它
    let owner = new WeakMap<object, any>();
    return {
      get triggerCharacters() {
        return [...entry.providers].flatMap((p) => p.triggerCharacters ?? []);
      },
      async provideCompletionItems(...args: any[]) {
        const snapshot = [...entry.providers];
        const results = await Promise.all(
          snapshot.map(async (p) => {
            try {
              return { provider: p, result: await p.provideCompletionItems(...args) };
            } catch {
              // 单个 provider 出错不影响其它 provider 的补全
              return { provider: p, result: undefined };
            }
          })
        );
        const merged = mergeCompletionResults(results);
        owner = merged.owner;
        return {
          suggestions: merged.suggestions,
          incomplete: merged.incomplete,
          dispose: merged.dispose,
        };
      },
      resolveCompletionItem(item: any, ...rest: any[]) {
        const p = owner.get(item);
        return typeof p?.resolveCompletionItem === 'function'
          ? p.resolveCompletionItem(item, ...rest)
          : item;
      },
    };
  };

  const patched = function (this: unknown, ...args: any[]) {
    const selector = args[0];
    const provider = args[1];
    const ids =
      provider && typeof provider.provideCompletionItems === 'function'
        ? languagesOf(selector)
        : null;
    if (!ids || ids.length === 0) {
      return original.apply(this, args);
    }
    const touched: string[] = [];
    for (const language of new Set(ids)) {
      let entry = groups.get(language);
      if (!entry) {
        entry = { providers: new Set<any>(), merged: null };
        groups.set(language, entry);
      }
      const group = entry;
      group.providers.add(provider);
      if (!group.merged) {
        group.merged = original.call(this, language, mergedProviderFor(language));
      }
      touched.push(language);
    }
    let done = false;
    return {
      dispose: () => {
        if (done) return;
        done = true;
        for (const language of touched) {
          const group = groups.get(language);
          if (!group) continue;
          group.providers.delete(provider);
          // 这个语言上已经没有任何 provider 了：对外注册的合并入口一并撤掉
          if (group.providers.size === 0) {
            group.merged?.dispose();
            groups.delete(language);
          }
        }
      },
    };
  };
  patched.__snippetPatched = true;
  try {
    languagesApi.registerCompletionItemProvider = patched;
  } catch {
    // languages 命名空间不可写时跳过兜底（仅影响补全去重与 snippet 占位符展示）
  }
}

// 文件 ↔ model 同步是模块级的（store 本身就是单例）。放进独立的 effect scope：
// 若直接在组件 setup 里调用 watchEffect，它会归首个组件实例的作用域管，
// 该实例一卸载它就被停掉；之后编辑器重建（开关代码区、跨移动端断点、翻转布局）
// 新增文件不再有 model、被删文件的 model 不再清理，语言服务读到的是过期的文件集
const modelSyncScope = effectScope(true);

export function initMonaco(store: Store) {
  if (initted) return;
  loadMonacoEnv(store);
  // 预热语法高亮用的 wasm：这里只负责提前发起，失败由组件挂载时的加载去处理
  loadWasm().catch(() => {});

  modelSyncScope.run(() => {
    watchEffect(() => {
      const files = store.files || {};
      const knownUris = new Set<string>();
      // 每个文件一个 model，且内容跟 store 保持一致（AI 写入 / 宿主替换的是未打开的文件时，
      // 语言服务也要读到新内容，否则补全和诊断停留在旧代码上）。
      // 用户正在编辑的文件此时两边内容相同，不会走到 setValue
      for (const filename in files) {
        const uri = Uri.parse(`file:///${filename}`);
        knownUris.add(uri.toString());
        getOrCreateModel(uri, getFileLanguage(filename), files[filename].code);
      }

      // dispose of any models that are not in the store。
      // 比对必须两边都过一次 URI 编码：model.uri.toString() 对中文等字符是百分号编码的，
      // 直接拿去查 store 的 key 会对不上，中文文件名的 model 会被当成"文件已删除"而反复销毁
      for (const model of editor.getModels()) {
        const uri = model.uri.toString();
        if (knownUris.has(uri) || uri.startsWith('inmemory://')) continue;

        model.dispose();
      }
    });
  });

  // Support for go to definition
  editor.registerEditorOpener({
    openCodeEditor(_, resource, target) {
      const path = resource.path;
      if (/^\//.test(path)) {
        const fileName = path.replace('/', '');
        if (store.files[fileName]) {
          if (fileName === store.activeFile) {
            // 同一文件内：交回默认处理，由它把光标落到目标位置
            return false;
          }
          // 跨文件：切换 activeFile，目标位置留给编辑器挂上新文件后再落下去
          pendingTarget = target ? { filename: fileName, target } : null;
          store.activeFile = fileName;
          return true;
        }
        // Ctrl+点击依赖包 / lib.dom.d.ts 里的定义：路径不在 store 里，没有文件可开。
        // 以前照样写进 activeFile，文件栏选中态和地址栏跟着错乱，编辑器却停在原地
      }

      return false;
    },
  });

  initted = true;
}

export type EditorTarget = monaco.IRange | monaco.IPosition;

/** 跨文件跳转定义时待落下的目标（切文件是异步挂 model 的，由编辑器组件在挂好后取走） */
let pendingTarget: { filename: string; target: EditorTarget } | null = null;
export function takePendingTarget(): { filename: string; target: EditorTarget } | null {
  const pending = pendingTarget;
  pendingTarget = null;
  return pending;
}

/**
 * 把 wasm 地址换成 onigasm 需要的入参。
 * 构建后这个 wasm 被内联成 data: 地址，而 onigasm 对字符串一律走 fetch——
 * 带严格 CSP（connect-src 不含 data:）的页面会拦下这次请求，语法高亮整个初始化失败。
 * data: 地址直接解码成字节交给它；开发模式下是普通地址，原样返回
 */
function wasmInput(url: string): string | ArrayBuffer {
  if (!url.startsWith('data:')) return url;
  const base64 = url.slice(url.indexOf(',') + 1);
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0)).buffer;
}

export function loadWasm() {
  wasmPromise ??= onigasm.loadWASM(wasmInput(onigasmWasm) as string).catch((error) => {
    // 失败不留缓存：否则一次网络抖动之后，整个页面生命周期内都不再有语法高亮
    wasmPromise = undefined;
    throw error;
  });
  return wasmPromise;
}

let disposeCurrent: (() => void) | undefined;

/** 释放当前这一轮语言工具（worker、provider、诊断标记、相关定时器） */
export function disposeLanguageTools() {
  if (ataRearmTimer) {
    clearTimeout(ataRearmTimer);
    ataRearmTimer = undefined;
  }
  disposeCurrent?.();
  disposeCurrent = undefined;
}

// 页面上挂着的编辑器实例数。语言工具是模块级共享的：最后一个实例卸载后必须释放，
// 否则宿主离开页面后，带整套 TypeScript 的 worker 仍常驻内存
let liveEditors = 0;

/** 编辑器实例创建时调用（与 editorUnmounted 成对） */
export function editorMounted() {
  liveEditors++;
}

/** 编辑器实例卸载时调用；最后一个实例卸载后释放语言工具 */
export function editorUnmounted() {
  liveEditors = Math.max(0, liveEditors - 1);
  if (liveEditors > 0) return;
  ataRearmed = false;
  disposeLanguageTools();
}

function createVueLanguageWorker(store: Store): Worker {
  // TypeScript 编译器已打包进 worker，无需异步初始化握手；
  // 仅同步 import-map 依赖版本表（npm 类型获取的版本提示）
  const workerInstance = new vueWorker();
  workerInstance.postMessage({
    __codeplayer_dependencies: parseImportMapDependencies(store.files?.['import-map.json']?.code),
  });
  return workerInstance;
}

// ATA（npm 类型经 jsDelivr 异步获取）在首个语言工具生命周期内可能未完成；
// TS 的模块解析结果按 languageService 实例缓存，类型到达后不会自动重解析，
// 形成稳态的 TS2307「Cannot find module」。延时重建一次语言工具，让全新的解析链
// 在类型大多已就绪之后重跑（jsDelivr 的读取缓存随 worker 走，worker 重建即清空，
// 这里靠的是时间差 + 浏览器 HTTP 缓存，不是缓存复用）。重建不再续排定时器，避免循环。
// 45 秒内若有新一轮重建（如项目类型切换），这次重建会被取消且不再补排。
let ataRearmed = false;
let ataRearmTimer: ReturnType<typeof setTimeout> | undefined;
// ATA 渐进拉取期间的 mirror touch 定时器（每次 touch 让失败的模块解析重试，
// 推进一层类型依赖链；重建/清理时统一取消）
let ataTouchTimers: ReturnType<typeof setTimeout>[] = [];

function clearAtaTouchTimers() {
  for (const t of ataTouchTimers) clearTimeout(t);
  ataTouchTimers = [];
}

export async function reloadLanguageTools(store: Store, withMarkers = true, isAtaRearm = false) {
  // 先同步释放上一轮。轮次可能重叠（如首次加载 Vue 项目：第一个 .vue model 创建时
  // onLanguage 回调启动一轮，随后的 projectMode watcher 又启动一轮），所以本轮的释放函数
  // 必须在 await 之前登记好——否则初始化途中被新一轮打断，这一轮的 worker 与 provider 永久泄漏
  disposeLanguageTools();
  clearAtaTouchTimers();

  const worker = editor.createWebWorker<WorkerLanguageService>({
    worker: createVueLanguageWorker(store),
    // 保持空闲模型同步，避免语言服务读到过期内容
    keepIdleModels: true,
  });

  if (!isAtaRearm && !ataRearmed) {
    ataRearmed = true;
    ataRearmTimer = setTimeout(() => {
      ataRearmTimer = undefined;
      void reloadLanguageTools(store, withMarkers, true);
    }, 45000);
  }

  // ATA 渐进拉取的 touch 计划：worker 端已预热依赖包的 package.json/types 入口；
  // 对 volar 语言的 model 做无害 setValue（versionId 变化、不进撤销栈）触发
  // mirror 版本变化，让首建时未就绪的失败解析重试（每次 touch 推进一层类型链）
  if (!isAtaRearm) {
    for (const delay of [30000, 70000, 120000]) {
      ataTouchTimers.push(
        setTimeout(() => {
          for (const model of editor.getModels()) {
            if (
              !model.isDisposed() &&
              /\.(vue|json|tsx?|mts|cts|[cm]?js|jsx)$/i.test(model.uri.path)
            ) {
              // 必须产生真实内容变化：monaco 的 setValue 对相同内容会跳过
              // （versionId 不变 → mirror 版本不变 → 失败解析永不重试）。
              // 追加换行再恢复：versionId 两次递增、撤销栈不受影响。
              const v = model.getValue();
              model.setValue(`${v}\n`);
              model.setValue(v);
            }
          }
        }, delay)
      );
    }
  }

  const languageId = ['vue', 'javascript', 'typescript'];
  // 仅同步 volar 语言服务支持的扩展名（resolveFileLanguageId 只认
  // vue/json/ts/mts/cts/js/mjs/cjs/tsx/jsx）；html/css 等由 monaco 内置
  // 语言模式负责，混入会让 volar 刷 "languageId not found" 告警
  const VOLAR_SYNC_RE = /\.(vue|json|tsx?|mts|cts|[cm]?js|jsx)$/i;
  const getSyncUris = () =>
    Object.keys(store.files)
      .filter((filename) => VOLAR_SYNC_RE.test(filename))
      .map((filename) => Uri.parse(`file:///${filename}`));

  const disposeMarkers = withMarkers
    ? activateMarkersSafe(worker, languageId, 'vue', getSyncUris, editor as any).dispose
    : () => {};
  const { dispose: disposeAutoInsertion } = activateAutoInsertionSafe(
    worker,
    languageId,
    getSyncUris,
    editor as any
  );
  const disposeCreated = () => {
    clearAtaTouchTimers();
    disposeMarkers();
    disposeAutoInsertion();
    worker.dispose();
  };
  disposeCurrent = disposeCreated;

  // registerProviders 返回 IDisposable 对象（.dispose() 方法），不是函数
  const disposeProviders = await registerProviders(
    worker,
    languageId,
    getSyncUris,
    languages as any
  );
  if (disposeCurrent !== disposeCreated) {
    // 等待期间新一轮已经开始并释放了本轮的 worker：刚注册的 provider 连着的是废弃 worker，立即撤掉
    disposeProviders.dispose();
    return;
  }

  disposeCurrent = () => {
    disposeCreated();
    disposeProviders.dispose();
  };
}

export function loadMonacoEnv(store: Store) {
  // snippet 规则兜底必须先于一切语言 provider 注册
  installSnippetNormalization();
  // Monaco 内置 UI 中文化（右键菜单/查找面板/hover，官方不支持 i18n）
  startMonacoLocalization();

  // 内置 ts/js 模式诊断全关（语义/语法/建议）：它们没有模板项目的类型映射，
  // 会对 vue/arco/react 等报「Cannot find module」；诊断由 volar worker 唯一提供。
  const builtinDiagOff = {
    noSemanticValidation: true,
    noSyntaxValidation: true,
    noSuggestionDiagnostics: true,
  } as const;
  typescriptDefaults.setDiagnosticsOptions(builtinDiagOff);
  javascriptDefaults.setDiagnosticsOptions(builtinDiagOff);

  (self as any).MonacoEnvironment = {
    async getWorker(_: any, label: string) {
      if (label === 'css' || label === 'scss' || label === 'less') {
        return new cssWorker();
      }
      if (label === 'html' || label === 'handlebars' || label === 'razor') {
        return new htmlWorker();
      }
      if (label === 'json') {
        return new jsonWorker();
      }
      if (label === 'typescript' || label === 'javascript') {
        return new tsWorker();
      }
      return new editorWorker();
    },
  };

  // 已注册的语言不重复 register（monaco 内置 javascript/typescript/html/css/json 等），
  // 避免重复注册产生的告警与潜在的语言定义覆盖
  const registeredIds = new Set(languages.getLanguages().map((l) => l.id));
  const ensureLanguage = (def: { id: string; extensions: string[] }) => {
    if (!registeredIds.has(def.id)) {
      languages.register(def);
    }
  };
  ensureLanguage({ id: 'vue', extensions: ['.vue'] });
  ensureLanguage({ id: 'javascript', extensions: ['.js', '.jsx'] });
  ensureLanguage({ id: 'typescript', extensions: ['.ts', '.tsx'] });
  ensureLanguage({ id: 'html', extensions: ['.html'] });
  ensureLanguage({ id: 'css', extensions: ['.css'] });
  ensureLanguage({ id: 'less', extensions: ['.less'] });
  ensureLanguage({ id: 'scss', extensions: ['.scss'] });
  ensureLanguage({ id: 'json', extensions: ['.json'] });
  // .sass 已在 getFileLanguage 中映射为 scss，不再注册无语言服务的 'sass'

  // vue/html 的 <style> 内嵌样式补齐 documentColor（色块 + 点击取色）
  // Volar 语言服务未提供该能力，纯 .css 文件由内置 css 模式覆盖
  registerEmbeddedStyleColorProvider('vue');
  registerEmbeddedStyleColorProvider('html');

  // Vue 模板区 HTML 属性补全兜底（volar 属性补全依赖在线拉取 lib.dom.d.ts，离线残缺）
  registerVueTemplateCompletionFallback();

  store.reloadLanguageTools = (withMarkers = true) => reloadLanguageTools(store, withMarkers);
  languages.onLanguage('vue', () => store.reloadLanguageTools!(true));

  // monaco 0.58+ 的 css/html/json 特性模块已在导入时自激活（onLanguage → setupMode），
  // 默认配置即启用全部能力（补全/悬停/颜色装饰/诊断等），无需额外 setOptions/setModeConfiguration。
  // js/ts/vue 的语言能力由 Volar worker 提供，不引入内置 TypeScript 特性以避免重复 provider。
}
