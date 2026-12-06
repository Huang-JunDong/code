import { Hooks, CompilerPluginParams } from '@/compiler/type';
import { getErrorResult } from './utils';

/**
 * SVG 资产编译为 data URL 模块：`import logo from './logo.svg'` 得到可直接
 * 赋给 <img src> 的字符串。此前 SVG 无编译器，导入静默得到空对象。
 * 仅支持文本型 SVG；二进制资产（png/jpg 等）无法从文本文件还原，
 * 导入会得到空模块（Playground 不提供二进制资产，此类引用请使用 CDN 绝对 URL）。
 */
export async function transformAsset(params: CompilerPluginParams) {
  const { fileMap } = params;
  const errors: Error[] = [];

  for (const file of Object.values(fileMap)) {
    if (!file.filename.toLowerCase().endsWith('.svg')) continue;
    file.compiled.js = `export default "data:image/svg+xml,${encodeURIComponent(file.code)}";`;
  }

  return getErrorResult(errors);
}

export default function (hooks: Hooks) {
  hooks.hook('transform', transformAsset);
}
