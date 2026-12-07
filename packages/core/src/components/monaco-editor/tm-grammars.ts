// TextMate 语法装配（增强版，替代 monaco-volar 的 loadGrammars）：
// monaco-volar 0.4 内置的 grammar 只有 vue/ts/js/html/css 五种，vue.tmLanguage
// 里嵌入的 source.css.less / source.css.scss / source.sass / source.postcss /
// source.js.jsx / source.tsx 等子作用域查表落空 → 返回空 grammar，导致
// <style lang="less"> 等嵌入段整段无语法高亮。
// 这里把语法数据本地化（tmgrammars/ 目录，源自 monaco-volar 同源数据），
// 并补全所有缺失子作用域的映射：less/scss/sass/postcss 复用 CSS 语法
// （CSS 是它们的公共超集），jsx/tsx 复用 JS/TS 语法。
import { wireTmGrammars } from 'monaco-editor-textmate';
import { Registry } from 'monaco-textmate';
import vueTmLanguage from './tmgrammars/vue.tmLanguage.js';
import htmlTmLanguage from './tmgrammars/html.tmLanguage.js';
import cssTmLanguage from './tmgrammars/css.tmLanguage.js';
import jsTmLanguage from './tmgrammars/JavaScript.tmLanguage.js';
import tsTmLanguage from './tmgrammars/TypeScript.tmLanguage.js';

/** 以指定 scopeName 输出一份语法（深拷贝改写，避免污染原表） */
function withScope(tmLanguage: Record<string, any>, scopeName: string) {
  return JSON.parse(JSON.stringify({ ...tmLanguage, scopeName }));
}

async function dispatchGrammars(scopeName: string) {
  switch (scopeName) {
    case 'source.vue':
      return { format: 'json', content: vueTmLanguage };
    case 'source.ts':
      return { format: 'json', content: tsTmLanguage };
    case 'source.js':
      return { format: 'json', content: jsTmLanguage };
    case 'text.html.basic':
      return { format: 'json', content: htmlTmLanguage };
    case 'source.css':
      return { format: 'json', content: cssTmLanguage };
    // —— monaco-volar 缺失、此处补全的子作用域 ——
    // style 嵌入语言：复用 CSS 语法（LESS/SCSS/SASS/PostCSS 均为 CSS 超集）
    case 'source.css.less':
    case 'source.less':
    case 'source.css.scss':
    case 'source.scss':
    case 'source.sass':
    case 'source.postcss':
    case 'source.css.embedded.html.vue':
      return { format: 'json', content: withScope(cssTmLanguage, scopeName) };
    // JSX / TSX 嵌入：复用 JS/TS 语法
    case 'source.js.jsx':
      return { format: 'json', content: withScope(jsTmLanguage, scopeName) };
    case 'source.tsx':
    case 'source.ts.embedded.html.vue':
      return { format: 'json', content: withScope(tsTmLanguage, scopeName) };
    // HTML 变体（vue 模板嵌入）
    case 'text.html.derivative':
      return { format: 'json', content: withScope(htmlTmLanguage, scopeName) };
    default:
      // stylus/graphql/toml/yaml/pug/markdown 等暂无内置语法，按空规则渲染
      return {
        format: 'json',
        content: {
          scopeName,
          patterns: [],
        },
      };
  }
}

/** 与 monaco-volar 同签名的语法装配入口（env 侧无感替换） */
export async function loadGrammars(monaco: any, editor: any): Promise<void> {
  const registry = new Registry({
    getGrammarDefinition: async (scopeName) => {
      const dispatch = await dispatchGrammars(scopeName);
      return JSON.parse(JSON.stringify(dispatch));
    },
  });
  const grammars = new Map();
  grammars.set('vue', 'source.vue');
  grammars.set('javascript', 'source.js');
  grammars.set('typescript', 'source.ts');
  grammars.set('css', 'source.css');
  grammars.set('html', 'text.html.basic');
  for (const lang of grammars.keys()) {
    monaco.languages.register({
      id: lang,
    });
  }
  await wireTmGrammars(monaco, registry, grammars, editor);
}
