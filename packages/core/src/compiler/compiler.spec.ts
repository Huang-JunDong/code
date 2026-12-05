import { describe, it, expect } from 'vitest';
import { buildPreviewDocument } from './plugins/emit-html';
import { Compiler } from './index';
import { File } from './type';

describe('buildPreviewDocument srcdoc 组装', () => {
  const base = {
    styles: [] as string[],
    links: [] as string[],
    headScripts: [] as string[],
    modules: [] as string[],
    linkMap: {} as Record<string, string>,
  };

  it('import map 注入为首个 head 脚本', () => {
    const doc = buildPreviewDocument({
      ...base,
      html: '<!DOCTYPE html>\n<html>\n<head></head>\n<body></body>\n</html>',
      importMapCode: '{"imports": {"vue": "https://esm.sh/vue@3.5.26"}}',
    });
    const firstScript = doc.indexOf('<script');
    expect(doc.slice(firstScript, firstScript + 30)).toContain('type="importmap"');
    expect(doc).toContain('esm.sh/vue@3.5.26');
  });

  it('模块脚本被转义 </script> 闭合并按序内联到 body 末尾', () => {
    const doc = buildPreviewDocument({
      ...base,
      html: '<html><head></head><body><div id="app"></div></body></html>',
      importMapCode: '{"imports": {}}',
      modules: ['const s = "</script><b>injected</b>";', 'window.__modules__["b"] = {};'],
    });
    // 用户字符串中的闭合标签被转义，不会终止脚本
    expect(doc).toContain('<\\/script>');
    // 模块按序出现在 </body> 之前
    const moduleA = doc.indexOf('const s = ');
    const moduleB = doc.indexOf('window.__modules__["b"]');
    const bodyClose = doc.indexOf('</body>');
    expect(moduleA).toBeGreaterThan(-1);
    expect(moduleB).toBeGreaterThan(moduleA);
    expect(moduleB).toBeLessThan(bodyClose);
  });

  it('缺失入口 HTML 时回退到最小文档', () => {
    const doc = buildPreviewDocument({
      ...base,
      importMapCode: '{"imports": {}}',
      modules: ['console.log(1)'],
    });
    expect(doc).toContain('<!DOCTYPE html>');
    expect(doc).toContain('console.log(1)');
  });

  it('运行时垫片包含错误桥接与 storage 垫片', () => {
    const doc = buildPreviewDocument({ ...base, importMapCode: '{"imports": {}}' });
    expect(doc).toContain('__codeplayer_runtime_error__');
    expect(doc).toContain('localStorage');
    expect(doc).toContain('__export__');
    expect(doc).toContain('__dynamic_import__');
  });

  it('headScripts 内联于 </head> 前并做转义', () => {
    const doc = buildPreviewDocument({
      ...base,
      importMapCode: '{"imports": {}}',
      headScripts: ['window.eruda = "</script>x";'],
    });
    expect(doc).toContain('window.eruda = "<\\/script>x";');
    const erudaIdx = doc.indexOf('window.eruda');
    expect(erudaIdx).toBeLessThan(doc.indexOf('</head>'));
  });

  it('link 与 style 注入 head', () => {
    const doc = buildPreviewDocument({
      ...base,
      html: '<html><head></head><body></body></html>',
      importMapCode: '{"imports": {}}',
      styles: ['body { color: red; }'],
      links: ['@arco-design/web-vue/dist/arco.css'],
      linkMap: { '@arco-design/web-vue/': 'https://esm.sh/@arco-design/web-vue/' },
    });
    expect(doc).toContain('body { color: red; }');
    expect(doc).toContain('<link rel="stylesheet"');
    expect(doc).toContain('https://esm.sh/@arco-design/web-vue/dist/arco.css');
  });
});

describe('Compiler 插件管线', () => {
  it('钩子按生命周期顺序执行', async () => {
    const compiler = new Compiler();
    const order: string[] = [];
    compiler.hooks.hook('before-transform', () => order.push('before-transform'));
    compiler.hooks.hook('transform', () => order.push('transform'));
    compiler.hooks.hook('before-compile', () => order.push('before-compile'));
    compiler.hooks.hook('compile-module', () => order.push('compile-module'));
    compiler.hooks.hook('before-emit', () => order.push('before-emit'));
    compiler.hooks.hook('emit', () => order.push('emit'));
    compiler.hooks.hook('after-emit', () => order.push('after-emit'));

    const file = new File('main.js', 'console.log(1)');
    file.compiled.js = 'console.log(1)';
    await compiler.run({
      fileMap: { 'main.js': file },
      result: { errors: [] },
      entry: 'main.js',
      iframe: null as any,
    });

    expect(order).toEqual([
      'before-transform',
      'transform',
      'before-compile',
      'compile-module',
      'before-emit',
      'emit',
      'after-emit',
    ]);
  });

  it('transform 插件返回的错误被收集进 result.errors', async () => {
    const compiler = new Compiler({
      plugins: [
        (hooks) => {
          hooks.hook('transform', () => [new Error('boom-transform')]);
        },
      ],
    });
    const file = new File('main.js', 'console.log(1)');
    file.compiled.js = 'console.log(1)';
    const result = { errors: [] as Error[] };
    await compiler.run({
      fileMap: { 'main.js': file },
      result,
      entry: 'main.js',
      iframe: null as any,
    });
    expect(result.errors.length).toBe(1);
    expect(result.errors[0].message).toBe('boom-transform');
  });

  it('compile-module 返回值透传给 emit 阶段（hookable 6 兼容）', async () => {
    let received: any = null;
    const compiler = new Compiler({
      plugins: [
        (hooks) => {
          hooks.hook('compile-module', () => ({
            modules: ['m'],
            styles: [],
            links: [],
            html: ['h'],
          }));
          hooks.hook('emit', (_params: any, result: any) => {
            received = result;
          });
        },
      ],
    });
    const file = new File('main.js', 'console.log(1)');
    file.compiled.js = 'console.log(1)';
    await compiler.run({
      fileMap: { 'main.js': file },
      result: { errors: [] },
      entry: 'main.js',
      iframe: null as any,
    });
    expect(received).toEqual({ modules: ['m'], styles: [], links: [], html: ['h'] });
  });
});
