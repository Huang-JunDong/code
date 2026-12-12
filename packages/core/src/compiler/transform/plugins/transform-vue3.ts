import hashId from 'hash-sum';
import { COMP_IDENTIFIER } from '@/constant';
import { transform } from 'sucrase';
import {
  SFCDescriptor,
  BindingMetadata,
  CompilerOptions,
  parse,
  compileStyleAsync,
  compileScript,
  compileTemplate,
  rewriteDefault,
} from '@vue/compiler-sfc';
import { Hooks, CompilerPluginParams } from '@/compiler/type';
import { invalidateCompiled, fileError } from './utils';
import { loadLess, loadSass } from './lazy-compilers';

export const transformVue3 = async (params: CompilerPluginParams): Promise<Error[] | undefined> => {
  const { fileMap } = params;
  const files = Object.values(fileMap);
  const _errors: Error[] = [];

  await Promise.all(
    files
      .filter(({ filename }) => filename.endsWith('.vue'))
      .map(async (file) => {
        const { filename, code, compiled } = file;

        const id = hashId(filename);
        // 报错统一带上文件名：所有模块内联在同一份预览文档里，不带文件名无法定位
        const pushErrors = (...errs: Error[]) =>
          _errors.push(...errs.map((e) => fileError(file, e)));

        const { errors, descriptor } = parse(code, {
          filename,
          sourceMap: true,
        });

        if (errors.length) {
          pushErrors(...errors);
          invalidateCompiled(file);
          return;
        }

        const scriptLang =
          (descriptor.script && descriptor.script.lang) ||
          (descriptor.scriptSetup && descriptor.scriptSetup.lang);
        const isTS = scriptLang === 'ts';

        if (scriptLang && scriptLang !== 'ts' && scriptLang !== 'js') {
          pushErrors(new Error(`Only lang="ts" or lang="js" is supported for <script> blocks.`));
          invalidateCompiled(file);
          return;
        }

        const hasScoped = descriptor.styles.some((s) => s.scoped);
        let clientCode = '';

        const appendSharedCode = (code: string) => {
          clientCode += code;
        };

        // script
        const clientScriptResult = await doCompileScript(descriptor, id, isTS);
        if (!clientScriptResult) {
          return;
        }
        const [clientScript, bindings, scriptErrors] = clientScriptResult;
        if (scriptErrors) {
          pushErrors(...scriptErrors);
          invalidateCompiled(file);
          return;
        }
        clientCode += clientScript;

        // template
        if (descriptor.template && !descriptor.scriptSetup) {
          const [code, templateErrors] = await doCompileTemplate(descriptor, id, bindings, isTS);
          if (templateErrors) {
            pushErrors(...templateErrors);
            invalidateCompiled(file);
            return;
          }
          clientCode += code;
        }

        if (hasScoped) {
          appendSharedCode(`\n${COMP_IDENTIFIER}.__scopeId = ${JSON.stringify(`data-v-${id}`)}`);
        }

        if (clientCode) {
          appendSharedCode(
            `\n${COMP_IDENTIFIER}.__file = ${JSON.stringify(filename)}` +
              `\nexport default ${COMP_IDENTIFIER}`
          );
          compiled.js = clientCode.trim();
        }

        // css 处理
        const [css, styleErrors] = await doCompileStyle(descriptor, id, filename);
        if (styleErrors) {
          pushErrors(...styleErrors);
          invalidateCompiled(file);
          return;
        }
        if (css) {
          compiled.css = css.trim();
        } else {
          compiled.css = '';
        }
      })
  );

  return _errors.length ? _errors : undefined;
};

