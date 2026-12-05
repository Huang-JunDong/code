import { describe, it, expect } from 'vitest';
import { utoa, atou, convertToNumber } from './index';

describe('utoa / atou 编解码', () => {
  it('应可往返编码解码普通字符串', () => {
    const source = 'const app = createApp(App);\napp.mount("#app");';
    expect(atou(utoa(source))).toBe(source);
  });

  it('应可往返编码解码包含中文与emoji的内容', () => {
    const source = 'const msg = "你好，世界 🎉";\nconsole.log(msg);';
    expect(atou(utoa(source))).toBe(source);
  });

  it('应保持向后兼容旧版 base64（未压缩 UTF-8 路径）', () => {
    // 旧版 unicode 兼容编码：base64 解码出 UTF-8 字节后经 decodeURIComponent(escape()) 还原
    const utf8Bytes = String.fromCharCode(...[0xe4, 0xbd, 0xa0, 0xe5, 0xa5, 0xbd]);
    const legacy = btoa(utf8Bytes);
    expect(atou(legacy)).toBe('你好');
  });

  it('空对象文件集合应可往返', () => {
    const files = { 'index.html': '<!DOCTYPE html>', 'main.ts': 'console.log(1)' };
    expect(atou(utoa(JSON.stringify(files)))).toBe(JSON.stringify(files));
  });
});

describe('convertToNumber 尺寸解析', () => {
  it('数字原样返回', () => {
    expect(convertToNumber(120, 1000)).toBe(120);
  });

  it('百分比按容器尺寸换算', () => {
    expect(convertToNumber('50%', 1000)).toBe(500);
    expect(convertToNumber('10%', 600)).toBeCloseTo(60);
  });

  it('像素字符串解析数值', () => {
    expect(convertToNumber('160px', 1000)).toBe(160);
  });

  it('纯数字字符串解析数值', () => {
    expect(convertToNumber('300', 1000)).toBe(300);
  });
});
