<template>
  <div class="codeplayer-monaco-editor-outer">
    <div ref="containerRef" class="codeplayer-monaco-editor"></div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, shallowRef, nextTick, watch, computed } from 'vue';
import * as monaco from 'monaco-editor';
import { editorMounted, editorUnmounted, initMonaco, loadWasm, takePendingTarget } from './env';
import { getOrCreateModel } from './utils';
import { loadGrammars } from './tm-grammars';
import { darkPlus, lightPlus } from './themes';
import { store } from '@/store';
import { getFileLanguage, getFileExtraName } from '@/compiler';
import { aiSelection } from '@/ai/selection';
import { MapFile } from '@/constant';
import { parseImportMapDependencies } from './import-map-deps';

const containerRef = ref<HTMLDivElement>();
const ready = ref(false);
const editor = shallowRef<monaco.editor.IStandaloneCodeEditor>();
// onMounted 里 await 之后创建的 watcher 不归组件的 effect scope 管，卸载时不会自动停，
// 必须自己收着、卸载时逐个停掉——否则编辑器每次销毁重建（翻转布局、跨移动端断点、开关代码区）
// 都会留下一组旧 watcher，它们还会去操作已经 dispose 的旧编辑器
const watcherStops: Array<() => void> = [];
const bindWatch = (stop: () => void) => watcherStops.push(stop);
const tempJsModel = shallowRef<monaco.editor.ITextModel | null>(null);
const tempTsModel = shallowRef<monaco.editor.ITextModel | null>(null);
const tempJsxModel = shallowRef<monaco.editor.ITextModel | null>(null);
const tempTsxModel = shallowRef<monaco.editor.ITextModel | null>(null);
const tempCssModel = shallowRef<monaco.editor.ITextModel | null>(null);
const tempHtmlModel = shallowRef<monaco.editor.ITextModel | null>(null);
const tempJsonModel = shallowRef<monaco.editor.ITextModel | null>(null);

initMonaco(store);
// 语言工具（worker + provider）是模块级共享的：登记实例数，最后一个实例卸载时才释放
editorMounted();

// 组件是否已卸载。onMounted 里 await 之后还要继续挂监听，必须先确认实例还活着，
// 否则会对已销毁的编辑器建监听和 watcher，且这些 watcher 无人再停
let disposed = false;
let importMapTimer: ReturnType<typeof setTimeout> | undefined;

const lang = computed(() =>
  ['css', 'less', 'sass', 'scss'].includes(getFileExtraName(store.activeFile))
    ? 'css'
    : 'javascript'
);

const projectMode = computed<'vue' | 'jsx' | 'none'>(() => {
  const filenames = Object.keys(store.files || {});
  if (filenames.some((name) => name.endsWith('.vue'))) return 'vue';
  if (filenames.some((name) => name.endsWith('.tsx') || name.endsWith('.jsx'))) return 'jsx';
  return 'none';
});

