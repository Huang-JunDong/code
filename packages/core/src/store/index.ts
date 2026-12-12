import { reactive, watch } from 'vue';
import type { File } from '@/compiler';
import type { Control } from '@/type';
import { utoa } from '@/utils';
import { LocalThemeKey } from '@/constant';
import {
  DEFAULT_LINK,
  isFalseParam,
  isTrueParam,
  normalizeCodeSize,
  normalizeExcludeTools,
  normalizeLink,
  normalizeTheme,
  normalizeVueVersion,
  type Theme,
} from './options';

export type { Theme };
export type MobileView = 'code' | 'preview';

// 移动端断点
const MOBILE_BREAKPOINT = 768;

// 检测是否为移动端
const checkIsMobile = () => window.innerWidth < MOBILE_BREAKPOINT;

// 移动真机 + 宽视口 = 宿主页面缺少 viewport meta 的典型特征：
// 手机浏览器会回退到 ~980px 布局视口按桌面排版，组件随之走桌面布局
// （工具栏在顶部、无移动端底部菜单/标签页）。此时给出一次性修复提示。
function warnMissingViewportMeta() {
  if (typeof navigator === 'undefined') return;
  const isMobileUa = /iPhone|iPad|iPod|Android|Mobile|HarmonyOS/i.test(navigator.userAgent);
  if (isMobileUa && window.innerWidth >= MOBILE_BREAKPOINT) {
    console.warn(
      '[online-editor] 检测到移动设备，但页面视口宽度 >= 768px。' +
        '这通常是宿主页面缺少 viewport 声明导致手机按桌面排版（移动端布局不会生效）。' +
        '请在宿主页面 <head> 中添加：<meta name="viewport" content="width=device-width, initial-scale=1.0">'
    );
  }
}
warnMissingViewportMeta();

export interface Store {
  entry: string;
  activeFile: string;
  files: Record<string, File>;
  showToolbar: boolean;
  showFileBar: boolean;
  showCode: boolean;
  showPreview: boolean;
  showEruda: boolean;
  openConsole: boolean;
  reverse: boolean;
  /** 预览沙箱隔离（opaque origin），默认开启 */
  sandbox: boolean;
  excludeTools: Control[];
  editor: any | null; // Monaco Editor 实例
  rerenderID: number; // 用于 preview 刷新的标识，当点击刷新按钮该值 +1 触发刷新
  codeSize: number;
  vueVersion: 2 | 3;
  theme: Theme;
  reloadLanguageTools: (withMarkers?: boolean) => void;
  document: string;
  github: string;
  // 移动端相关
  isMobile: boolean;
  mobileView: MobileView;
  showMobileFileBar: boolean;
  /** 移动端组件高度占可视视口的百分比（10-100，默认 100 即自动铺满真实可视高度） */
  mobileHeightVh: number;
}

const params = new URLSearchParams(location.search);

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function safeParseJson<T>(value: string | null, fallback: T): T {
  if (!value) return fallback;
  for (let i = 0; i < 3; i++) {
    const decoded = safeDecodeURIComponent(value);
    try {
      return JSON.parse(decoded) as T;
    } catch (error) {
      void error;
    }
    try {
      return JSON.parse(value) as T;
    } catch (error) {
      void error;
    }
    if (decoded === value) {
      break;
    }
    value = decoded;
  }
  return fallback;
}

/** 上次选择的主题；存储被禁用的环境（第三方 / 沙箱 iframe）下读取会抛错 */
function readStoredTheme(): Theme {
  try {
    return normalizeTheme(
      typeof localStorage === 'undefined' ? null : localStorage.getItem(LocalThemeKey)
    );
  } catch {
    return 'light';
  }
}

/** 地址里的文档 / GitHub 地址：URLSearchParams 已解码一次，不再重复解码（会破坏含 % 的地址） */
function readLinkParam(key: string): string {
  return normalizeLink(params.get(key) || null) ?? DEFAULT_LINK;
}

