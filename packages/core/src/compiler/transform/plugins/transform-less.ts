import { Hooks, CompilerPluginParams } from '@/compiler/type';
import { invalidateCompiled, fileError } from './utils';
import { loadLess } from './lazy-compilers';

export async function transformLess(params: CompilerPluginParams): Promise<Error[] | undefined> {
  const { fileMap } = params;
  const files = Object.values(fileMap);
  const errors: Error[] = [];

  await Promise.all(
    files
      .filter((file) => file.filename.endsWith('.less'))
      .map(async (file) => {
        let { code } = file;

        try {
          const less = (await loadLess()).default;
          code = (await less.render(code)).css;
          file.compiled.css = code;
        } catch (error) {
          invalidateCompiled(file);
          errors.push(fileError(file, error));
        }
      })
  );

  return errors.length ? errors : undefined;
}

export default function (hooks: Hooks) {
  hooks.hook('transform', transformLess);
}
