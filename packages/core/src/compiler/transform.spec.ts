import { describe, it, expect } from 'vitest';
import { transformVue3 } from './transform/plugins/transform-vue3';
import { transformTS } from './transform/plugins/transform-ts';
import { transformReact } from './transform/plugins/transform-react';
import { transformSolid } from './transform/plugins/transform-solid';
import { transformSass } from './transform/plugins/transform-scss';
import { File, type CompilerPluginParams } from './type';

function makeParams(
  files: Record<string, File>,
  imports: Record<string, string> = {}
): CompilerPluginParams {
  return {
    fileMap: {
      'import-map.json': new File(
        'import-map.json',
        JSON.stringify({
          imports: Object.fromEntries(
            Object.entries(imports).map(([k, v]) => [k, `https://esm.sh/${k}@${v}`])
          ),
        })
      ),
      ...files,
    },
    result: { errors: [] },
    entry: 'index.html',
    iframe: null as any,
  };
}

describe('transformVue3 SFC 编译', () => {
  it('编译 script setup + template + scoped less', async () => {
    const sfc = `<template>
  <div class="box">{{ msg }}</div>
</template>
<script setup lang="ts">
const msg: string = 'hello';
</script>
<style scoped lang="less">
@size: 16px;
.box { font-size: @size; }
</style>`;
    const file = new File('App.vue', sfc);
    const params = makeParams({ 'App.vue': file });
    const errors = await transformVue3(params);

    expect(errors).toBeUndefined();
    expect(file.compiled.js).toContain('__sfc__');
    expect(file.compiled.js).toContain('msg');
    // script setup 内联模板编译产物（hoisted 模板节点）
    expect(file.compiled.js).toContain('_hoisted_1');
    // scoped 样式编译并带 scopeId
    expect(file.compiled.css).toContain('font-size');
  });

  it('语法错误返回错误清单并清空旧产物', async () => {
    const file = new File(
      'Broken.vue',
      '<template><div></div></template>\n<script setup>const = (;'
    );
    file.compiled.js = 'stale-code';
    file.compiled.css = 'stale-css';
    const params = makeParams({ 'Broken.vue': file });
    const errors = await transformVue3(params);

    expect(errors && errors.length).toBeGreaterThan(0);
    // 编译失败后旧产物被清空，避免预览静默沿用过期代码
    expect(file.compiled.js).toBe('');
    expect(file.compiled.css).toBe('');
  });
});

describe('transformTs TS 转译', () => {
  it('类型标注被剥离', async () => {
    const file = new File('main.ts', 'const n: number = 1;\nexport const s: string = "x";');
    const params = makeParams({ 'main.ts': file });
    const errors = await transformTS(params);

    expect(errors).toBeUndefined();
    expect(file.compiled.js).not.toContain(': number');
    expect(file.compiled.js).toContain('const n = 1');
  });
});

describe('框架检测与转换路由', () => {
  it('无 react import-map 时 react 转换跳过', async () => {
    const file = new File('app.jsx', 'export default () => <div/>;');
    const params = makeParams({ 'app.jsx': file });
    const errors = await transformReact(params);
    expect(errors).toBeUndefined();
    expect(file.compiled.js).toBe('');
  });

  it('react import-map 时 jsx 被转译', async () => {
    const file = new File('app.jsx', 'export default () => <div className="x"/>;');
    const params = makeParams({ 'app.jsx': file }, { react: '18.3.1' });
    const errors = await transformReact(params);
    expect(errors).toBeUndefined();
    expect(file.compiled.js).toContain('React.createElement');
  });

  it('solid import-map 时 solid 转换优先（preset 走 CDN，仅浏览器可测）', async () => {
    // solid preset 经 https 动态 import 加载，node 的 ESM loader 不支持 https 协议，
    // 仅能在浏览器环境实际执行；此处仅验证路由跳过逻辑
    if (typeof window === 'undefined') {
      const noSolid = makeParams({ 'app.tsx': new File('app.tsx', 'const x = 1;') });
      expect(await transformSolid(noSolid)).toBeUndefined();
      console.warn(
        'node 环境不支持 https ESM import，跳过 solid CDN 依赖测试（已由浏览器回归覆盖）'
      );
      return;
    }
    const file = new File('app.tsx', 'export default () => <div class="x"/>;\n');
    const params = makeParams({ 'app.tsx': file }, { 'solid-js': '1.9.19' });
    const errors = await transformSolid(params);
    expect(errors).toBeUndefined();
    // solid 编译产物包含 solid 的响应式运行时引用
    expect(file.compiled.js.length).toBeGreaterThan(0);
    // solid 编译产物引用 solid-js/web 运行时
    expect(file.compiled.js).toContain('solid-js/web');
  });
});

describe('编译报错与预处理器', () => {
  it('编译错误带文件名（所有模块内联在同一份文档里，不带文件名无法定位）', async () => {
    const file = new File('broken.ts', 'const = ;');
    const errors = await transformTS(makeParams({ 'broken.ts': file }));
    expect(errors![0].message).toMatch(/^\[broken\.ts\]/);
  });

  it('.sass 文件按缩进语法编译（此前一律按 SCSS 解析，正确写法也报错）', async () => {
    const file = new File('a.sass', '.box\n  color: red\n');
    const errors = await transformSass(makeParams({ 'a.sass': file }));
    expect(errors).toBeUndefined();
    expect(file.compiled.css).toContain('color: red');
  });

  it('SFC 里 SCSS / LESS 写错时返回错误（此前错误被吞掉，样式静默不生效）', async () => {
    const scss = new File(
      'Bad.vue',
      '<template><div/></template>\n<style lang="scss">.a { color: $undefined; }</style>'
    );
    const scssErrors = await transformVue3(makeParams({ 'Bad.vue': scss }));
    expect(scssErrors?.length).toBeGreaterThan(0);
    expect(scssErrors![0].message).toMatch(/\[Bad\.vue\].*\$undefined|Undefined variable/);
    expect(scss.compiled.css).toBe('');

    const less = new File(
      'Bad2.vue',
      '<template><div/></template>\n<style lang="less">.a { color: @undefined; }</style>'
    );
    const lessErrors = await transformVue3(makeParams({ 'Bad2.vue': less }));
    expect(lessErrors?.length).toBeGreaterThan(0);
    expect(lessErrors![0].message).toMatch(/^\[Bad2\.vue\]/);
  });

  it('SFC 的 lang="sass" 按缩进语法编译', async () => {
    const file = new File(
      'Indent.vue',
      '<template><div class="a"/></template>\n<style lang="sass">.a\n  color: red\n</style>'
    );
    const errors = await transformVue3(makeParams({ 'Indent.vue': file }));
    expect(errors).toBeUndefined();
    expect(file.compiled.css).toContain('color: red');
  });
});
