import { Hooks, CompilerPluginParams } from '@/compiler/type';
import {
  detectFramework,
  collectErrors,
  getErrorResult,
  invalidateCompiled,
  fileError,
} from './utils';
import { loadBabel } from './lazy-compilers';

// Solid JSX 转换：babel-preset-solid 需以 ESM 形式与 @babel/standalone 组合，
// 其 npm 包（CJS 工厂）在打包环境下与 standalone 内置插件表不兼容（_applyDefaults 冲突），
// 因此这是工具链 CDN 本地化的唯一例外：运行时从 esm.sh 加载 ESM 版 preset。
// 待 babel-preset-solid 发布原生 ESM/Babel 8 兼容版本后可回归本地打包。
const SOLID_PRESET_URL = 'https://esm.sh/babel-preset-solid@1.9.19';

let presetPromise: Promise<any> | null = null;
let presetRegistered = false;

async function ensureSolidPreset(): Promise<void> {
  if (presetRegistered) return;
  presetPromise ??= (async () => {
    const solidPreset = (await import(/* @vite-ignore */ SOLID_PRESET_URL)).default;
    const Babel = await loadBabel();
    Babel.registerPreset('solid', solidPreset);
    presetRegistered = true;
  })().catch((error) => {
    // 加载失败不缓存：此前失败的 Promise 被永久记住，一次网络失败后
    // Solid 项目会一直编译成空，只能刷新整页
    presetPromise = null;
    throw error;
  });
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
          const Babel = await loadBabel();
          const result = Babel.transform(code, {
            filename,
            presets: [['typescript', { isTSX: true, allExtensions: true }], 'solid'],
          });
          file.compiled.js = result?.code || '';
        } catch (error) {
          invalidateCompiled(file);
          collectErrors(errors, fileError(file, error));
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
