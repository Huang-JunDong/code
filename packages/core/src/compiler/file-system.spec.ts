import { describe, it, expect } from 'vitest';
import { getTemplate, inferAppType, getFileLanguage, getFileExtraName } from './file-system';
import { MapFile } from '@/constant';

describe('getTemplate 模板映射', () => {
  it('各 appType 均返回含入口与 import-map 的模板', () => {
    for (const appType of ['vue', 'vue2', 'vue3', 'react', 'solid', 'svelte', 'html', 'js', 'ts']) {
      const files = getTemplate(appType);
      expect(Object.keys(files).length).toBeGreaterThan(0);
      expect(files[MapFile]).toBeTruthy();
    }
  });

  it('未知 appType 回退到 typescript 模板', () => {
    const files = getTemplate('unknown-type');
    expect(files['index.ts']).toBeTruthy();
  });

  it('appType 恰好是对象原型上的属性名（如 __proto__）时也回退', () => {
    // templateMap[appType] 会取到 Object.prototype，得到一个"空编辑器"
    for (const appType of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
      expect(getTemplate(appType)['index.ts']).toBeTruthy();
    }
  });
});

describe('inferAppType 按文件内容推断模板', () => {
  it('有依赖声明时看 import 的包', () => {
    expect(inferAppType({ 'main.ts': "import { createApp } from 'vue';" })).toBe('vue3');
    expect(inferAppType({ 'main.ts': "import Vue from 'vue';" }, 2)).toBe('vue2');
    expect(inferAppType({ 'main.tsx': "import { createSignal } from 'solid-js';" })).toBe('solid');
    expect(inferAppType({ 'main.ts': "import { mount } from 'svelte';" })).toBe('svelte');
    expect(inferAppType({ 'App.tsx': 'import React from "react";' })).toBe('react');
  });

  it('没有依赖声明时按文件类型；都看不出来返回空串', () => {
    expect(inferAppType({ 'App.vue': '<template><div/></template>' })).toBe('vue3');
    expect(inferAppType({ 'App.svelte': '<h1>hi</h1>' })).toBe('svelte');
    expect(inferAppType({ 'App.jsx': '<h1>hi</h1>' })).toBe('react');
    expect(inferAppType({ 'a.js': 'console.log(1)' })).toBe('');
  });
});

describe('getFileLanguage 语言映射', () => {
  it('常规扩展名映射', () => {
    expect(getFileLanguage('main.js')).toBe('javascript');
    expect(getFileLanguage('app.tsx')).toBe('typescript');
    expect(getFileLanguage('index.css')).toBe('css');
    expect(getFileLanguage('comp.vue')).toBe('vue');
  });

  it('sass 映射到 scss（monaco 无内置 sass 语言）', () => {
    expect(getFileLanguage('style.sass')).toBe('scss');
  });

  it('svelte 映射到 html 获得语法高亮', () => {
    expect(getFileLanguage('app.svelte')).toBe('html');
  });

  it('jsx 归入 javascript', () => {
    expect(getFileLanguage('comp.jsx')).toBe('javascript');
  });
});

describe('getFileExtraName 扩展名提取', () => {
  it('提取最后一段扩展名', () => {
    expect(getFileExtraName('a.b.c.vue')).toBe('vue');
    expect(getFileExtraName('main.ts')).toBe('ts');
  });

  it('无扩展名返回空串', () => {
    expect(getFileExtraName('Makefile')).toBe('');
    expect(getFileExtraName('')).toBe('');
  });
});

describe('内置模板的类型声明文件', () => {
  it('模板里的 d.ts 不写 `/// <reference types=…>`：浏览器里解析不到，语言服务会每次加载都去 npm 探测 @types/ 包白报 404', () => {
    const types = [
      'vue',
      'vue3',
      'vue2',
      'react',
      'svelte',
      'solid',
      'html',
      'javascript',
      'typescript',
    ];
    const declarations = types.flatMap((type) =>
      Object.entries(getTemplate(type))
        .filter(([name]) => name.endsWith('.d.ts'))
        .map(([name, code]) => `${type}/${name}: ${code}`)
    );
    expect(declarations.length).toBeGreaterThan(0);
    for (const text of declarations) {
      expect(text).not.toMatch(/reference\s+types=/);
    }
  });
});
