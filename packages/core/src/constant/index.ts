export const COMP_IDENTIFIER = `__sfc__`;
export const modulesKey = `__modules__`;
export const exportKey = `__export__`;
export const dynamicImportKey = `__dynamic_import__`;
export const moduleKey = `__module__`;
export const nextKey = '__next__';
export const scriptRE = /<script\b(?:\s[^>]*>|>)([^]*?)<\/script>/gi;
export const styleRE = /<style\b(?:\s[^>]*>|>)([^]*?)<\/style>/gi;
// 排除带 src 的标签（含远端 CDN module script，需原样保留交给浏览器加载），
// 否则空 content 匹配会把 src 引用整体吞掉
export const scriptModuleRE =
  /<script\b(?![^>]*\bsrc\s*=)[^>]*type\s*=\s*(?:"module"|'module')[^>]*>([^]*?)<\/script>/gi;
export const MapFile = 'import-map.json';
export const fileTypes = [
  '.html',
  '.js',
  '.css',
  '.vue',
  '.ts',
  '.jsx',
  '.tsx',
  '.json',
  '.less',
  '.scss',
  '.sass',
  '.svelte', // Svelte 组件文件
];
export const extensions = ['.js', '.ts', '.json', '.jsx', '.tsx', '.vue', '.svelte'];
export * from './tooltip';

export const CodeSizes = [12, 13, 14, 15, 16, 17, 18];
export const LocalThemeKey = 'onlineeditor_local_theme_key';
