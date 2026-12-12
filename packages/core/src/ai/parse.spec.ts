import { describe, it, expect } from 'vitest';
import { parseAiReply, isValidTargetFilename, parseMessageSegments } from './parse';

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

  it('代码内容里含有 ```：外层用更长的围栏时不会被从中间截断', () => {
    const code = 'const md = "```";\nexport default md;';
    const reply = `修改：\n\n\`\`\`\`js:main.js\n${code}\n\`\`\`\`\n完成。`;
    const { blocks, text } = parseAiReply(reply);
    expect(blocks).toHaveLength(1);
    // 此前只认恰好三个反引号，解析出的代码只有 const md = "，半截卡片还能被接受写入
    expect(blocks[0].code).toBe(code);
    expect(text).not.toContain('export default');

    const segments = parseMessageSegments(reply, false).filter((s) => s.type === 'code');
    expect(segments).toHaveLength(1);
    expect(segments[0].type === 'code' && segments[0].code).toBe(code);
  });
});

describe('isValidTargetFilename', () => {
  it('合法：平铺文件名 + 受支持扩展名', () => {
    expect(isValidTargetFilename('index.html')).toBe(true);
    expect(isValidTargetFilename('App.vue')).toBe(true);
    expect(isValidTargetFilename('组件.测试.ts')).toBe(true);
  });

  it('非法：目录分隔 / 穿越 / 空白 / 无扩展名 / 在 URL 里有含义的字符', () => {
    expect(isValidTargetFilename('src/main.js')).toBe(false);
    expect(isValidTargetFilename('../evil.js')).toBe(false);
    expect(isValidTargetFilename('my file.js')).toBe(false);
    expect(isValidTargetFilename('noext')).toBe(false);
    expect(isValidTargetFilename('')).toBe(false);
    expect(isValidTargetFilename('a?b.ts')).toBe(false);
    expect(isValidTargetFilename('a*b.ts')).toBe(false);
    expect(isValidTargetFilename('a:b.ts')).toBe(false);
  });

  it('文件名规则与文件栏一致：文件栏不允许创建的文件类型，AI 也不能写入', () => {
    expect(isValidTargetFilename('说明.md')).toBe(false);
    expect(isValidTargetFilename('main.py')).toBe(false);
    expect(isValidTargetFilename('README')).toBe(false);
    expect(isValidTargetFilename('.hidden.ts')).toBe(false);
    expect(isValidTargetFilename('a..b.ts')).toBe(false);
  });

  it('文件栏允许的名字 AI 也能写入（扩展名不区分大小写）', () => {
    expect(isValidTargetFilename('index(1).ts')).toBe(true);
    expect(isValidTargetFilename('a+b.ts')).toBe(true);
    expect(isValidTargetFilename('index.module.CSS')).toBe(true);
  });
});

describe('parseMessageSegments 流式标记', () => {
  it('消息已结束（被停止 / 出错）时，未闭合的围栏是普通代码块，不再显示成"生成中"', () => {
    const segs = parseMessageSegments('```js:half.js\nexport const half = 1;', false);
    expect(segs[0]).toMatchObject({ type: 'code', filename: 'half.js' });
    expect((segs[0] as { streaming?: boolean }).streaming).toBeUndefined();
  });

  it('无文件名的示例块照常识别（带中文文件名也能识别）', () => {
    const segs = parseMessageSegments(
      '说明\n```js\nconsole.log(1);\n```\n```ts:组件.工具.ts\nexport const a = 1;\n```'
    );
    expect(segs[1]).toMatchObject({ type: 'code', filename: '' });
    // segs[2] 是两个代码块之间的空行文本
    expect(segs[3]).toMatchObject({ type: 'code', filename: '组件.工具.ts' });
  });
});
