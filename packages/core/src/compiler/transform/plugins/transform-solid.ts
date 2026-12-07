import * as Babel from '@babel/standalone';
import { Hooks, CompilerPluginParams } from '@/compiler/type';
import { detectFramework, collectErrors, getErrorResult, invalidateCompiled } from './utils';

// Solid JSX 转换：babel-preset-solid 需以 ESM 形式与 @babel/standalone 组合，
// 其 npm 包（CJS 工厂）在打包环境下与 standalone 内置插件表不兼容（_applyDefaults 冲突），
// 因此这是工具链 CDN 本地化的唯一例外：运行时从 esm.sh 加载 ESM 版 preset。
// 待 babel-preset-solid 发布原生 ESM/Babel 8 兼容版本后可回归本地打包。
const SOLID_PRESET_URL = 'https://cdn.jsdmirror.com/npm/babel-preset-solid@1.9.19/+esm';

let presetPromise: Promise<any> | null = null;
let presetRegistered = false;

async function ensureSolidPreset(): Promise<void> {
  if (presetRegistered) return;
  presetPromise ??= (async () => {
    const solidPreset = (await import(/* @vite-ignore */ SOLID_PRESET_URL)).default;
    Babel.registerPreset('solid', solidPreset);
    presetRegistered = true;
  })();
  return presetPromise;
}

export async function transformSolid(params: CompilerPluginParams): Promise<Error[] | undefined> {
  // 使用统一的框架检测函数
  if (!detectFramework(params, ['solid-js'])) {
    return undefined;
  }

  const { fileMap } = params;
  const files = Object.values(fileMap);
  const solidFiles = files.filter(
    ({ filename }) => filename.endsWith('.tsx') || filename.endsWith('.jsx')
  );

  if (solidFiles.length === 0) {
    return undefined;
  }

  const errors: Error[] = [];

  try {
    await ensureSolidPreset();

    await Promise.all(
      solidFiles.map(async (file) => {
        const { code, filename } = file;

        try {
          const result = Babel.transform(code, {
            filename,
            presets: [['typescript', { isTSX: true, allExtensions: true }], 'solid'],
          });
          file.compiled.js = result?.code || '';
        } catch (error) {
          invalidateCompiled(file);
          collectErrors(errors, error);
        }
      })
    );
  } catch (error) {
    collectErrors(errors, error);
  }

  return getErrorResult(errors);
}

export default function (hooks: Hooks) {
  hooks.hook('transform', transformSolid);
}
