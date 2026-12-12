import { describe, it, expect } from 'vitest';
import {
  normalizeBoolean,
  normalizeCodeSize,
  normalizeExcludeTools,
  normalizeLink,
  normalizeMobileHeightVh,
  normalizeOption,
  normalizeTheme,
  normalizeVueVersion,
  isFalseParam,
  isTrueParam,
} from './options';

describe('配置项归一化', () => {
  it('excludeTools：只保留合法按钮名，非数组一律视为空', () => {
    expect(normalizeExcludeTools(['copy', 'share'])).toEqual(['copy', 'share']);
    expect(normalizeExcludeTools(['copy', 'format', 1, null, 'AI'])).toEqual(['copy']);
    // 这几种曾让组件渲染时抛错白屏
    expect(normalizeExcludeTools(null)).toEqual([]);
    expect(normalizeExcludeTools(123)).toEqual([]);
    expect(normalizeExcludeTools('copy')).toEqual([]);
    expect(normalizeExcludeTools({ a: 1 })).toEqual([]);
  });

  it('字号：非数字回落默认值，其余收敛到 8–48', () => {
    expect(normalizeCodeSize(20)).toBe(20);
    expect(normalizeCodeSize('16')).toBe(16);
    expect(normalizeCodeSize('abc')).toBe(14);
    expect(normalizeCodeSize(undefined)).toBe(14);
    expect(normalizeCodeSize(0)).toBe(8);
    expect(normalizeCodeSize(-5)).toBe(8);
    expect(normalizeCodeSize(500)).toBe(48);
    expect(normalizeCodeSize(14.6)).toBe(15);
  });

  it('主题：大小写不敏感，非法值回落', () => {
    expect(normalizeTheme('dark')).toBe('dark');
    expect(normalizeTheme(' Dark ')).toBe('dark');
    expect(normalizeTheme('banana', 'dark')).toBe('dark');
    expect(normalizeTheme(undefined)).toBe('light');
  });

  it('Vue 版本：只认 2 / 3', () => {
    expect(normalizeVueVersion(2)).toBe(2);
    expect(normalizeVueVersion('3')).toBe(3);
    expect(normalizeVueVersion(7)).toBeUndefined();
    expect(normalizeVueVersion('abc')).toBeUndefined();
  });

  it('链接：只接受 http(s)，空串表示不显示，其它协议一律拒绝', () => {
    expect(normalizeLink('https://example.com/docs')).toBe('https://example.com/docs');
    expect(normalizeLink('http://10.0.0.1:8080/doc')).toBe('http://10.0.0.1:8080/doc');
    expect(normalizeLink('  ')).toBe('');
    expect(normalizeLink('javascript:alert(1)')).toBeNull();
    expect(normalizeLink('JAVASCRIPT:alert(1)')).toBeNull();
    expect(normalizeLink(' data:text/html,<script>1</script>')).toBeNull();
    expect(normalizeLink('/relative/path')).toBeNull();
    expect(normalizeLink(123)).toBeNull();
  });

  it('布尔与移动端高度', () => {
    expect(normalizeBoolean(true)).toBe(true);
    expect(normalizeBoolean('false')).toBe(false);
    expect(normalizeBoolean('yes')).toBeUndefined();
    expect(normalizeMobileHeightVh(90)).toBe(90);
    expect(normalizeMobileHeightVh(150)).toBe(100);
    expect(normalizeMobileHeightVh(5)).toBe(10);
    expect(normalizeMobileHeightVh('abc')).toBeUndefined();
  });

  it('地址参数里的布尔字面量（大小写不敏感）', () => {
    expect(isFalseParam('false')).toBe(true);
    expect(isFalseParam('FALSE')).toBe(true);
    expect(isFalseParam('0')).toBe(false);
    expect(isFalseParam(null)).toBe(false);
    expect(isTrueParam('True')).toBe(true);
    expect(isTrueParam('1')).toBe(false);
  });

  it('normalizeOption 按配置项分发；非法值返回 undefined', () => {
    expect(normalizeOption('theme', 'Dark')).toBe('dark');
    expect(normalizeOption('showFileBar', 'false')).toBe(false);
    expect(normalizeOption('showFileBar', 'nope')).toBeUndefined();
    expect(normalizeOption('entry', 'main.ts')).toBe('main.ts');
    expect(normalizeOption('entry', 42)).toBeUndefined();
    expect(normalizeOption('document', 'javascript:alert(1)')).toBeNull();
    expect(normalizeOption('excludeTools', null)).toEqual([]);
    // 不认识的键不应用
    expect(normalizeOption('editor', {})).toBeUndefined();
  });
});
