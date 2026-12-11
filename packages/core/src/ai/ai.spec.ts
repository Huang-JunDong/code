import { describe, it, expect } from 'vitest';
import { diffLines, buildPendingChange } from './diff';
import { estimateTokens, formatTokens } from './usage';
import { parseMessageSegments } from './parse';

describe('diffLines 行级对比', () => {
  it('新增行标记为 add', () => {
    const lines = diffLines('a\nb', 'a\nb\nc');
    const adds = lines.filter((l) => l.type === 'add');
    expect(adds).toHaveLength(1);
    expect(adds[0].text).toBe('c');
  });

  it('删除行标记为 del', () => {
    const lines = diffLines('a\nb\nc', 'a\nc');
    const dels = lines.filter((l) => l.type === 'del');
    expect(dels).toHaveLength(1);
    expect(dels[0].text).toBe('b');
  });

  it('修改 = 删 + 增', () => {
    const lines = diffLines('old line', 'new line');
    expect(lines.filter((l) => l.type === 'del')).toHaveLength(1);
    expect(lines.filter((l) => l.type === 'add')).toHaveLength(1);
  });

  it('相同内容全部 same', () => {
    const lines = diffLines('x\ny', 'x\ny');
    expect(lines.every((l) => l.type === 'same')).toBe(true);
  });

  it('空文本 → 有内容 = 全新增', () => {
    const lines = diffLines('', 'hello');
    expect(lines).toEqual([{ type: 'add', text: 'hello' }]);
  });

  it('大文件的零散修改：逐行对齐，未变更的行保持 same', () => {
    const oldLines = Array.from({ length: 3000 }, (_, i) => `const a${i} = ${i};`);
    const newLines = oldLines.map((line, i) =>
      i % 150 === 0 ? `const a${i} = ${i} + 1; // 改动` : line
    );
    const lines = diffLines(oldLines.join('\n'), newLines.join('\n'));
    expect(lines.filter((l) => l.type === 'same')).toHaveLength(2980);
    expect(lines.filter((l) => l.type === 'del')).toHaveLength(20);
    expect(lines.filter((l) => l.type === 'add')).toHaveLength(20);
    // 修改夹在未变更的行之间（而不是堆在两头）
    expect(lines[0].type).toBe('del');
    expect(lines[1].type).toBe('add');
    expect(lines[2].type).toBe('same');
  });

  it('改动量超出阈值：退化为整文件替换，耗时与内存受控（见 MAX_EDIT_DISTANCE）', () => {
    const n = 20000;
    const oldLines = Array.from({ length: n }, (_, i) => `const a${i} = ${i};`);
    const newLines = Array.from({ length: n }, (_, i) => `const b${i} = ${i};`);
    const started = performance.now();
    const lines = diffLines(oldLines.join('\n'), newLines.join('\n'));
    // 不设上限时该用例的轨迹快照需要数十 GB 外存，根本跑不完
    expect(performance.now() - started).toBeLessThan(2000);
    expect(lines).toHaveLength(2 * n);
    // 内容仍能完整还原：先全部删除、再全部新增
    expect(lines.slice(0, n).every((l, i) => l.type === 'del' && l.text === oldLines[i])).toBe(
      true
    );
    expect(lines.slice(n).every((l, i) => l.type === 'add' && l.text === newLines[i])).toBe(true);
  });
});

describe('buildPendingChange 变更构建', () => {
  it('新建文件 oldCode=null + isNew', () => {
    const c = buildPendingChange('new.js', null, 'const x = 1;');
    expect(c.isNew).toBe(true);
    expect(c.oldCode).toBeNull();
    expect(c.state).toBe('pending');
    expect(c.added).toBe(1);
    expect(c.removed).toBe(0);
  });

  it('修改文件 oldCode 为旧内容', () => {
    const c = buildPendingChange('app.js', 'const a = 1;', 'const a = 2;');
    expect(c.isNew).toBe(false);
    expect(c.oldCode).toBe('const a = 1;');
    expect(c.added).toBe(1);
    expect(c.removed).toBe(1);
  });

  it('接受状态流转', () => {
    const c = buildPendingChange('x.js', null, 'y');
    expect(c.state).toBe('pending');
    c.state = 'accepted';
    expect(c.state).toBe('accepted');
  });
});

describe('estimateTokens 用量估算', () => {
  it('英文按 ~4 字符/token', () => {
    const t = estimateTokens('abcdefgh'); // 8 个 ASCII
    expect(t).toBe(2);
  });

  it('中文按 ~1.5 字符/token', () => {
    const t = estimateTokens('你好世界'); // 4 CJK
    expect(t).toBe(6);
  });

  it('混合文本', () => {
    // '你好 world'：2 CJK + 7 其他字符（含空格）
    const t = estimateTokens('你好 world');
    expect(t).toBe(Math.ceil(2 * 1.5 + 7 / 4));
  });

  it('空文本为 0', () => {
    expect(estimateTokens('')).toBe(0);
  });
});

describe('formatTokens 格式化', () => {
  it('小于 1000 原样显示', () => {
    expect(formatTokens(999)).toBe('999');
  });
  it('千位以上显示 k', () => {
    expect(formatTokens(1234)).toBe('1.2k');
    expect(formatTokens(1000)).toBe('1k');
  });
});

describe('parseMessageSegments 分段渲染', () => {
  it('文本与代码块分段', () => {
    const segs = parseMessageSegments('说明文字\n```js:main.js\nconsole.log(1);\n```\n结束');
    expect(segs).toHaveLength(3);
    expect(segs[0]).toMatchObject({ type: 'text' });
    expect(segs[1]).toMatchObject({ type: 'code', filename: 'main.js' });
    expect(segs[2]).toMatchObject({ type: 'text' });
  });

  it('流式未闭合围栏识别为流式代码块', () => {
    const segs = parseMessageSegments('```ts:app.ts\nconst x = 1;');
    expect(segs).toHaveLength(1);
    expect(segs[0].type).toBe('code');
    expect((segs[0] as any).streaming).toBe(true);
    expect((segs[0] as any).filename).toBe('app.ts');
  });

  it('无文件名代码围栏在流式中按纯文本尾段处理', () => {
    const segs = parseMessageSegments('```\nfoo');
    expect(segs.length).toBeGreaterThan(0);
  });
});
