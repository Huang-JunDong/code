// 补全结果合并（纯函数，不依赖 monaco，便于单测）。
// Monaco 会把同一语言上各个 provider 的结果直接拼接、不去重：语言服务里同一份补全会被
// 多个插件各给一遍，列表里每项出现两三次。env.ts 把同一语言的 provider 收到一个入口下，
// 结果交给这里合并。

/** Monaco 的 CompletionItemInsertTextRule.InsertAsSnippet（不 import monaco，保持纯函数） */
const INSERT_AS_SNIPPET = 4;
// TextMate / LSP 风格的 snippet 占位符：$1、$2、${1:default}、${1|a,b|} 等
const SNIPPET_TEXT_RE = /\$(\d+|\{\d+[:|.,}])/;

export interface MergeableProvider {
  /** 补充型 provider（离线兜底的静态表）：只补别的 provider 没给的项 */
  __supplement?: boolean;
  provideCompletionItems: (...args: any[]) => unknown;
  resolveCompletionItem?: (...args: any[]) => unknown;
}

export interface ProviderResult {
  provider: MergeableProvider;
  /** provider 的返回值（CompletionList 或数组）；出错时为 undefined */
  result: unknown;
}

export const labelOf = (item: { label?: unknown }): string =>
  typeof item.label === 'string'
    ? item.label
    : String((item.label as { label?: string } | undefined)?.label ?? '');

/**
 * 合并各 provider 的补全结果。
 * - 按显示名去重，先到的保留（语言服务的项带文档与详情）。只看名字：同一项从不同插件出来时
 *   类型 / 插入文本可能不同，带上它们就还是重复
 * - 兜底表排在语言服务之后，只补别的 provider 没给的名字
 * - insertText 含占位符却没声明 InsertAsSnippet 的补项，补上该规则
 * - 汇总 incomplete；dispose 时调起各 provider 的 dispose
 * owner：每个补全项来自哪个 provider（resolveCompletionItem 要交回给它）
 */
export function mergeCompletionResults(results: ProviderResult[]): {
  suggestions: any[];
  incomplete: boolean;
  dispose(): void;
  owner: WeakMap<object, MergeableProvider>;
} {
  const seenLabels = new Set<string>();
  const suggestions: any[] = [];
  const disposers: Array<() => void> = [];
  const owner = new WeakMap<object, MergeableProvider>();
  let incomplete = false;
  // 主 provider 在前、兜底表在后：兜底表只用来补缺
  const ordered = [
    ...results.filter((x) => !x.provider.__supplement),
    ...results.filter((x) => x.provider.__supplement),
  ];
  for (const { provider, result } of ordered) {
    if (!result) continue;
    const items = Array.isArray(result)
      ? result
      : (result as { suggestions?: unknown }).suggestions;
    if (!Array.isArray(items)) continue;
    for (const item of items) {
      if (!item || typeof item !== 'object') continue;
      const label = labelOf(item);
      if (seenLabels.has(label)) continue;
      seenLabels.add(label);
      if (
        typeof item.insertText === 'string' &&
        SNIPPET_TEXT_RE.test(item.insertText) &&
        !((item.insertTextRules ?? 0) & INSERT_AS_SNIPPET)
      ) {
        item.insertTextRules = (item.insertTextRules ?? 0) | INSERT_AS_SNIPPET;
      }
      owner.set(item, provider);
      suggestions.push(item);
    }
    if (!Array.isArray(result)) {
      const list = result as { incomplete?: boolean; dispose?(): void };
      if (list.incomplete) incomplete = true;
      if (typeof list.dispose === 'function') disposers.push(list.dispose);
    }
  }
  return {
    suggestions,
    incomplete,
    dispose: () => disposers.forEach((d) => d()),
    owner,
  };
}
