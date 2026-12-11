import { describe, it, expect } from 'vitest';
import { buildSystemPromptText } from './prompt';

const project = (
  files: Record<string, string>,
  entry = 'index.html',
  activeFile = 'index.html'
) => ({
  files: Object.fromEntries(Object.entries(files).map(([name, code]) => [name, { code }])),
  entry,
  activeFile,
});

describe('buildSystemPromptText 系统提示词', () => {
  it('携带现有文件内容：模型不必凭文件名猜测', () => {
    const text = buildSystemPromptText(
      project({ 'index.html': '<h1>已有标题</h1>', 'app.js': 'console.log("已有逻辑");' })
    );
    expect(text).toContain('<h1>已有标题</h1>');
    expect(text).toContain('console.log("已有逻辑");');
    expect(text).toContain('--- index.html ---');
    expect(text).toContain('--- app.js ---');
    expect(text).toContain('只做需求要求的改动');
  });

  it('当前打开的文件排在最前，入口文件与当前文件带标记', () => {
    const text = buildSystemPromptText(
      project({ 'index.html': 'A', 'app.js': 'B', 'index.js': 'C' }, 'index.html', 'index.js')
    );
    expect(text.indexOf('--- index.js ---')).toBeLessThan(text.indexOf('--- index.html ---'));
    expect(text.indexOf('--- index.html ---')).toBeLessThan(text.indexOf('--- app.js ---'));
    expect(text).toContain('- index.html（入口）');
    expect(text).toContain('- index.js（当前打开）');
  });

  it('import-map.json 单独完整给出，不在文件内容里重复', () => {
    const text = buildSystemPromptText(
      project({ 'import-map.json': '{"imports":{"vue":"x"}}', 'app.js': 'B' })
    );
    expect(text.match(/\{"imports":\{"vue":"x"\}\}/g)).toHaveLength(1);
    expect(text).not.toContain('--- import-map.json ---');
  });

  it('入口文件名取自项目配置，而不是写死 index.html', () => {
    const text = buildSystemPromptText(project({ 'main.html': 'A' }, 'main.html', 'main.html'));
    expect(text).toContain('页面入口为 main.html');
  });

  it('超长文件被截断，并要求模型对不完整文件只给修改片段（否则接受变更会丢掉后半截）', () => {
    const big = 'x'.repeat(10_000);
    const text = buildSystemPromptText(project({ 'index.html': big }));
    expect(text).toContain('共 10000 字符，因过长仅提供前 6000 字符');
    expect(text).toContain('不要输出它的完整内容，只给出需要修改的片段');
    expect(text).not.toContain('x'.repeat(6001));
  });

  it('总预算用尽：靠后的文件被截断或整体省略，并提示模型不要凭空重写', () => {
    const files: Record<string, string> = {
      'index.html': 'a'.repeat(6000),
      'b.js': 'b'.repeat(6000),
      'c.js': 'c'.repeat(6000),
      'd.js': 'd'.repeat(3000),
    };
    const text = buildSystemPromptText(project(files));
    expect(text).toContain('--- index.html ---');
    expect(text).toContain('--- b.js ---');
    // 剩余 4000 字符预算：c.js 放得下开头 2000 字符以上 → 截断放入
    expect(text).toContain('--- c.js（共 6000 字符，因过长仅提供前 4000 字符');
    expect(text).toContain('c'.repeat(4000));
    expect(text).not.toContain('c'.repeat(4001));
    // 预算用尽：d.js 整体省略
    expect(text).not.toContain('--- d.js');
    expect(text).toContain('另有 1 个文件因篇幅未列出');
    // 文件清单里仍然列出了全部文件名
    expect(text).toContain('- d.js');
  });

  it('空项目也能生成提示词', () => {
    const text = buildSystemPromptText(project({}));
    expect(text).toContain('（空项目）');
    expect(text).not.toContain('现有文件的内容如下');
  });
});
