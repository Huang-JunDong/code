import { describe, it, expect } from 'vitest';
import { compileModulesForPreview } from './module';
import { File, type CompilerPluginParams } from './type';

function makeParams(files: Record<string, string>, entry: string): CompilerPluginParams {
  const fileMap: Record<string, File> = {};
  for (const [name, code] of Object.entries(files)) {
    fileMap[name] = new File(name, code);
    if (name.endsWith('.vue')) {
      // Vue SFC 编译产物由 transform 插件填充；此处手工模拟已编译产物
      fileMap[name].compiled.js = `const __sfc__ = {};\nexport default __sfc__;`;
    } else {
      fileMap[name].compiled.js = code;
    }
  }
  return { fileMap, result: { errors: [] }, entry, iframe: null as any };
}

describe('compileModulesForPreview 模块转换', () => {
  it('相对导入被转换为 __modules__ 查找', async () => {
    const params = makeParams(
      {
        'index.html': '<body><script type="module">import "./main.js";</script></body>',
        'main.js': 'import { hello } from "./util.js";\nconsole.log(hello());',
        'util.js': 'export function hello() { return "hi"; }',
      },
      'index.html'
    );
    const { modules, html } = await compileModulesForPreview(params);

    // html 文档剥离了模块脚本
    expect(html[0]).not.toContain('import "./main.js"');
    // 模块按依赖序（util.js 先于 main.js）
    const utilModule = modules.find((m) => m.includes('__modules__["util.js"]'));
    const mainModule = modules.find((m) => m.includes('__modules__["main.js"]'));
    expect(utilModule).toBeTruthy();
    expect(mainModule).toBeTruthy();
    expect(modules.indexOf(utilModule!)).toBeLessThan(modules.indexOf(mainModule!));
    // 导入绑定被替换为模块引用
    expect(mainModule).toContain('__import_1__.hello');
    // 导出被转换为 getter 定义
    expect(utilModule).toContain('__export__');
  });

  it('默认导出匿名表达式被改写为 __module__.default', async () => {
    const params = makeParams(
      {
        'index.html': '<body><script type="module">import "./comp.js";</script></body>',
        'comp.js': 'export default { name: "comp" };',
      },
      'index.html'
    );
    const { modules } = await compileModulesForPreview(params);
    const compModule = modules.find((m) => m.includes('__modules__["comp.js"]'))!;
    expect(compModule).toContain('__module__.default =');
  });

  it('缺失的相对导入抛出可读错误', async () => {
    const params = makeParams(
      {
        'index.html': '<body><script type="module">import "./main.js";</script></body>',
        'main.js': 'import { x } from "./missing.js";',
      },
      'index.html'
    );
    await expect(compileModulesForPreview(params)).rejects.toThrow(/missing.js/i);
  });

  it('html 中的内联样式被收集', async () => {
    const params = makeParams(
      {
        'index.html': '<html><head><style>body { color: red; }</style></head><body></body></html>',
      },
      'index.html'
    );
    const { styles } = await compileModulesForPreview(params);
    expect(styles.join('\n')).toContain('color: red');
  });
});