export const store = reactive<Store>({
  // 文件系统相关
  entry: safeDecodeURIComponent(params.get('entry') || 'index.html'),
  files: {},
  activeFile: safeDecodeURIComponent(params.get('activeFile') || ''),
  showToolbar: !isFalseParam(params.get('showToolbar')),
  showFileBar: !isFalseParam(params.get('showFileBar')),
  showCode: !isFalseParam(params.get('showCode')),
  showPreview: !isFalseParam(params.get('showPreview')),
  showEruda: isTrueParam(params.get('showEruda')),
  openConsole: isTrueParam(params.get('openConsole')),
  reverse: isTrueParam(params.get('reverse')),
  // 预览沙箱隔离（opaque origin），默认开启；关闭后用户代码与宿主同源（遗留行为）
  sandbox: !isFalseParam(params.get('sandbox')),
  excludeTools: normalizeExcludeTools(safeParseJson<unknown>(params.get('excludeTools'), [])),
  editor: null,
  rerenderID: 0,
  codeSize: normalizeCodeSize(params.get('codeSize')),
  vueVersion: normalizeVueVersion(params.get('vueVersion')) ?? 3,
  theme: normalizeTheme(params.get('theme'), readStoredTheme()),
  reloadLanguageTools: () => {},
  document: readLinkParam('document'),
  github: readLinkParam('github'),
  // 移动端相关
  isMobile: checkIsMobile(),
  mobileView: 'code',
  showMobileFileBar: false,
  mobileHeightVh: Math.min(100, Math.max(10, Number(params.get('mobileHeightVh')) || 100)),
});

// 监听窗口大小变化，更新移动端状态
const handleResize = () => {
  store.isMobile = checkIsMobile();
  // 切换到桌面端，关闭移动端文件栏
  if (!store.isMobile) {
    store.showMobileFileBar = false;
  }
};

if (typeof window !== 'undefined') {
  window.addEventListener('resize', handleResize);
}

watch(
  () => store.files,
  (val) => {
    if (!val) {
      return;
    }
    const fileMap: Record<string, string> = {};
    for (const key in store.files) {
      fileMap[key] = store.files[key].code;
    }
    // 使用 replaceState 同步 hash，避免每次编辑都新增一条浏览器历史记录；
    // 保留 history.state——宿主的路由库（vue-router 等）把导航状态存在那里
    const url = `${location.pathname}${location.search}#${utoa(JSON.stringify(fileMap))}`;
    history.replaceState(history.state, '', url);
  },
  { deep: true }
);

const THEME_CLASSES: Record<Theme, string> = {
  light: 'codeplayer-theme-light',
  dark: 'codeplayer-theme-dark',
};

/**
 * 把主题 class 放到 body 上（主题变量的选择器挂在 body 上）。
 * 只增删组件自己的两个 class——宿主放在 body 上的 class（布局、主题、滚动锁定等）原样保留。
 * 此前是整体覆盖 body.className，会把宿主的 class 全部冲掉。
 */
function applyBodyTheme(theme: Theme) {
  if (typeof document === 'undefined') return;
  const body = document.body;
  if (!body) {
    // 模块早于 <body> 执行：等 DOM 就绪后再应用
    document.addEventListener('DOMContentLoaded', () => applyBodyTheme(theme), { once: true });
    return;
  }
  for (const name of Object.values(THEME_CLASSES)) {
    body.classList.toggle(name, name === THEME_CLASSES[theme]);
  }
}

/** 组件卸载时移除放在 body 上的主题 class */
export function removeBodyTheme() {
  if (typeof document === 'undefined') return;
  for (const name of Object.values(THEME_CLASSES)) {
    document.body?.classList.remove(name);
  }
}

watch(
  () => store.theme,
  (val) => {
    applyBodyTheme(val);
  },
  { immediate: true }
);

function syncStoreToUrl(keys: string[]) {
  for (const key of keys) {
    watch(
      () => store[key as keyof typeof store],
      (val) => {
        if (val !== undefined) {
          const url = new URL(location.href);
          if (typeof val === 'object') {
            url.searchParams.set(key, JSON.stringify(val));
          } else {
            url.searchParams.set(key, String(val));
          }
          // replaceState：配置项同步到 URL 不应产生历史记录；保留 history.state（宿主路由的导航状态）
          history.replaceState(history.state, '', url);
        }
      },
      { deep: true }
    );
  }
}

syncStoreToUrl([
  'entry',
  'activeFile',
  'showToolbar',
  'showFileBar',
  'showCode',
  'showPreview',
  'showEruda',
  'openConsole',
  'reverse',
  'sandbox',
  'excludeTools',
  'codeSize',
  'theme',
  'mobileHeightVh',
]);
