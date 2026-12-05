import { createHooks, Hookable } from 'hookable';
import { builtInPlugins } from './transform/plugins';
import { File } from './type';
import { Plugin, CompilerPluginParams, CompilerPluginResult } from './type';

export * from './file-system';
export * from './module';
export * from './type';

interface CompilerOptions {
  plugins?: Array<Plugin>;
  vueVersion?: 2 | 3;
}

export class Compiler {
  hooks: Hookable<Record<string, any>, string>;
  vueVersion: 2 | 3;
  private _ready: Promise<void>;

  constructor(options?: CompilerOptions) {
    this.hooks = createHooks();
    this.vueVersion = options?.vueVersion || 3;
    this._ready = this.init(options?.plugins || []);
  }

  /**
   * 等待编译器初始化完成
   */
  async ready(): Promise<void> {
    return this._ready;
  }

  private async init(_plugins: Array<Plugin>) {
    [...builtInPlugins(this.vueVersion), ..._plugins].forEach((plugin) => {
      plugin(this.hooks);
    });
    await this.hooks.callHook('after-init');
  }

  async run(params: CompilerPluginParams) {
    // 确保初始化完成
    await this._ready;
    // before-transform
    await this.hooks.callHook('before-transform', params);
    // transform
    // 注意：hookable 6 的 callHook 不再透传回调返回值，
    // 因此 transform 插件返回的 Error[] 需通过 callHookWith 显式收集
    const transformErrors = await this.hooks.callHookWith(
      async (hooks: Array<(...args: any[]) => any>, args: any[]) => {
        const collected: Error[] = [];
        for (const hook of hooks) {
          const res = (await hook(...args)) as Error[] | undefined;
          if (Array.isArray(res)) {
            collected.push(...res);
          }
        }
        return collected;
      },
      'transform' as any,
      [params] as any
    );
    if (transformErrors?.length) {
      params.result.errors.push(...(transformErrors as Error[]));
    }
    // before-compile
    await this.hooks.callHook('before-compile', params);
    // compile-module（生成预览模块产物，同样需要显式收集返回值）
    const compiledResult = (await this.hooks.callHookWith(
      async (hooks: Array<(...args: any[]) => any>, args: any[]) => {
        let res: CompilerPluginResult | undefined;
        for (const hook of hooks) {
          res = (await hook(...args)) as CompilerPluginResult | undefined;
        }
        return res;
      },
      'compile-module' as any,
      [params] as any
    )) as CompilerPluginResult;
    // before-emit
    await this.hooks.callHook('before-emit', params, compiledResult);
    // emit
    await this.hooks.callHook('emit', params, compiledResult);
    // after-emit
    await this.hooks.callHook('after-emit', params, compiledResult);
  }

  // 文件转换
  async transform(files: File[], result: { errors: Error[] }) {
    await this._ready;
    const transformTasks = files.map(async (file) => {
      const errors = await this.hooks.callHook('transform', file);
      if (errors) {
        result.errors.push(...errors);
      }
    });
    await Promise.all(transformTasks);
  }
}
