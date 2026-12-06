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
import editorWorker from 'monaco-editor/editor/editor.worker.js?worker';
import cssWorker from 'monaco-editor/language/css/css.worker.js?worker';
import htmlWorker from 'monaco-editor/language/html/html.worker.js?worker';
import jsonWorker from 'monaco-editor/language/json/json.worker.js?worker';
import tsWorker from 'monaco-editor/language/typescript/ts.worker.js?worker';
import * as onigasm from 'onigasm';
import onigasmWasm from 'onigasm/lib/onigasm.wasm?url';
import { watchEffect } from 'vue';
import { getOrCreateModel } from './utils';
import { registerEmbeddedStyleColorProvider } from './color-provider';
import { registerVueTemplateCompletionFallback } from './vue-template-completions';
import { Store } from '@/store';
import vueWorker from './vue.worker?worker';
import { getFileLanguage } from '@/compiler';

let initted = false;
let wasmPromise: Promise<void> | undefined;

const SNIPPET_RULE = monaco.languages.CompletionItemInsertTextRule?.InsertAsSnippet ?? 4;
// 匹配 TextMate/LSP 风格的 snippet 占位符：$1、$2、${1:default}、${1|a,b|} 等
const SNIPPET_TEXT_RE = /\$(\d+|\{\d+[:|.,}])/;

/**
 * 兜底修正补全项的 snippet 规则。
 * 部分语言服务适配层（如旧版 @volar/monaco）把 insertTextRules 硬编码为 0，
 * 导致返回的 snippet 补全（含 $1 占位符）被当作纯文本插入编辑器。
 * 这里包装 monaco.languages.registerCompletionItemProvider：
 * 凡 insertText 含占位符却未声明 InsertAsSnippet 的补全项，自动补上该规则。
 * 必须在任何语言 provider 注册之前调用。
 */
export function installSnippetNormalization() {
  const languagesApi = monaco.languages as any;
  const original = languagesApi.registerCompletionItemProvider;
  if (typeof original !== 'function' || original.__snippetPatched) return;
  const patched = function (this: unknown, ...args: any[]) {
    const provider = args[1];
    if (
      provider &&
      typeof provider.provideCompletionItems === 'function' &&
      !provider.__snippetWrapper
    ) {
      const originalProvide = provider.provideCompletionItems.bind(provider);
      provider.provideCompletionItems = async function (...provideArgs: any[]) {
        const result = await originalProvide(...provideArgs);
        const suggestions = result?.suggestions;
        if (Array.isArray(suggestions)) {
          for (const item of suggestions) {
            if (
              typeof item.insertText === 'string' &&
              SNIPPET_TEXT_RE.test(item.insertText) &&
              !((item.insertTextRules ?? 0) & SNIPPET_RULE)
            ) {
              item.insertTextRules = (item.insertTextRules ?? 0) | SNIPPET_RULE;
            }
          }
        }
        return result;
      };
      provider.__snippetWrapper = true;
    }
    return original.apply(this, args);
  };
  patched.__snippetPatched = true;
  try {
    languagesApi.registerCompletionItemProvider = patched;
  } catch {
    // languages 命名空间不可写时跳过兜底（仅影响 snippet 占位符展示）
  }
}

export function initMonaco(store: Store) {
  if (initted) return;
  loadMonacoEnv(store);
  void loadWasm();

  watchEffect(() => {
    // create a model for each file in the store
    for (const filename in store.files || {}) {
      const file = store.files[filename];
      if (editor.getModel(Uri.parse(`file:///${filename}`))) continue;
      getOrCreateModel(Uri.parse(`file:///${filename}`), getFileLanguage(file.filename), file.code);
    }

    // dispose of any models that are not in the store
    for (const model of editor.getModels()) {
      const uri = model.uri.toString();
      if (store.files[uri.substring('file:///'.length)]) continue;
      if (uri.startsWith('inmemory://')) continue;

      model.dispose();
    }
  });

  // Support for go to definition
  editor.registerEditorOpener({
    openCodeEditor(_, resource) {
      const path = resource.path;
      if (/^\//.test(path)) {
        const fileName = path.replace('/', '');
        if (fileName !== store.activeFile) {
          store.activeFile = fileName;
          return true;
        }
      }

      return false;
    },
  });

  initted = true;
}

export function loadWasm() {
  wasmPromise ??= onigasm.loadWASM(onigasmWasm);
  return wasmPromise;
}

function readImportMapDependencies(store: Store): Record<string, string> {
  const file = store.files?.['import-map.json'];
  if (!file?.code) return {};

  try {
    const parsed = JSON.parse(file.code) as { imports?: Record<string, unknown> };
    const imports = parsed?.imports;
    if (!imports) return {};

    const deps: Record<string, string> = {};
    for (const [, value] of Object.entries(imports)) {
      if (typeof value !== 'string') continue;
      // esm.sh 形式：https://esm.sh/vue@3.5.26 或 https://esm.sh/@scope/pkg@1.0.0/xxx
      const match = value.match(/\/((?:@[\w.-]+\/)?[\w.-]+)@([^/]+)/);
      if (!match) continue;
      deps[match[1]] = match[2];
    }
    return deps;
  } catch {
    return {};
  }
}

let disposeVue: undefined | (() => void);
export function disposeLanguageTools() {
  disposeVue?.();
  disposeVue = undefined;
}

function createVueLanguageWorker(store: Store): Worker {
  // TypeScript 编译器已打包进 worker，无需异步初始化握手；
  // 仅同步 import-map 依赖版本表（npm 类型获取的版本提示）
  const workerInstance = new vueWorker();
  workerInstance.postMessage({
    __codeplayer_dependencies: readImportMapDependencies(store),
  });
  return workerInstance;
}

export async function reloadLanguageTools(store: Store, withMarkers = true) {
  disposeVue?.();

  const worker = editor.createWebWorker<WorkerLanguageService>({
    worker: createVueLanguageWorker(store),
    // 保持空闲模型同步，避免语言服务读到过期内容
    keepIdleModels: true,
  });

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
  // registerProviders 返回 IDisposable 对象（.dispose() 方法），不是函数
  const disposeProviders = await registerProviders(
    worker,
    languageId,
    getSyncUris,
    languages as any
  );

  disposeVue = () => {
    disposeMarkers();
    disposeAutoInsertion();
    disposeProviders.dispose();
    worker.dispose();
  };
}

export function loadMonacoEnv(store: Store) {
  // snippet 规则兜底必须先于一切语言 provider 注册
  installSnippetNormalization();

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
