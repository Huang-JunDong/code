import { describe, it, expect } from 'vitest';
import { compileModulesForPreview } from './module';
import { transformJSON } from './transform/plugins/transform-json';
import { transformAsset } from './transform/plugins/transform-asset';
import { File, type CompilerPluginParams } from './type';

function makeParams(files: Record<string, string>, entry: string): CompilerPluginParams {
  const fileMap: Record<string, File> = {};
  for (const [name, code] of Object.entries(files)) {
    fileMap[name] = new File(name, code);
    if (name.endsWith('.vue')) {
      // Vue SFC 编译产物由 transform 插件填充；此处手工模拟已编译产物
      fileMap[name].compiled.js = `const __sfc__ = {};\nexport default __sfc__;`;
    } else if (/\.(css|scss|less|sass)$/i.test(name)) {
      // CSS 系列的真实产物：compiled.css 为编译后样式，compiled.js 保持空
      fileMap[name].compiled.css = code;
    } else {
      fileMap[name].compiled.js = code;
    }
  }
  return { fileMap, result: { errors: [] }, entry, iframe: null as any };
}

/** JSON/SVG 编译产物由内置插件填充：清空初始值后跑真实 transform 再返回参数 */
async function makeCompiledParams(
  files: Record<string, string>,
  entry: string
): Promise<CompilerPluginParams> {
  const params = makeParams(files, entry);
  for (const file of Object.values(params.fileMap)) {
    if (file.filename.endsWith('.json') || file.filename.toLowerCase().endsWith('.svg')) {
      file.compiled.js = '';
    }
  }
  await transformJSON(params);
  await transformAsset(params);
  return params;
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

  it('动态 import 的目标模块被递归打包', async () => {
    const params = makeParams(
      {
        'index.html': '<body><script type="module">import "./main.js";</script></body>',
        'main.js': 'const m = await import("./lazy.js");\nexport default m;',
        'lazy.js': 'export const tag = "lazy";',
      },
      'index.html'
    );
    const { modules } = await compileModulesForPreview(params);
    // 懒加载目标被编译进 __modules__（此前缺失 → 运行时 undefined）
    expect(modules.find((m) => m.includes('__modules__["lazy.js"]'))).toBeTruthy();
    const mainModule = modules.find((m) => m.includes('__modules__["main.js"]'))!;
    expect(mainModule).toContain('__dynamic_import__("lazy.js")');
  });

  it('动态 import 无扩展名目标被归一化为真实文件 key', async () => {
    const params = makeParams(
      {
        'index.html': '<body><script type="module">import "./main.js";</script></body>',
        'main.js': 'import("./lazy");',
        'lazy.ts': 'export const tag = "lazy-ts";',
      },
      'index.html'
    );
    const { modules } = await compileModulesForPreview(params);
    expect(modules.find((m) => m.includes('__modules__["lazy.ts"]'))).toBeTruthy();
    expect(modules.find((m) => m.includes('__modules__["main.js"]'))!).toContain(
      '__dynamic_import__("lazy.ts")'
    );
  });

  it('../ 上级路径导入被归一化解析', async () => {
    const params = makeParams(
      {
        'index.html': '<body><script type="module">import "/src/main.js";</script></body>',
        'src/main.js': 'import { x } from "../utils/util.js";\nexport default x;',
        'utils/util.js': 'export const x = 1;',
      },
      'index.html'
    );
    const { modules } = await compileModulesForPreview(params);
    expect(modules.find((m) => m.includes('__modules__["utils/util.js"]'))).toBeTruthy();
    expect(modules.find((m) => m.includes('__modules__["src/main.js"]'))).toBeTruthy();
  });

  it('/ 绝对路径导入被归一化解析', async () => {
    const params = makeParams(
      {
        'index.html': '<body><script type="module">import "./main.js";</script></body>',
        'main.js': 'import { x } from "/utils/util.js";\nexport default x;',
        'utils/util.js': 'export const x = 1;',
      },
      'index.html'
    );
    const { modules } = await compileModulesForPreview(params);
    expect(modules.find((m) => m.includes('__modules__["utils/util.js"]'))).toBeTruthy();
  });

  it('JSON 导入编译为数据模块（非空对象）', async () => {
    const params = await makeCompiledParams(
      {
        'index.html': '<body><script type="module">import "./main.js";</script></body>',
        'main.js': 'import data from "./data.json";\nexport default data;',
        'data.json': '{"name": "demo", "count": 3}',
      },
      'index.html'
    );
    const { modules } = await compileModulesForPreview(params);
    const jsonModule = modules.find((m) => m.includes('__modules__["data.json"]'))!;
    expect(jsonModule).toContain('"name": "demo"');
    // export default 经模块转换后为 __module__.default 赋值形态
    expect(jsonModule).toContain('__module__.default');
  });

  it('JSON 语法错误进入编译错误列表而非静默空模块', async () => {
    const params = await makeCompiledParams(
      {
        'main.js': 'export default 1;',
        'data.json': '{invalid}',
      },
      'main.js'
    );
    // transform 插件的返回值由 Compiler.run 收集进 result.errors；直调时取返回值
    const errors = await transformJSON(params);
    expect(errors).toHaveLength(1);
    expect(errors![0].message).toMatch(/data\.json/);
    expect(params.fileMap['data.json'].compiled.js).toBe('');
  });

  it('import-map.json 不被当作数据模块编译', async () => {
    const params = await makeCompiledParams(
      {
        'main.js': 'export default 1;',
        'import-map.json': '{"imports": {"vue": "https://unpkg.com/vue"}}',
      },
      'main.js'
    );
    expect(params.fileMap['import-map.json'].compiled.js).toBe('');
  });

  it('html 入口的 src 引用支持绝对路径与无扩展名', async () => {
    const params = makeParams(
      {
        'index.html': '<body><script type="module" src="/src/main"></script></body>',
        'src/main.ts': 'export const x = 1;',
      },
      'index.html'
    );
    const { modules, html } = await compileModulesForPreview(params);
    expect(modules.find((m) => m.includes('__modules__["src/main.ts"]'))).toBeTruthy();
    expect(html[0]).not.toContain('<script');
  });

  it('html 本地样式 link 被内联收集', async () => {
    const params = makeParams(
      {
        'index.html':
          '<html><head><link rel="stylesheet" href="./style.css"></head><body></body></html>',
        'style.css': '.box { color: blue; }',
      },
      'index.html'
    );
    const { styles, html, links } = await compileModulesForPreview(params);
    expect(styles.join('\n')).toContain('color: blue');
    expect(html[0]).not.toContain('<link');
    // 本地文件不走 import-map 的 CDN link 协议
    expect(links.join('\n')).not.toContain('style.css');
  });

  it('html 经典脚本 src 被内联到原位置', async () => {
    const params = makeParams(
      {
        'index.html':
          '<body><script src="./legacy.js"></script><script type="module">import "./main.js";</script></body>',
        'legacy.js': 'window.__legacy__ = true;',
        'main.js': 'export default 1;',
      },
      'index.html'
    );
    const { html } = await compileModulesForPreview(params);
    expect(html[0]).toContain('<script>window.__legacy__ = true;</script>');
    expect(html[0]).not.toContain('src="./legacy.js"');
  });

  it('远端 script/link 引用保留原样', async () => {
    const params = makeParams(
      {
        'index.html':
          '<head><link rel="stylesheet" href="https://cdn.example.com/a.css"></head>' +
          '<body><script src="https://cdn.example.com/b.js"></script>' +
          '<script type="module" src="https://esm.example.com/c.js"></script></body>',
      },
      'index.html'
    );
    const { html } = await compileModulesForPreview(params);
    expect(html[0]).toContain('https://cdn.example.com/a.css');
    expect(html[0]).toContain('https://cdn.example.com/b.js');
    expect(html[0]).toContain('https://esm.example.com/c.js');
  });

  it('SVG 导入编译为 data URL 字符串', async () => {
    const params = await makeCompiledParams(
      {
        'main.js': 'import logo from "./logo.svg";\nexport default logo;',
        'logo.svg': '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
      },
      'main.js'
    );
    const { modules } = await compileModulesForPreview(params);
    const svgModule = modules.find((m) => m.includes('__modules__["logo.svg"]'))!;
    expect(svgModule).toContain('data:image/svg+xml');
    expect(svgModule).toContain('__module__.default');
  });
});

