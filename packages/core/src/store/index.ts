import { reactive, watch } from 'vue';
import type { File } from '@/compiler';
import type { Control } from '@/type';
import { utoa } from '@/utils';
import { LocalThemeKey } from '@/constant';

export type Theme = 'light' | 'dark';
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

export const store = reactive<Store>({
  // 文件系统相关
  entry: safeDecodeURIComponent(params.get('entry') || 'index.html'),
  files: {},
  activeFile: safeDecodeURIComponent(params.get('activeFile') || ''),
  showToolbar: params.get('showToolbar') !== 'false',
  showFileBar: params.get('showFileBar') !== 'false',
  showCode: params.get('showCode') !== 'false',
  showPreview: params.get('showPreview') !== 'false',
  showEruda: params.get('showEruda') === 'true',
  openConsole: params.get('openConsole') === 'true',
  reverse: params.get('reverse') === 'true',
  // 预览沙箱隔离（opaque origin），默认开启；关闭后用户代码与宿主同源（遗留行为）
  sandbox: params.get('sandbox') !== 'false',
  excludeTools: safeParseJson<Control[]>(params.get('excludeTools'), []),
  editor: null,
  rerenderID: 0,
  codeSize: Number(params.get('codeSize') || 14),
  vueVersion: Number(params.get('vueVersion') || 3) as 2 | 3,
  theme:
    (params.get('theme') as Theme) || (localStorage.getItem(LocalThemeKey) as Theme) || 'light',
  reloadLanguageTools: () => {},
  document: safeDecodeURIComponent(params.get('document') || 'https://github.com'),
  github: safeDecodeURIComponent(params.get('github') || 'https://github.com'),
  // 移动端相关
  isMobile: checkIsMobile(),
  mobileView: 'code',
  showMobileFileBar: false,
  mobileHeightVh: Math.min(100, Math.max(10, Number(params.get('mobileHeightVh')) || 100)),
});

// 监听窗口大小变化，更新移动端状态
const handleResize = () => {
  store.isMobile = checkIsMobile();
  // 切换到桌面端时，关闭移动端文件栏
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
    // 使用 replaceState 同步 hash，避免每次编辑都新增一条浏览器历史记录
    const url = `${location.pathname}${location.search}#${utoa(JSON.stringify(fileMap))}`;
    history.replaceState(null, '', url);
  },
  { deep: true }
);

watch(
  () => store.theme,
  (val) => {
    document.body.className = `codeplayer-theme-${val}`;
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
          // replaceState：配置项同步到 URL 不应产生历史记录
          history.replaceState(null, '', url);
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
