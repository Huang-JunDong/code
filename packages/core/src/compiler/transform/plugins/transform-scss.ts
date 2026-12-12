import { Hooks, CompilerPluginParams } from '@/compiler/type';
import { invalidateCompiled, fileError } from './utils';
import { loadSass } from './lazy-compilers';

export async function transformSass(params: CompilerPluginParams): Promise<Error[] | undefined> {
  const { fileMap } = params;
  const files = Object.values(fileMap);
  const errors: Error[] = [];

  await Promise.all(
    files
      .filter(({ filename }) => filename.endsWith('.sass') || filename.endsWith('.scss'))
      .map(async (file) => {
        let { code } = file;

        try {
          // .sass 是缩进语法，必须显式指定；此前一律按 SCSS 解析，正确写法也报错
          const { compileString } = await loadSass();
          code = (
            await compileString(code, {
              syntax: file.filename.endsWith('.sass') ? 'indented' : 'scss',
            })
          ).css;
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
  hooks.hook('transform', transformSass);
}