onMounted(async () => {
  // 创建临时 model 以激活语言服务
  // JavaScript
  tempJsModel.value = getOrCreateModel(
    monaco.Uri.parse(`inmemory://model/temp.js`),
    'javascript',
    'let temp = 1'
  );

  // TypeScript
  tempTsModel.value = getOrCreateModel(
    monaco.Uri.parse(`inmemory://model/temp.ts`),
    'typescript',
    'let temp: number = 1'
  );

  // JSX
  tempJsxModel.value = getOrCreateModel(
    monaco.Uri.parse(`inmemory://model/temp.jsx`),
    'javascript',
    'const App = () => <div />'
  );

  // TSX
  tempTsxModel.value = getOrCreateModel(
    monaco.Uri.parse(`inmemory://model/temp.tsx`),
    'typescript',
    'const App: React.FC = () => <div />'
  );

  // 创建临时 CSS model 以激活 CSS 语言服务
  tempCssModel.value = getOrCreateModel(
    monaco.Uri.parse(`inmemory://model/temp.css`),
    'css',
    'body { color: red; }'
  );

  // 创建临时 HTML model 以激活 HTML 语言服务
  tempHtmlModel.value = getOrCreateModel(
    monaco.Uri.parse(`inmemory://model/temp.html`),
    'html',
    '<!DOCTYPE html><html></html>'
  );

  // 创建临时 JSON model 以激活 JSON 语言服务
  tempJsonModel.value = getOrCreateModel(
    monaco.Uri.parse(`inmemory://model/temp.json`),
    'json',
    '{}'
  );

  monaco.editor.defineTheme('vs-code-dark-plus', darkPlus);
  monaco.editor.defineTheme('vs-code-light-plus', lightPlus);

  ready.value = true;
  await nextTick();

  if (!containerRef.value) {
    throw new Error('Cannot find containerRef');
  }

  const editorInstance = monaco.editor.create(containerRef.value, {
    value: store.files[store.activeFile]?.code || '',
    language: lang.value,
    fontSize: 13,
    theme: store.theme === 'light' ? 'vs-code-light-plus' : 'vs-code-dark-plus',
    automaticLayout: true,
    scrollBeyondLastLine: false,
    minimap: {
      enabled: false,
    },
    inlineSuggest: {
      enabled: false,
    },
    // 显式启用颜色装饰器：CSS 颜色值前显示色块，悬停可打开取色器
    colorDecorators: true,
    // 启用快速建议（智能提示）
    quickSuggestions: {
      other: true,
      comments: false,
      strings: true,
    },
    suggestOnTriggerCharacters: true,
    // monaco 0.58+ 该选项由布尔改为枚举
    wordBasedSuggestions: 'currentDocument',
    'semanticHighlighting.enabled': true,
    fixedOverflowWidgets: true,
    // monaco 0.58+ 默认 useShadowDOM: true，会把右键菜单挂进 shadow root，带来两个问题：
    // 1. 主题 CSS 变量（--vscode-*）由 document.head 的 .monaco-editor/.monaco-component
    //    规则定义，无法作用于 shadow 树内部，菜单背景/边框/阴影全部取不到值，
    //    变成透明浮层，与编辑器背景无法区分；
    // 2. 菜单容器（.shadow-root-host）只在首次创建时被 localize.ts 的 body
    //    MutationObserver 看见，之后每次打开菜单都是 shadow 树内重建、不产生
    //    body 侧变更记录，右键菜单第二次起不再翻译成中文。
    // 关闭 shadow DOM 让菜单回到 light DOM，两个问题一并解决（0.57 之前的默认行为）。
    useShadowDOM: false,
    // 移动端滚动条优化
    scrollbar: {
      vertical: 'auto',
      horizontal: 'auto',
      useShadows: false,
      verticalScrollbarSize: store.isMobile ? 6 : 10,
      horizontalScrollbarSize: store.isMobile ? 6 : 10,
      arrowSize: 0,
      // 移动端优化：快速滚动
      scrollByPage: false,
    },
    // 移动端触控滚动优化
    mouseWheelScrollSensitivity: store.isMobile ? 2 : 1,
    fastScrollSensitivity: store.isMobile ? 10 : 5,
    // 移动端禁用拖放避免冲突
    dragAndDrop: !store.isMobile,
    // 移动端优化：减少渲染开销
    renderWhitespace: 'none',
    smoothScrolling: true,
  });
  editor.value = editorInstance;

  // —— 以下监听与 watcher 都不依赖语法高亮，必须写在下面任何 await 之前 ——
  // 语法高亮的 wasm / 语法数据是异步加载的；以前这些监听排在 await 之后，
  // 一旦加载失败或加载途中组件被卸载，它们就不会执行：
  // "输入 → 写回 store" 这条链路整个缺失，编辑器看着正常，预览却永远停在旧代码上

  bindWatch(
    watch(
      () => store.activeFile,
      async (_, oldFilename) => {
        if (!editorInstance) return;
        const file = store.files[store.activeFile];
        if (!file) return null;

        const model = getOrCreateModel(
          monaco.Uri.parse(`file:///${store.activeFile}`),
          getFileLanguage(store.activeFile),
          file.code
        );

        const oldFile = oldFilename ? store.files[oldFilename] : null;
        if (oldFile) {
          oldFile.editorViewState = editorInstance.saveViewState();
        }

        editorInstance.setModel(model);

        // 跳转定义切过来的：光标落到目标位置。
        // 放在恢复滚动位置之前判断——恢复该文件上次的视图会把目标位置盖掉
        const pending = takePendingTarget();
        if (pending && pending.filename === store.activeFile && pending.target) {
          const { target } = pending;
          const base = monaco.Range.isIRange(target)
            ? target
            : new monaco.Range(
                target.lineNumber,
                target.column,
                target.lineNumber,
                target.column + 1
              );
          // 目标位置来自语言服务，可能落在文件末尾之后（文件刚被改短），收进有效范围
          const lastLine = model.getLineCount();
          const endLineNumber = Math.min(base.endLineNumber, lastLine);
          const range = new monaco.Range(
            Math.min(base.startLineNumber, lastLine),
            base.startColumn,
            endLineNumber,
            Math.min(base.endColumn, model.getLineMaxColumn(endLineNumber))
          );
          editorInstance.setSelection(range);
          editorInstance.revealRangeInCenter(range);
          editorInstance.focus();
        } else if (file.editorViewState) {
          editorInstance.restoreViewState(file.editorViewState);
          editorInstance.focus();
        }
      },
      { immediate: true }
    )
  );

  // 文件内容在编辑器之外被整体替换（宿主换了一份初始文件）时同步进编辑器。
  // 用户输入引起的变化此时与模型内容一致，不会走到 setValue
  bindWatch(
    watch(
      () => store.files[store.activeFile]?.code,
      (code) => {
        const model = editorInstance.getModel();
        if (!model || model.isDisposed() || typeof code !== 'string') return;
        if (model.getValue() !== code) model.setValue(code);
      }
    )
  );

  // Ctrl+S 在浏览器里会弹"保存网页"对话框，这里吞掉
  editorInstance.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
    // ignore save event
  });

  // 同理会打断编辑的浏览器快捷键：Ctrl+P（打印）、Ctrl+O（打开文件）、Ctrl+Shift+P（系统打印对话框）、
  // Ctrl+E（聚焦地址栏搜索）。Monaco 没给它们绑定命令，按下去就由浏览器接管、弹出系统对话框。
  // 页面缩放（Ctrl+= / Ctrl+-）与开发者工具的快捷键不拦：那是用户自己的浏览器功能
  for (const keybinding of [
    monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyP,
    monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyO,
    monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyP,
    monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyE,
  ]) {
    editorInstance.addCommand(keybinding, () => {
      // 拦下来，不交给浏览器
    });
  }

  editorInstance.onDidChangeModelContent(() => {
    const file = store.files[store.activeFile];
    if (file) file.code = editorInstance.getValue();
  });

  // 同步选中代码到 AI 面板（选中上下文功能数据源）
  editorInstance.onDidChangeCursorSelection((e) => {
    const model = editorInstance.getModel();
    const sel = e.selection;
    if (!model || sel.isEmpty()) {
      aiSelection.text = '';
      aiSelection.file = '';
      aiSelection.lines = '';
      return;
    }
    aiSelection.file = store.activeFile;
    aiSelection.text = model.getValueInRange(sel);
    aiSelection.lines = `${sel.startLineNumber}-${sel.endLineNumber}`;
  });

  let lastMode: 'vue' | 'jsx' | 'none' | null = null;
  bindWatch(
    watch(
      projectMode,
      (mode) => {
        if (mode === lastMode) return;
        lastMode = mode;
        if (mode === 'vue') {
          store.reloadLanguageTools(true);
        } else if (mode === 'jsx') {
          // jsx 模式同样开启 markers（volar 对 tsx/jsx 的诊断正常工作）
          store.reloadLanguageTools(true);
        } else {
          // 纯 ts/js/html 项目：volar 同样提供 ts/js 的诊断与补全（markers
          // 列表含 typescript/javascript）。不能清空语言工具，否则这些文件
          // 会完全没有语言服务（内置 ts 诊断已关闭）。
          store.reloadLanguageTools(true);
        }
      },
      { immediate: true }
    )
  );

  bindWatch(
    watch(
      () => store.codeSize,
      () => {
        editorInstance.updateOptions({
          fontSize: store.codeSize,
        });
      },
      { immediate: true }
    )
  );

  bindWatch(
    watch(
      () => store.theme,
      (n) => {
        editorInstance.updateOptions({
          theme: n === 'light' ? 'vs-code-light-plus' : 'vs-code-dark-plus',
        });
      },
      { immediate: true }
    )
  );

  // import-map 里的依赖版本是语言服务拉取 npm 类型的依据，而 worker 只在创建时读一次。
  // 版本表变了（如把 vue 升一个小版本）就重建语言工具，补全和诊断才跟得上预览。
  // 只比对解析出的依赖表：改格式、调顺序不算；停 1 秒再建，避免边输入边重建
  bindWatch(
    watch(
      () => JSON.stringify(parseImportMapDependencies(store.files[MapFile]?.code)),
      () => {
        if (importMapTimer) clearTimeout(importMapTimer);
        importMapTimer = setTimeout(() => {
          importMapTimer = undefined;
          store.reloadLanguageTools?.(true);
        }, 1000);
      }
    )
  );

  // TextMate 语法高亮（依赖 wasm 与语法数据）。它只是着色装饰：加载失败时降级为
  // 内置高亮，不能影响上面已经挂好的同步链路
  try {
    await loadWasm();
    // 加载期间组件被卸载：编辑器已销毁，不能再往上挂东西
    if (disposed) return;
    await loadGrammars(monaco as any, editorInstance as any);
  } catch (error) {
    console.error('[online-editor] 语法高亮初始化失败，已降级为内置高亮', error);
  }
});

