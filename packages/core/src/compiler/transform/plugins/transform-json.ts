import { Hooks, CompilerPluginParams } from '@/compiler/type';
import { MapFile } from '@/constant';
import { collectErrors, getErrorResult } from './utils';

/**
 * JSON 文件编译为 ES 模块：`import data from './data.json'` 直接可用。
 * 此前 JSON 无编译器，compiled.js 为空 → 静默导入得到空对象。
 * import-map.json 是预览配置（import map 注入），不作为数据模块。
 */
export async function transformJSON(params: CompilerPluginParams) {
  const { fileMap } = params;
  const errors: Error[] = [];

  for (const file of Object.values(fileMap)) {
    const { filename } = file;
    if (!filename.endsWith('.json') || filename === MapFile) continue;
    try {
      // 合法性校验：非法 JSON 交由错误浮层提示（JSON5 等方言不在支持范围）
      JSON.parse(file.code);
      file.compiled.js = `export default ${file.code};`;
    } catch (error) {
      file.compiled.js = '';
      errors.push(new Error(`${filename}: ${(error as Error).message}`));
    }
  }

  return getErrorResult(errors);
}

export default function (hooks: Hooks) {
  hooks.hook('transform', transformJSON);
}
