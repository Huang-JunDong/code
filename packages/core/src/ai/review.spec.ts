import { describe, it, expect } from 'vitest';
import { buildChangesFromBlocks, isStaleChange, pickFallbackFile } from './review';
import type { ParsedCodeBlock } from './parse';
import { buildPendingChange } from './diff';

const block = (filename: string, code: string): ParsedCodeBlock => ({ lang: 'js', filename, code });

describe('buildChangesFromBlocks 构建待审查变更', () => {
  it('新文件与已有文件分别标记，已有文件以现有内容为 diff 基准', () => {
    const { changes, rejected } = buildChangesFromBlocks(
      [block('a.js', 'export const a = 2;\n'), block('new.js', 'export const n = 1;\n')],
      { 'a.js': { code: 'export const a = 1;\n' } }
    );
    expect(rejected).toEqual([]);
    expect(changes.map((c) => [c.filename, c.isNew, c.oldCode])).toEqual([
      ['a.js', false, 'export const a = 1;\n'],
      ['new.js', true, null],
    ]);
    expect(changes[0]).toMatchObject({ added: 1, removed: 1 });
  });

  it('同一文件出现多个代码块：保留第一个，其余给出原因', () => {
    const { changes, rejected } = buildChangesFromBlocks(
      [block('utils.js', 'export const a = 1;\n'), block('utils.js', 'export const a = 2;\n')],
      {}
    );
    expect(changes).toHaveLength(1);
    expect(changes[0].newCode).toBe('export const a = 1;\n');
    expect(rejected).toEqual([
      { filename: 'utils.js', reason: '同一文件出现了多个代码块，已保留第一个' },
    ]);
  });

  it('内容与现有文件完全相同：不生成卡片', () => {
    const { changes, rejected } = buildChangesFromBlocks([block('a.js', 'const a = 1;\n')], {
      'a.js': { code: 'const a = 1;\n' },
    });
    expect(changes).toEqual([]);
    expect(rejected).toEqual([]);
  });

  it('import-map.json 不是合法 JSON：拒绝并给出原因', () => {
    const { changes, rejected } = buildChangesFromBlocks(
      [block('import-map.json', '{ imports: {} } // 注释')],
      {}
    );
    expect(changes).toEqual([]);
    expect(rejected[0].reason).toBe('import-map.json 内容不是合法 JSON');
  });

  it('文件栏不允许的文件类型（.md / .py）不能被写入', () => {
    const { changes, rejected } = buildChangesFromBlocks(
      [block('说明.md', '# 说明'), block('main.py', 'print(1)')],
      {}
    );
    expect(changes).toEqual([]);
    expect(rejected.map((r) => r.filename)).toEqual(['说明.md', 'main.py']);
  });
});

describe('isStaleChange 变更过期判断', () => {
  it('文件内容与 AI 生成时一致：未过期', () => {
    const change = buildPendingChange('a.js', 'old', 'new');
    expect(isStaleChange(change, 'old')).toBe(false);
  });

  it('文件在 AI 回答后被改动：过期', () => {
    const change = buildPendingChange('a.js', 'old', 'new');
    expect(isStaleChange(change, 'edited by user')).toBe(true);
  });

  it('AI 新建文件后该文件已存在：过期（不再是"新增"）', () => {
    const change = buildPendingChange('new.js', null, 'new');
    expect(isStaleChange(change, null)).toBe(false);
    expect(isStaleChange(change, 'someone created it')).toBe(true);
  });

  it('已被处理（接受/拒绝）的变更不再参与过期判断', () => {
    const change = buildPendingChange('a.js', 'old', 'new');
    change.state = 'accepted';
    expect(isStaleChange(change, 'edited')).toBe(false);
  });
});

describe('pickFallbackFile 撤销删除后的回退文件', () => {
  it('优先入口文件', () => {
    expect(pickFallbackFile(new Set(['a.js']), ['a.js', 'index.html', 'b.js'], 'index.html')).toBe(
      'index.html'
    );
  });

  it('入口文件自身被移除时回退到剩余的第一个文件', () => {
    expect(pickFallbackFile(new Set(['index.html']), ['index.html', 'b.js'], 'index.html')).toBe(
      'b.js'
    );
  });

  it('没有剩余文件时返回 null', () => {
    expect(pickFallbackFile(new Set(['a.js']), ['a.js'], 'a.js')).toBeNull();
  });
});
