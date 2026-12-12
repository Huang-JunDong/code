// mergeCompletionResults：多个补全 provider 的结果合并（去重、兜底表只补缺、snippet 规则）
import { describe, expect, it, vi } from 'vitest';
import { mergeCompletionResults, type MergeableProvider } from './completion-merge';

const main = (result: unknown): MergeableProvider => ({
  provideCompletionItems: () => result,
});
const supplement = (result: unknown): MergeableProvider => ({
  __supplement: true,
  provideCompletionItems: () => result,
});

const item = (label: string, extra: Record<string, unknown> = {}): Record<string, any> => ({
  label,
  kind: 3,
  ...extra,
});

describe('mergeCompletionResults', () => {
  it('同一项被多个 provider 各给一遍：只留先到的那个', () => {
    const first = item('document', { detail: 'var' });
    const second = item('document');
    const merged = mergeCompletionResults([
      { provider: main({ suggestions: [first] }), result: { suggestions: [first] } },
      { provider: main({ suggestions: [second] }), result: { suggestions: [second] } },
    ]);
    expect(merged.suggestions).toEqual([first]);
    expect(merged.owner.get(first)?.provideCompletionItems).toBeDefined();
  });

  it('兜底表只补语言服务没给的项', () => {
    const fromService = item('v-if', { documentation: 'doc' });
    const merged = mergeCompletionResults([
      { provider: main({ suggestions: [fromService] }), result: { suggestions: [fromService] } },
      {
        provider: supplement({ suggestions: [item('v-if'), item('id')] }),
        result: { suggestions: [item('v-if'), item('id')] },
      },
    ]);
    expect(merged.suggestions.map((x) => x.label)).toEqual(['v-if', 'id']);
    // 保留的是语言服务那一项（带文档），不是兜底表的同名项
    expect(merged.suggestions[0]).toBe(fromService);
  });

  it('名字相同就只留先到的（类型 / 插入文本不同也算重复）；大小写不同的名字各自保留；数组形式的返回同样参与合并', () => {
    const variable = item('document', { kind: 6 });
    const sameNameOtherKind = item('document', { kind: 21, insertText: 'document' });
    const cls = item('Document', { kind: 7 });
    const merged = mergeCompletionResults([
      { provider: main(null), result: { suggestions: [variable, sameNameOtherKind, cls] } },
      { provider: main(null), result: [sameNameOtherKind, cls] },
    ]);
    expect(merged.suggestions).toEqual([variable, cls]);
  });

  it('insertText 含占位符却没声明 InsertAsSnippet：补上规则', () => {
    const snippet = item('v-if', { insertText: 'v-if="$1"' });
    const plain = item('v-for', { insertText: 'v-for="x in xs"' });
    const declared = item('slot', { insertText: 'a $1', insertTextRules: 4 });
    mergeCompletionResults([
      { provider: main(null), result: { suggestions: [snippet, plain, declared] } },
    ]);
    expect(snippet.insertTextRules).toBe(4);
    expect(plain.insertTextRules).toBeUndefined();
    expect(declared.insertTextRules).toBe(4);
  });

  it('汇总 incomplete 与 dispose；出错的 provider 被跳过', () => {
    const disposeA = vi.fn();
    const disposeB = vi.fn();
    const merged = mergeCompletionResults([
      {
        provider: main(null),
        result: { suggestions: [item('a')], incomplete: true, dispose: disposeA },
      },
      { provider: main(null), result: { suggestions: [item('b')], dispose: disposeB } },
      { provider: main(null), result: undefined },
    ]);
    expect(merged.suggestions.map((x) => x.label)).toEqual(['a', 'b']);
    expect(merged.incomplete).toBe(true);
    merged.dispose();
    expect(disposeA).toHaveBeenCalledTimes(1);
    expect(disposeB).toHaveBeenCalledTimes(1);
  });

  it('label 为对象形式时取其 label 字段', () => {
    const merged = mergeCompletionResults([
      { provider: main(null), result: [{ label: { label: 'Foo', detail: 'x' }, kind: 7 }] },
    ]);
    expect(merged.suggestions).toHaveLength(1);
  });
});
