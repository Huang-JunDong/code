// 配置项归一化（纯函数）：地址参数与宿主配置在写入 store 之前都经过这里。
// 非法值一律回落到安全默认——此前 `?excludeTools=null` 会让组件在渲染时抛错白屏，
// `theme=banana` 会让主题样式整体失效且被同步回地址栏后每次刷新都复现。
import type { Control, OnlineEditorOptions } from '@/type';

export type Theme = 'light' | 'dark';

const CONTROLS: readonly string[] = ['refresh', 'copy', 'share', 'docs', 'github', 'console', 'ai'];

export const DEFAULT_CODE_SIZE = 14;
// 设置菜单提供 12–18；留出余量给宿主自定义字号，同时挡住 0 / 负数 / 天文数字
const MIN_CODE_SIZE = 8;
const MAX_CODE_SIZE = 48;

/** 文档 / GitHub 按钮的默认地址 */
export const DEFAULT_LINK = 'https://github.com';

const toNumber = (value: unknown): number =>
  typeof value === 'number'
    ? value
    : typeof value === 'string' && value.trim() !== ''
      ? Number(value)
      : NaN;

/** 工具按钮排除列表：只接受数组里的合法按钮名 */
export function normalizeExcludeTools(value: unknown): Control[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is Control => typeof v === 'string' && CONTROLS.includes(v));
}

/** 字号：非数字回落默认值，其余收敛到 [8, 48] */
export function normalizeCodeSize(value: unknown): number {
  const n = toNumber(value);
  if (!Number.isFinite(n)) return DEFAULT_CODE_SIZE;
  return Math.min(MAX_CODE_SIZE, Math.max(MIN_CODE_SIZE, Math.round(n)));
}

/** 主题：大小写不敏感，非法值回落到 fallback */
export function normalizeTheme(value: unknown, fallback: Theme = 'light'): Theme {
  const v = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return v === 'dark' || v === 'light' ? v : fallback;
}

/** Vue 编译器版本：只认 2 / 3，其它返回 undefined（表示未指定，交由 appType 推断） */
export function normalizeVueVersion(value: unknown): 2 | 3 | undefined {
  const n = toNumber(value);
  return n === 2 ? 2 : n === 3 ? 3 : undefined;
}

/**
 * 文档 / GitHub 地址：只接受 http(s) 地址（该地址会被 window.open 打开，
 * 不能放行 javascript: 之类的协议）；空字符串表示不显示按钮；其它返回 null
 */
export function normalizeLink(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const v = value.trim();
  if (v === '') return '';
  return /^https?:\/\/\S+$/i.test(v) ? v : null;
}

/** 布尔：只认 true / false（及它们的字符串形式），其它返回 undefined */
export function normalizeBoolean(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return undefined;
}

/** 移动端高度百分比：收敛到 [10, 100] */
export function normalizeMobileHeightVh(value: unknown): number | undefined {
  const n = toNumber(value);
  if (!Number.isFinite(n)) return undefined;
  return Math.min(100, Math.max(10, n));
}

/** 地址参数里的布尔：只有字面量 false 才表示关闭（大小写不敏感） */
export const isFalseParam = (value: string | null): boolean =>
  (value ?? '').trim().toLowerCase() === 'false';

/** 地址参数里的布尔：只有字面量 true 才表示开启 */
export const isTrueParam = (value: string | null): boolean =>
  (value ?? '').trim().toLowerCase() === 'true';

const BOOLEAN_KEYS: (keyof OnlineEditorOptions)[] = [
  'showFileBar',
  'showCode',
  'showPreview',
  'showToolbar',
  'openConsole',
  'showEruda',
  'sandbox',
];
const STRING_KEYS: (keyof OnlineEditorOptions)[] = ['entry', 'activeFile'];

/**
 * 归一化宿主传入的单个配置项；返回 undefined 表示"值非法，忽略不要应用"。
 * 与 store 无关的 initFiles / appType 不在这里处理
 */
export function normalizeOption(key: string, value: unknown): unknown {
  if (BOOLEAN_KEYS.includes(key as keyof OnlineEditorOptions)) return normalizeBoolean(value);
  switch (key) {
    case 'excludeTools':
      return normalizeExcludeTools(value);
    case 'codeSize':
      return normalizeCodeSize(value);
    case 'theme':
      return normalizeTheme(value);
    case 'vueVersion':
      return normalizeVueVersion(value);
    case 'document':
    case 'github':
      return normalizeLink(value);
    case 'mobileHeightVh':
      return normalizeMobileHeightVh(value);
    default:
      return typeof value === 'string' && STRING_KEYS.includes(key as keyof OnlineEditorOptions)
        ? value
        : undefined;
  }
}
