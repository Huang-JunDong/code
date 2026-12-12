import {
  HtmlTemplate,
  JsTemplate,
  ReactTemplate,
  SolidTemplate,
  SvelteTemplate,
  TsTemplate,
  Vue3Template,
  Vue2Template,
} from '@/templates';
import { File } from '@/compiler/type';

export interface FileSystem {
  // 全部文件
  files: Record<string, File>;
  // 入口文件
  entry: string;
  // 当前编辑中的文件
  activeFile: string;
  // imports map
  imports: Record<string, string>;
}

/**
 * 模板映射表 - 使用对象映射替代 if-else 链
 * 提高可维护性和可扩展性
 */
const templateMap: Record<string, Record<string, string>> = {
  vue3: Vue3Template,
  vue: Vue3Template,
  vue2: Vue2Template,
  react: ReactTemplate,
  svelte: SvelteTemplate,
  solid: SolidTemplate,
  html: HtmlTemplate,
  javascript: JsTemplate,
  js: JsTemplate,
  typescript: TsTemplate,
  ts: TsTemplate,
};

/**
 * 根据应用类型获取对应的模板
 */
export const getTemplate = (appType: string = 'vue3'): Record<string, string> => {
  const key = appType.toLowerCase();
  // 只认表里真实存在的键：appType=__proto__ / constructor 这类值会从对象原型上取到东西，得到一个空编辑器
  return Object.prototype.hasOwnProperty.call(templateMap, key) ? templateMap[key] : TsTemplate;
};

/**
 * 没有给 appType 时，按初始文件的内容推断它属于哪套模板。
 * 用于补默认 import-map：只给 initFiles 不给 appType 时，此前一律补 JS/TS 模板那一份，
 * 'vue' 等依赖在里面没有声明，浏览器解析不了，预览一片空白
 */
export function inferAppType(files: Record<string, string>, vueVersion: 2 | 3 = 3): string {
  const names = Object.keys(files);
  const code = names.map((name) => files[name]).join('\n');
  // import x from 'pkg' / import('pkg') / require('pkg')
  const uses = (pkg: string) =>
    new RegExp(`(?:from\\s*|import\\s*\\(\\s*|require\\s*\\(\\s*)['"]${pkg}(?:['"]|/)`).test(code);
  if (uses('solid-js')) return 'solid';
  if (uses('svelte')) return 'svelte';
  if (uses('react')) return 'react';
  if (uses('vue')) return vueVersion === 2 ? 'vue2' : 'vue3';
  // 没有显式的依赖声明时按文件类型推断
  if (names.some((name) => /\.svelte$/.test(name))) return 'svelte';
  if (names.some((name) => /\.vue$/.test(name))) return vueVersion === 2 ? 'vue2' : 'vue3';
  if (names.some((name) => /\.[jt]sx$/.test(name))) return 'react';
  return '';
}

/**
 * 获取文件扩展名
 */
export const getFileExtraName = (filename: string): string => {
  if (!filename) return '';
  const lastDotIndex = filename.lastIndexOf('.');
  if (lastDotIndex === -1 || lastDotIndex === 0) return '';
  return filename.slice(lastDotIndex + 1);
};

/**
 * 根据文件名获取语言类型（用于 Monaco Editor）
 */
export const getFileLanguage = (filename: string): string => {
  const ext = getFileExtraName(filename);
  const languageMap: Record<string, string> = {
    js: 'javascript',
    jsx: 'javascript',
    ts: 'typescript',
    tsx: 'typescript',
    // Monaco 无内置 sass 语言，映射到 scss 以获得语法高亮与颜色选择器
    sass: 'scss',
    svelte: 'html', // Svelte 直接使用 HTML 语言服务（语法高亮 + 智能提示）
  };
  return languageMap[ext] || ext;
};
