import { describe, it, expect } from 'vitest';
import { parseAiReply, isValidTargetFilename } from './parse';

describe('parseAiReply 代码块解析', () => {
  it('解析「```lang:文件名」形式的代码块', () => {
    const reply =
      '修改主标题颜色。\n\n```html:index.html\n<!DOCTYPE html>\n<html></html>\n```\n完成。';
    const { text, blocks } = parseAiReply(reply);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({ lang: 'html', filename: 'index.html' });
    expect(blocks[0].code).toContain('<!DOCTYPE html>');
    expect(text).toContain('修改主标题颜色');
    expect(text).not.toContain('DOCTYPE');
  });

  it('解析「```文件名」形式（无语言标注）', () => {
    const reply = '```\nmain.js\nconsole.log(1);\n```';
    const { blocks } = parseAiReply(reply);
    // 无语言标注且首行不是代码的「文件名」形式不参与写入（当前约定必须 lang:filename）
    expect(blocks).toHaveLength(0);
  });

  it('多文件代码块按序提取', () => {
    const reply = [
      '两个文件：',
      '```js:main.js\nimport "./a.js";\n```',
      '```js:a.js\nexport const x = 1;\n```',
    ].join('\n');
    const { blocks } = parseAiReply(reply);
    expect(blocks.map((b) => b.filename)).toEqual(['main.js', 'a.js']);
  });

  it('无文件名的纯代码块不参与写入但保留在文本中', () => {
    const reply = '示例：\n```js\nconsole.log(1);\n```\n以上为示例。';
    const { text, blocks } = parseAiReply(reply);
    expect(blocks).toHaveLength(0);
    expect(text).toContain('console.log(1);');
  });

  it('非法文件名（路径穿越/目录分隔）被过滤', () => {
    const reply = '```js:../evil.js\nbad\n```\n```js:dir/x.js\ndir\n```';
    const { blocks } = parseAiReply(reply);
    expect(blocks).toHaveLength(0);
  });
});

describe('isValidTargetFilename', () => {
  it('合法：平铺文件名 + 受支持扩展名', () => {
    expect(isValidTargetFilename('index.html')).toBe(true);
    expect(isValidTargetFilename('App.vue')).toBe(true);
    expect(isValidTargetFilename('组件.测试.ts')).toBe(true);
  });

  it('非法：目录分隔 / 穿越 / 空白 / 无扩展名', () => {
    expect(isValidTargetFilename('src/main.js')).toBe(false);
    expect(isValidTargetFilename('../evil.js')).toBe(false);
    expect(isValidTargetFilename('my file.js')).toBe(false);
    expect(isValidTargetFilename('noext')).toBe(false);
    expect(isValidTargetFilename('')).toBe(false);
  });
});
