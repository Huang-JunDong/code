// Monaco 内置 UI 的运行时中文化翻译层。
// monaco-editor 官方不支持运行时 i18n（语言资源不随 npm 包分发，且本项目
// 使用 vite 8/rolldown 无法使用 webpack 生态的 locale 插件），因此通过
// MutationObserver 监听 Monaco 动态创建的 UI 节点（右键菜单/查找面板/hover），
// 按精确匹配映射表替换可见文本与 title/placeholder 属性。
// 快捷键提示（如 "Shift+Alt+F"）为独立节点，保留原文。
import { MONACO_ZH_LABELS, MONACO_ZH_PLACEHOLDERS, MONACO_ZH_TITLES } from './zh-cn';

let started = false;

/** 精确匹配翻译单个可见文本节点（仅当整段文本在映射表中） */
function translateText(el: Element): void {
  const raw = el.textContent ?? '';
  if (!raw) return;
  const zh = MONACO_ZH_LABELS[raw];
  if (zh && zh !== raw) el.textContent = zh;
}

/** 翻译单个属性值：精确匹配；或前缀匹配保留快捷键后缀（如 " (Shift+Enter)"） */
function translateValue(raw: string, table: Record<string, string>): string {
  const exact = table[raw];
  if (exact) return exact;
  // 前缀匹配："Previous Match (Shift+Enter)" → "上一个匹配项 (Shift+Enter)"
  for (const key of Object.keys(table)) {
    if (key.length > 1 && raw.startsWith(key)) {
      const rest = raw.slice(key.length);
      if (rest === '' || /^\s*\(/.test(rest)) return table[key] + rest;
    }
  }
  return raw;
}

/** 翻译元素的 title/aria-label 属性 */
function translateAttrs(el: Element): void {
  for (const attr of ['title', 'aria-label'] as const) {
    const raw = el.getAttribute(attr);
    if (!raw) continue;
    const zh = translateValue(raw, MONACO_ZH_TITLES);
    if (zh !== raw) el.setAttribute(attr, zh);
  }
  const ph = (el as HTMLInputElement).placeholder;
  if (ph) {
    const zh = translateValue(ph, MONACO_ZH_PLACEHOLDERS);
    if (zh !== ph) (el as HTMLInputElement).placeholder = zh;
  }
}

/** 扫描并翻译 Monaco 动态 UI（作用域限定在 monaco 相关容器内） */
function translateIn(root: Element): void {
  // 右键菜单项 / hover 附加操作（.action-label 为菜单项文本节点）
  for (const el of root.querySelectorAll(
    '.monaco-menu .action-label, .monaco-menu .menu-item-title'
  )) {
    translateText(el);
  }
  // 查找面板：消息与按钮 title/placeholder
  const find = root.querySelector('.find-widget') ?? (root.matches?.('.find-widget') ? root : null);
  if (find) {
    for (const el of find.querySelectorAll('.label')) translateText(el);
    for (const el of find.querySelectorAll('input, textarea, button, [title], [aria-label]'))
      translateAttrs(el);
    // "No results found." 等消息行
    for (const el of find.querySelectorAll('.matches-count')) translateText(el);
    const msg = find.querySelector('.monaco-find-widget-messages, .no-results');
    if (msg) translateText(msg);
  }
  // hover 提示中的固定文案（如 "View Problem"）
  const hover =
    root.querySelector('.monaco-hover') ?? (root.matches?.('.monaco-hover') ? root : null);
  if (hover) {
    for (const el of hover.querySelectorAll('.action-label, a, span')) translateText(el);
    for (const el of hover.querySelectorAll('[aria-label]')) translateAttrs(el);
  }
  // 通知中心（如 "No quick fixes available"）
  for (const el of root.querySelectorAll(
    '.monaco-notification-toast .message, .notifications-toasts .message'
  )) {
    translateText(el);
  }
}

/** 节点是否在 Monaco UI 容器内（跳过普通代码区，减少无效扫描） */
function isMonacoUiNode(node: Node): boolean {
  const el = node as Element;
  if (!el.classList) return false;
  return !!(
    el.querySelector?.(
      '.monaco-menu, .find-widget, .monaco-hover, .monaco-notification-toast, .notifications-toasts'
    ) ||
    el.matches?.(
      '.monaco-menu, .find-widget, .monaco-hover, .monaco-notification-toast, .notifications-toasts'
    )
  );
}

export function startMonacoLocalization(): void {
  if (started || typeof document === 'undefined') return;
  started = true;

  const observer = new MutationObserver((mutations) => {
    // 收集本轮涉及的相关根节点（去重），避免全 document 重复扫描
    const roots = new Set<Element>();
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (node.nodeType !== 1) continue;
        const el = node as Element;
        if (isMonacoUiNode(el)) roots.add(el);
      }
      const t = m.target as Element;
      if (
        t.nodeType === 1 &&
        (t.matches?.('.find-widget, .monaco-hover') || t.closest?.('.find-widget, .monaco-hover'))
      ) {
        roots.add((t.closest?.('.find-widget, .monaco-hover') as Element) ?? t);
      }
    }
    if (!roots.size) return;
    for (const root of roots) translateIn(root);
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: false,
    attributes: true,
    attributeFilter: ['title', 'aria-label', 'placeholder'],
  });
}
