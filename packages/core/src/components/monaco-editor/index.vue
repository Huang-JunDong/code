<template>
  <div class="codeplayer-monaco-editor-outer">
    <div ref="containerRef" class="codeplayer-monaco-editor"></div>
    <div class="code-tools">
      <!-- format 按钮此前未检查 excludeTools（copy 组件内部已自查） -->
      <FormatIcon v-if="!store.excludeTools.includes('format')" @click="formatCode" />
      <CopyIcon />
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, shallowRef, nextTick, watch, computed } from 'vue';
import * as monaco from 'monaco-editor';
import { disposeLanguageTools, initMonaco, loadWasm } from './env';
import { getOrCreateModel } from './utils';
import { loadGrammars } from './tm-grammars';
import { darkPlus, lightPlus } from './themes';
import { store } from '@/store';
import { getFileLanguage, getFileExtraName } from '@/compiler';
import CopyIcon from '@/components/toolbar/icons/copy.vue';
import { aiSelection } from '@/ai/selection';
import FormatIcon from '@/components/toolbar/icons/format.vue';

const containerRef = ref<HTMLDivElement>();
const ready = ref(false);
const editor = shallowRef<monaco.editor.IStandaloneCodeEditor>();
const tempJsModel = shallowRef<monaco.editor.ITextModel | null>(null);
const tempTsModel = shallowRef<monaco.editor.ITextModel | null>(null);
const tempJsxModel = shallowRef<monaco.editor.ITextModel | null>(null);
const tempTsxModel = shallowRef<monaco.editor.ITextModel | null>(null);
const tempCssModel = shallowRef<monaco.editor.ITextModel | null>(null);
const tempHtmlModel = shallowRef<monaco.editor.ITextModel | null>(null);
const tempJsonModel = shallowRef<monaco.editor.ITextModel | null>(null);

initMonaco(store);

const formatCode = () => {
  editor.value?.getAction('editor.action.formatDocument')?.run();
};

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

      if (file.editorViewState) {
        editorInstance.restoreViewState(file.editorViewState);
        editorInstance.focus();
      }
    },
    { immediate: true }
  );

  await loadWasm();
  await loadGrammars(monaco as any, editorInstance as any);

  editorInstance.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
    // ignore save event
  });

  editorInstance.onDidChangeModelContent(() => {
    store.files[store.activeFile].code = editorInstance.getValue();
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
  );

  watch(
    () => store.codeSize,
    () => {
      editorInstance.updateOptions({
        fontSize: store.codeSize,
      });
    },
    {
      immediate: true,
    }
  );

  watch(
    () => store.theme,
    (n) => {
      editorInstance.updateOptions({
        theme: n === 'light' ? 'vs-code-light-plus' : 'vs-code-dark-plus',
      });
    },
    { immediate: true }
  );
});

onBeforeUnmount(() => {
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
  // monaco 0.58 的 .monaco-menu 边框依赖 --vscode-strokeThickness（VS Code workbench
  // 专有变量，standalone 未定义 → 整条 border 声明失效），这里补一像素描边，
  // 配合主题的 widget.shadow 让右键菜单与编辑器背景有明确区分
  :deep(.monaco-menu) {
    border: 1px solid var(--vscode-menu-border, #454545);
  }
  .code-tools {
    position: absolute;
    right: 8px;
    top: 8px;
    z-index: 999;
    display: none;
    // 玻璃胶囊：半透明浮层 + 毛玻璃 + 细描边，替代原先的直角拼接块
    background-color: var(--codeplayer-float-bgc);
    background-color: color-mix(in srgb, var(--codeplayer-float-bgc) 72%, transparent);
    backdrop-filter: blur(10px);
    border: 1px solid var(--codeplayer-border-color);
    border-radius: var(--codeplayer-radius-lg);
    box-shadow: var(--codeplayer-shadow-sm);
    overflow: hidden;

    :deep(.toolbar-icon) {
      display: flex;
      align-items: center;
      justify-content: center;
      background-color: transparent;
      box-shadow: none;
      border-radius: 0;
      cursor: pointer;
      width: 30px;
      height: 30px;
      &:hover {
        background-color: var(--codeplayer-hover-bgc);
        color: var(--codeplayer-main-color);
      }
    }
    :deep(.toolbar-icon:first-child) {
      border-radius: 0;
    }
  }
  &:hover {
    .code-tools {
      display: flex;
    }
  }
  // 触屏设备无 hover：工具条常显（格式化/复制）
  @media (hover: none) {
    .code-tools {
      display: flex;
    }
  }
}
</style>
