import { Hooks, CompilerPluginParams } from '@/compiler/type';
import { detectFramework, collectErrors, getErrorResult, invalidateCompiled } from './utils';

// Svelte 编译器本地打包，按需动态加载（仅项目中存在 .svelte 文件时才会加载对应分块）
// 不再从 esm.sh/unpkg 等 CDN 运行时加载，离线可用、版本锁定、无供应链风险
let compilerPromise: Promise<any> | null = null;

async function loadSvelteCompiler(): Promise<any> {
  compilerPromise ??= import('svelte/compiler');
  return compilerPromise;
}

export async function transformSvelte(params: CompilerPluginParams): Promise<Error[] | undefined> {
  // 使用统一的框架检测函数，与 Solid 保持一致
  if (!detectFramework(params, ['svelte'])) {
    return undefined;
  }

  const { fileMap } = params;
  const files = Object.values(fileMap);
  const svelteFiles = files.filter(({ filename }) => filename.endsWith('.svelte'));

  if (svelteFiles.length === 0) {
    return undefined;
  }

  const errors: Error[] = [];

  try {
    const compiler = await loadSvelteCompiler();
    const compilerVersion = String((compiler as any).VERSION || '');
    const compilerMajor = Number.parseInt(compilerVersion.split('.')[0] || '0', 10) || 0;

    await Promise.all(
      svelteFiles.map(async (file) => {
        const { code, filename } = file;

        try {
          const baseCompileOptions: Record<string, any> = {
            filename,
            dev: false,
            css: 'injected',
          };

          let result: any;
          if (compilerMajor >= 5) {
            try {
              result = compiler.compile(code, { ...baseCompileOptions, generate: 'client' });
            } catch {
              result = compiler.compile(code, { ...baseCompileOptions });
            }
          } else {
            result = compiler.compile(code, { ...baseCompileOptions, generate: 'dom' });
          }

          file.compiled.js = result.js.code;
          if (result.css?.code) {
            file.compiled.css = result.css.code;
          }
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
  hooks.hook('transform', transformSvelte);
}