async function doCompileStyle(
  descriptor: SFCDescriptor,
  id: string,
  filename: string
): Promise<[string, Error[] | null]> {
  // styles
  let css = '';

  for (const style of descriptor.styles) {
    if (style.module) {
      return ['', [new Error(`<style module> is not supported in the playground.`)]];
    }

    let source = style.content;

    if (style.lang === 'less') {
      try {
        const less = (await loadLess()).default;
        source = (await less.render(source)).css;
      } catch (error) {
        // 预处理器报错就直接返回。此前只是先记下错误、继续交给 postcss：
        // postcss 能解析 $变量 / less 嵌套而不报错，于是未编译的源码被当成 CSS 输出，错误被吞掉
        return ['', [new Error(String(error))]];
      }
    } else if (style.lang === 'scss' || style.lang === 'sass') {
      try {
        // lang="sass" 是缩进语法，必须显式指定；按 SCSS 解析必然报错
        const { compileString: compileSassString } = await loadSass();
        source = compileSassString(source, {
          syntax: style.lang === 'sass' ? 'indented' : 'scss',
        }).css;
      } catch (error) {
        return ['', [new Error(String(error))]];
      }
    }

    const styleResult = await compileStyleAsync({
      // ...vue3SFCOptions?.style,
      source,
      filename,
      id,
      scoped: style.scoped,
      modules: !!style.module,
    });

    if (styleResult.errors.length) {
      // postcss uses pathToFileURL which isn't polyfilled in the browser
      // ignore these errors for now
      const firstError = styleResult.errors[0];
      const errorMessage = typeof firstError === 'string' ? firstError : firstError.message;
      if (!errorMessage?.includes('pathToFileURL')) {
        return ['', styleResult.errors.map((e) => (typeof e === 'string' ? new Error(e) : e))];
      }
      // proceed even if css compile errors
    }
    if (styleResult.code) {
      css += styleResult.code + '\n';
    }
  }

  return [css, null];
}

async function doCompileScript(
  descriptor: SFCDescriptor,
  id: string,
  isTS: boolean
): Promise<[string, BindingMetadata | undefined, Error[] | null] | undefined> {
  const scriptLang =
    (descriptor.script && descriptor.script.lang) ||
    (descriptor.scriptSetup && descriptor.scriptSetup.lang);

  if (scriptLang && !isTS && scriptLang !== 'js') {
    return [
      '',
      undefined,
      [new Error(`Only lang="ts" or lang="js" is supported for <script> blocks.`)],
    ];
  }

  if (descriptor.script || descriptor.scriptSetup) {
    try {
      const expressionPlugins: CompilerOptions['expressionPlugins'] = isTS
        ? ['typescript', 'jsx']
        : undefined;
      const compiledScript = compileScript(descriptor, {
        inlineTemplate: true,
        // ...vue3SFCOptions?.script,
        id,
        templateOptions: {
          // ...vue3SFCOptions?.template,
          ssr: false,
          compilerOptions: {
            // ...vue3SFCOptions?.template?.compilerOptions,
            expressionPlugins,
          },
        },
      });
      let code = `\n` + rewriteDefault(compiledScript.content, COMP_IDENTIFIER, expressionPlugins);

      if ((descriptor.script || descriptor.scriptSetup)!.lang === 'ts') {
        code = transform(code, {
          transforms: ['typescript'],
        }).code;
      }

      return [code, compiledScript.bindings, null];
    } catch (e: any) {
      const error = new Error(e.message || String(e));
      error.stack = e.stack?.split('\n').slice(0, 12).join('\n');
      return ['', undefined, [error]];
    }
  } else {
    return [`\nconst ${COMP_IDENTIFIER} = {}`, undefined, null];
  }
}

async function doCompileTemplate(
  descriptor: SFCDescriptor,
  id: string,
  bindingMetadata: BindingMetadata | undefined,
  isTS: boolean
): Promise<[string, Error[] | null]> {
  const templateResult = compileTemplate({
    // ...vue3SFCOptions?.template,
    source: descriptor.template!.content,
    filename: descriptor.filename,
    id,
    scoped: descriptor.styles.some((s) => s.scoped),
    slotted: descriptor.slotted,
    ssr: false,
    isProd: false,
    compilerOptions: {
      // ...vue3SFCOptions?.template?.compilerOptions,
      bindingMetadata,
      expressionPlugins: isTS ? ['typescript'] : undefined,
    },
  });
  if (templateResult.errors.length) {
    return ['', templateResult.errors as Error[]];
  }

  const fnName = 'render';

  let code =
    `\n${templateResult.code.replace(
      /\nexport (function|const) (render|ssrRender)/,
      `$1 ${fnName}`
    )}` + `\n${COMP_IDENTIFIER}.${fnName} = ${fnName}`;

  if ((descriptor.script || descriptor.scriptSetup)?.lang === 'ts') {
    code = transform(code, {
      transforms: ['typescript'],
    }).code;
  }

  return [code, null];
}

export default function (hooks: Hooks) {
  hooks.hook('transform', transformVue3);
}