onBeforeUnmount(() => {
  disposed = true;
  if (importMapTimer) clearTimeout(importMapTimer);
  watcherStops.forEach((stop) => stop());
  watcherStops.length = 0;
  editor.value?.dispose();
  // 清理临时 model
  tempJsModel.value?.dispose();
  tempJsModel.value = null;
  tempTsModel.value?.dispose();
  tempTsModel.value = null;
  tempJsxModel.value?.dispose();
  tempJsxModel.value = null;
  tempTsxModel.value?.dispose();
  tempTsxModel.value = null;
  tempCssModel.value?.dispose();
  tempCssModel.value = null;
  tempHtmlModel.value?.dispose();
  tempHtmlModel.value = null;
  tempJsonModel.value?.dispose();
  tempJsonModel.value = null;
  // 最后一个实例卸载时释放语言工具（worker + provider）
  editorUnmounted();
});
</script>

<style scoped lang="less">
@import '@/style/base.less';
.codeplayer-monaco-editor-outer {
  position: relative;
  height: 100%;
  .codeplayer-monaco-editor {
    position: relative;
    height: 100%;
    overflow: hidden;
  }
  // Monaco 会把容器宽度写成内联 px；这里让它始终跟随容器。
  // 此前是一条全局的 `.monaco-editor` 规则，会作用到宿主页面里其它的 Monaco 实例
  :deep(.monaco-editor) {
    width: 100% !important;
  }
  // monaco 0.58 的 .monaco-menu 边框依赖 --vscode-strokeThickness（VS Code workbench
  // 专有变量，standalone 未定义 → 整条 border 声明失效），这里补一像素描边，
  // 配合主题的 widget.shadow 让右键菜单与编辑器背景有明确区分
  :deep(.monaco-menu) {
    border: 1px solid var(--vscode-menu-border, #454545);
  }
}
</style>