describe('模块转换：全链路审查发现的问题', () => {
  const entryHtml = (body: string) => ({ 'index.html': `<body>${body}</body>` });

  it('类继承从相对路径导入的类：顶层 / 默认导出 / 函数体内都不崩，产物是合法脚本', async () => {
    // 此前取 parentStack[1] 定位插入点，类自己就是顶层语句时它是 undefined，整次编译抛错
    for (const body of [
      'class Foo extends Base {}\nconsole.log(Foo);',
      'export default class extends Base {}',
      'function make() { class Foo extends Base {} return Foo }\nconsole.log(make);',
    ]) {
      const params = makeParams(
        {
          ...entryHtml('<script type="module">import "./main.js";</script>'),
          'main.js': `import { Base } from "./base.js";\n${body}`,
          'base.js': 'export class Base {}',
        },
        'index.html'
      );
      const { modules } = await compileModulesForPreview(params);
      const main = modules.find((m) => m.includes('__modules__["main.js"]'))!;
      expect(main).toContain('const Base = __import_1__.Base');
      expect(() => new Function(main)).not.toThrow();
    }
  });

  it('从 npm 包再导出不再被当成缺失文件', async () => {
    const params = makeParams(
      {
        ...entryHtml('<script type="module">import "./a.js"; import "./b.js";</script>'),
        'a.js': 'export { ref } from "vue";',
        'b.js': 'export * from "vue";',
        'import-map.json': JSON.stringify({ imports: { vue: 'https://esm.sh/vue@3.5.47' } }),
      },
      'index.html'
    );
    const { modules } = await compileModulesForPreview(params);
    expect(params.result.errors).toEqual([]);
    const a = modules.find((m) => m.includes('__modules__["a.js"]'))!;
    expect(a).toContain('import { ref } from "vue"');
    expect(a).toContain('__export__(__module__, "ref", () => ref)');
    expect(modules.find((m) => m.includes('__modules__["b.js"]'))!).toContain(
      'import * as __reexport_0__ from "vue"'
    );
  });

  it('依赖没在 import-map.json 里声明时给出明确报错（此前预览空白且没有任何提示）', async () => {
    const files = {
      ...entryHtml('<script type="module">import "./main.js";</script>'),
      'main.js': 'import { createApp } from "vue";',
    };
    const missing = makeParams(files, 'index.html');
    await compileModulesForPreview(missing);
    expect(missing.result.errors.map((e) => e.message).join('\n')).toMatch(
      /"vue".*import-map\.json/
    );

    // 以 "/" 结尾的前缀映射同样算已声明；带协议的地址不需要 import-map
    const declared = makeParams(
      {
        ...files,
        'main.js': 'import x from "antd/lib/x";\nconst url = import("https://esm.sh/lodash@4");',
        'import-map.json': JSON.stringify({ imports: { 'antd/': 'https://esm.sh/antd@5/' } }),
      },
      'index.html'
    );
    await compileModulesForPreview(declared);
    expect(declared.result.errors).toEqual([]);
  });

  it('import-map.json 不是合法 JSON 时报错，而不是让所有依赖都报"未声明"', async () => {
    const params = makeParams(
      {
        ...entryHtml('<script type="module">import "./main.js";</script>'),
        'main.js': 'import "vue";',
        'import-map.json': '{ "imports": {',
      },
      'index.html'
    );
    await compileModulesForPreview(params);
    expect(params.result.errors).toHaveLength(1);
    expect(params.result.errors[0].message).toMatch(/import-map\.json 不是合法的 JSON/);
  });

  it('入口里有多段内联模块脚本时只声明一次模块对象', async () => {
    const params = makeParams(
      entryHtml(
        '<script type="module">const a = 1; console.log(a);</script><p>hi</p><script type="module">console.log("second");</script>'
      ),
      'index.html'
    );
    const { modules, html } = await compileModulesForPreview(params);
    const entry = modules[modules.length - 1];
    expect(entry.match(/const __module__ =/g)).toHaveLength(1);
    expect(() => new Function(entry)).not.toThrow();
    expect(html[0]).toContain('<p>hi</p>');
  });

  it('<script src> 的 type 写在 src 之后、或不带引号，仍只按模块脚本处理一次', async () => {
    // 此前要求 type 在 src 之前且带引号，否则被当成经典脚本原样内联，同时又按模块编译
    for (const tag of [
      '<script src="./main.js" type="module"></script>',
      '<script src=./main.js type=module></script>',
    ]) {
      const params = makeParams(
        {
          'index.html': `<body>${tag}</body>`,
          'main.js': 'import "./util.js"; console.log("ran");',
          'util.js': 'export const ok = 1;',
        },
        'index.html'
      );
      const { modules, html } = await compileModulesForPreview(params);
      expect(modules.find((m) => m.includes('__modules__["main.js"]'))).toBeTruthy();
      expect(modules.find((m) => m.includes('__modules__["util.js"]'))).toBeTruthy();
      expect(html[0]).not.toContain('import "./util.js"');
      expect(html[0]).not.toContain('<script');
    }
  });

  it('入口引用了不存在的脚本时报错，而不是悄悄删掉', async () => {
    for (const tag of [
      '<script type="module" src="./missing.js"></script>',
      '<script src="./missing.js"></script>',
    ]) {
      const params = makeParams({ 'index.html': `<body>${tag}</body>` }, 'index.html');
      await compileModulesForPreview(params);
      expect(params.result.errors.map((e) => e.message).join('\n')).toMatch(
        /index\.html.*missing\.js/
      );
    }
  });

  it('找不到相对导入的文件时，报错里带上引用方', async () => {
    const params = makeParams(
      {
        ...entryHtml('<script type="module">import "./main.js";</script>'),
        'main.js': 'import { x } from "./missing.js";',
      },
      'index.html'
    );
    await expect(compileModulesForPreview(params)).rejects.toThrow(/\[main\.js\].*missing\.js/);
  });

  it('父组件的样式排在子组件样式之后（与 Vite 一致，可覆盖子组件样式）', async () => {
    const params = makeParams(
      {
        ...entryHtml('<script type="module">import "./parent.js";</script>'),
        'parent.js': 'import "./child.js";',
        'child.js': '',
      },
      'index.html'
    );
    (params.fileMap['parent.js'] as File).compiled.css = '.box { color: red; }';
    (params.fileMap['child.js'] as File).compiled.css = '.box { color: blue; }';
    const { styles } = await compileModulesForPreview(params);
    expect(styles.indexOf('.box { color: red; }')).toBeGreaterThan(
      styles.indexOf('.box { color: blue; }')
    );
  });
});
