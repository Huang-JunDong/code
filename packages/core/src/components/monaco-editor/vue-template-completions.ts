// Vue 模板区 HTML 属性补全兜底（纯客户端，不依赖 worker 与网络）。
// 背景：@vue/language-service 的模板属性补全 = Vue 指令 + 组件 props +
// tsserver 元素属性（后者需按需从 jsdelivr 拉取 lib.dom.d.ts，离线时缺失），
// 标准全局属性（class/id/style 等）默认不在返回集中。
// 本 provider 与 volar 结果由 monaco 合并，保证模板区始终有基础补全。
import {
  languages,
  type CancellationToken,
  type Position,
  type editor as monacoEditor,
} from 'monaco-editor';

const TRIGGER_RE = /[\s<:"'{@]/;

const GLOBAL_ATTRS = [
  'class',
  'id',
  'style',
  'title',
  'hidden',
  'tabindex',
  'contenteditable',
  'draggable',
  'spellcheck',
  'dir',
  'lang',
  'accesskey',
  'translate',
  'loading',
  'key',
  'ref',
];

const VUE_DIRECTIVES = [
  'v-if',
  'v-else-if',
  'v-else',
  'v-for',
  'v-model',
  'v-show',
  'v-html',
  'v-text',
  'v-on',
  'v-bind',
  'v-slot',
  'v-pre',
  'v-cloak',
  'v-memo',
  'v-once',
];

const VUE_BINDINGS = [
  ':class',
  ':style',
  ':src',
  ':href',
  ':value',
  ':disabled',
  ':checked',
  ':placeholder',
  ':type',
  ':key',
  ':title',
];

const VUE_EVENTS = [
  '@click',
  '@dblclick',
  '@input',
  '@change',
  '@submit',
  '@keydown',
  '@keyup',
  '@focus',
  '@blur',
  '@mouseenter',
  '@mouseleave',
  '@scroll',
  '@load',
  '@error',
];

const TAG_COMMON_ATTRS: Record<string, string[]> = {
  a: ['href', 'target', 'rel', 'download'],
  img: ['src', 'alt', 'width', 'height'],
  input: ['type', 'placeholder', 'value', 'disabled', 'readonly', 'required', 'maxlength', 'name'],
  button: ['type', 'disabled'],
  form: ['action', 'method'],
  select: ['multiple', 'size'],
  option: ['value', 'selected'],
  textarea: ['rows', 'cols', 'placeholder'],
  video: ['controls', 'autoplay', 'muted', 'poster', 'loop'],
  audio: ['controls', 'autoplay', 'muted', 'loop'],
  script: ['src', 'async', 'defer', 'type'],
  link: ['rel', 'href', 'type'],
  meta: ['name', 'content', 'charset'],
  table: ['border', 'cellpadding', 'cellspacing'],
  td: ['colspan', 'rowspan'],
  th: ['colspan', 'rowspan'],
  ol: ['start', 'reversed'],
  label: ['for'],
  iframe: ['src', 'width', 'height', 'allow'],
};

/** 判定光标是否位于 SFC 的 <template> 块内（粗略启发：不在 script/style 块内） */
function isInsideTemplateBlock(model: monacoEditor.ITextModel, offset: number): boolean {
  const text = model.getValue();
  const before = text.slice(0, offset);
  const lastScript = before.lastIndexOf('<script');
  const lastScriptEnd = before.lastIndexOf('</script>');
  const lastStyle = before.lastIndexOf('<style');
  const lastStyleEnd = before.lastIndexOf('</style>');
  // 最近的未闭合块若是 script/style，则不在模板区
  if (lastScript > lastScriptEnd && lastScript > lastStyle) return false;
  if (lastStyle > lastStyleEnd && lastStyle > lastScript) return false;
  return true;
}

/** 光标是否处于打开的 tag 内（其后无 '>'，且之前有 '<'） */
function insideOpenTag(model: monacoEditor.ITextModel, offset: number): boolean {
  const text = model.getValue();
  const lastOpen = text.lastIndexOf('<', offset - 1);
  const lastClose = text.lastIndexOf('>', offset - 1);
  return lastOpen !== -1 && lastOpen > lastClose;
}

/** 当前 tag 名 */
function currentTagName(model: monacoEditor.ITextModel, offset: number): string {
  const text = model.getValue();
  const lastOpen = text.lastIndexOf('<', offset - 1);
  if (lastOpen === -1) return '';
  const m = text.slice(lastOpen + 1).match(/^[\w-]+/);
  return m?.[0].toLowerCase() ?? '';
}

export function registerVueTemplateCompletionFallback(): void {
  const provider: languages.CompletionItemProvider = {
    triggerCharacters: [' ', '<', ':', '@'],
    async provideCompletionItems(
      model: monacoEditor.ITextModel,
      position: Position,
      _context: unknown,
      _token: CancellationToken
    ) {
      const offset = model.getOffsetAt(position);
      if (!isInsideTemplateBlock(model, offset)) return { suggestions: [] };
      if (!insideOpenTag(model, offset)) return { suggestions: [] };

      const word = model.getWordUntilPosition(position);
      const range = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn,
      };
      const tag = currentTagName(model, offset);
      const kind = languages.CompletionItemKind.Property;
      const items: languages.CompletionItem[] = [];

      const push = (label: string, detail?: string) => {
        items.push({ label, kind, insertText: label, range, detail });
      };

      for (const a of TAG_COMMON_ATTRS[tag] ?? []) push(a);
      for (const a of GLOBAL_ATTRS) push(a);
      for (const d of VUE_DIRECTIVES) push(d, 'Vue 指令');
      for (const b of VUE_BINDINGS) push(b, 'Vue 绑定');
      for (const e of VUE_EVENTS) push(e, 'Vue 事件');

      return { suggestions: items };
    },
  };
  // 只补语言服务没给的项（见 env.ts 的补全合并），不与它的结果重复
  (provider as { __supplement?: boolean }).__supplement = true;
  languages.registerCompletionItemProvider('vue', provider);
}
