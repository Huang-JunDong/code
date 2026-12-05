import { describe, it, expect } from 'vitest';
import { getTemplate, getFileLanguage, getFileExtraName } from './file-system';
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
