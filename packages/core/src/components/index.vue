<script setup lang="ts">
import { watch, computed, ref, onMounted, onUnmounted } from 'vue';
import { store, removeBodyTheme } from '@/store';
import { normalizeOption, normalizeVueVersion } from '@/store/options';
import { atou } from '@/utils';
import { closeDialog, removeMessage } from '@/utils';
import { getTemplate, inferAppType, File } from '@/compiler';
import { MapFile } from '@/constant';
import { OnlineEditorOptions, EditorExportFile } from '@/type';
import Toolbar from './toolbar/index.vue';
import Splitter from './splitter/index.vue';
import FileBar from './file-bar/index.vue';
import CodeEditor from './monaco-editor/index.vue';
import Preview from './preview/index.vue';
import Loading from './loading/index.vue';
import AiPanel from './ai-panel/index.vue';

const props = defineProps<{ options?: OnlineEditorOptions }>();
const emit = defineEmits<{
  (e: 'codeChange', files: EditorExportFile[]): void;
  (e: 'ready'): void;
  (e: 'error', errors: Error[]): void;
}>();

const rootEl = ref<HTMLElement>();
const loaded = ref(false);

const exportFiles = computed<EditorExportFile[]>(() => {
  const files = store.files || {};
  return Object.keys(files).map((filename) => {
    const file = files[filename];
    return {
      filename,
      code: file?.code ?? '',
      isEntry: filename === store.entry,
      isActive: filename === store.activeFile,
    };
  });
});

let emitRafId = 0;
// 上一次通知宿主时的内容签名
let lastEmitted = '';
/** 文件名、内容、入口任意一个变了才算"代码变化"；只切换当前打开的文件不算 */
const signatureOf = () => {
  const files = store.files || {};
  const names = Object.keys(files).sort();
  return `${store.entry}\u0002${names.map((name) => `${name}\u0000${files[name]?.code ?? ''}`).join('\u0001')}`;
};
const scheduleEmit = () => {
  if (emitRafId) {
    cancelAnimationFrame(emitRafId);
  }
  emitRafId = requestAnimationFrame(() => {
    emitRafId = 0;
    const signature = signatureOf();
    if (signature === lastEmitted) return;
    lastEmitted = signature;
    emit('codeChange', exportFiles.value);
  });
};

watch(
  exportFiles,
  () => {
    scheduleEmit();
  },
  { immediate: true }
);

const handleReady = () => {
  loaded.value = true;
  window.removeEventListener('load', handleReady);
  document.removeEventListener('DOMContentLoaded', handleReady);
};

// 处理页面加载状态
if (document.readyState === 'complete') {
  handleReady();
} else {
  window.addEventListener('load', handleReady);
  document.addEventListener('DOMContentLoaded', handleReady);
}

onUnmounted(() => {
  if (emitRafId) {
    cancelAnimationFrame(emitRafId);
    emitRafId = 0;
  }
  window.removeEventListener('load', handleReady);
  document.removeEventListener('DOMContentLoaded', handleReady);
  // 取掉挂在 body 上的主题 class，不在宿主页面上留痕迹
  removeBodyTheme();
  // 还开着的对话框、提示条也挂在 body 上，一并清掉
  closeDialog();
  removeMessage();
});

// ---------- 移动端可视高度自适应 ----------
// 宿主容器若按 100vh 定高，移动浏览器的地址栏/底部工具条会压住视口底部一段
// （100vh > 实际可视高度），组件随容器等高 → 底部工具栏落到可视区外，且
// 此类页面通常禁止滚动，用户永远看不到底部工具。
// 用 visualViewport 的真实可视高度约束组件高度，底部工具始终可见。
let vvRafId = 0;
let vvCleanup: (() => void) | null = null;

function clearVisualViewportHeight() {
  const el = rootEl.value;
  if (el) el.style.height = '';
}

function applyVisualViewportHeight() {
  const vv = window.visualViewport;
  const el = rootEl.value;
  if (!vv || !el) return;
  if (!store.isMobile) {
    clearVisualViewportHeight();
    return;
  }
  // 仅当组件被宿主铺满视口（容器高度 ≥ 可视区 95%）时才纠偏；
  // 小容器嵌入（如半屏挂件）保持 100% 跟随容器，不做干预
  const parent = el.parentElement;
  if (!parent) return;
  const parentH = parent.getBoundingClientRect().height;
  if (parentH < window.innerHeight * 0.95) {
    clearVisualViewportHeight();
    return;
  }
  // 按配置的视口高度百分比显示（默认 100，自动铺满真实可视高度）
  const ratio = Math.min(100, Math.max(10, store.mobileHeightVh || 100));
  const h = Math.round((vv.height * ratio) / 100);
  if (h > 0) el.style.height = `${h}px`;
}

onMounted(() => {
  const vv = window.visualViewport;
  if (!vv) return;
  const onResize = () => {
    if (vvRafId) cancelAnimationFrame(vvRafId);
    vvRafId = requestAnimationFrame(() => {
      vvRafId = 0;
      applyVisualViewportHeight();
    });
  };
  applyVisualViewportHeight();
  // 挂载瞬间宿主布局可能尚未就绪（父容器测得 0 会被跳过），
  // 延迟补跑几次，不依赖浏览器后续派发 resize
  [100, 300, 800].forEach((delay) => setTimeout(applyVisualViewportHeight, delay));
  vv.addEventListener('resize', onResize);
  window.addEventListener('resize', onResize);
  vvCleanup = () => {
    if (vvRafId) cancelAnimationFrame(vvRafId);
    vv.removeEventListener('resize', onResize);
    window.removeEventListener('resize', onResize);
    clearVisualViewportHeight();
  };
});

onUnmounted(() => {
  vvCleanup?.();
  vvCleanup = null;
});

// 运行中修改 mobileHeightVh 时重新计算高度（此前只在挂载时读取一次）
watch(
  () => store.mobileHeightVh,
  () => applyVisualViewportHeight()
);

/** 页面加载时地址栏里就有的参数：只有它们代表"外部指定"（分享链接 / 刷新还原），优先于宿主配置 */
const initialParams = new URLSearchParams(location.search);

/** 上一次处理过的宿主配置（逐项记录；内容没变的配置不重复应用） */
let lastApplied: Record<string, unknown> = {};
let lastInitFiles: Record<string, string> | undefined;
let lastAppType: string | undefined;
let initialized = false;

const sameValue = (a: unknown, b: unknown) =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

const sameFiles = (a?: Record<string, string>, b?: Record<string, string>) => {
  if (a === b) return true;
  if (!a || !b) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k]);
};

const init = () => {
  const options = (props.options ?? {}) as Record<string, unknown>;
  for (const key in options) {
    if (!(key in store)) continue;
    // 宿主没传这一项：保持现状
    if (options[key] === undefined) continue;
    const value = normalizeOption(key, options[key]);
    // undefined / null：值非法（或链接类配置不是 http(s) 地址），忽略
    if (value === undefined || value === null) continue;
    const firstTime = !(key in lastApplied);
    // 首次：地址栏带了这个参数就以地址为准；之后：宿主改了才应用
    // （此时地址栏里的值已是组件自己同步出去的镜像，不能再反过来压住宿主的修改）
    const shouldApply = firstTime
      ? initialParams.get(key) === null
      : !sameValue(lastApplied[key], value);
    if (shouldApply) {
      (store as Record<string, unknown>)[key] = value;
    }
    lastApplied[key] = value;
  }

  if (store.showCode === false && store.showPreview === false) {
    store.showCode = true;
  }
  if (store.openConsole === true && store.showEruda === false) {
    store.showEruda = true;
  }
  if (store.showFileBar === false) {
    store.showMobileFileBar = false;
  }

  const appType =
    new URLSearchParams(location.search).get('appType') ||
    (typeof options.appType === 'string' ? options.appType : '');
  const initFiles =
    options.initFiles && typeof options.initFiles === 'object'
      ? (options.initFiles as Record<string, string>)
      : undefined;
  // 只在首次初始化、或宿主真的换了初始文件 / 模板时才重建文件。
  // 其它配置变化——包括宿主每次渲染传入内容相同的新配置对象（`:options="{ … }"` 的内联写法）——
  // 不能动用户正在编辑的内容
  if (!initialized || !sameFiles(lastInitFiles, initFiles) || lastAppType !== appType) {
    lastInitFiles = initFiles;
    lastAppType = appType;
    initFileSystem(initFiles, appType, !initialized);
  }
  // 入口 / 当前文件指向不存在的文件（如运行中改了配置）时回落
  if (store.files && !store.files[store.entry]) {
    store.entry = Object.keys(store.files)[0] ?? '';
  }
  if (store.files && !store.files[store.activeFile]) {
    store.activeFile = store.entry;
  }
  initialized = true;
};

/** 从地址栏 hash 里读出项目文件（zlib 压缩 + base64 的 JSON）；没有、或解不出任何文件时返回 undefined */
function readSharedFiles(): Record<string, string> | undefined {
  if (!location.hash) return undefined;
  try {
    const files = JSON.parse(atou(location.hash.slice(1)));
    if (!files || typeof files !== 'object' || Array.isArray(files)) return undefined;
    const result: Record<string, string> = {};
    for (const filename in files) {
      const code = (files as Record<string, unknown>)[filename];
      if (typeof code === 'string') result[filename] = code;
    }
    return Object.keys(result).length ? result : undefined;
  } catch (e) {
    if (import.meta.env.DEV) {
      console.error('Failed to parse files from hash:', e);
    }
    return undefined;
  }
}

// 初始化文件系統
function initFileSystem(
  optionsInitFiles: Record<string, string> | undefined,
  appType: string,
  // 页面加载时地址栏里的 hash 才是"分享出来的项目"；之后地址栏里的 hash 是组件自己写回去的镜像
  useSharedHash: boolean
) {
  // 依次根据 options.initFiles、serializedState、appType 初始化文件
  const params = new URLSearchParams(location.search);
  if (appType === 'vue2' && params.get('vueVersion') === null) {
    if (normalizeVueVersion(lastApplied.vueVersion) === undefined) {
      store.vueVersion = 2;
    }
  }
  // 由"分享链接"按钮生成的链接带 share=1：打开它的人应该看到分享出来的项目，
  // 即使这个页面的宿主每次都传 initFiles（否则分享按钮对这类宿主永远不生效）
  const fromShare = useSharedHash && params.get('share') === '1';
  let filesMap: Record<string, string> | undefined = fromShare ? readSharedFiles() : undefined;
  if (!filesMap && optionsInitFiles && Object.keys(optionsInitFiles).length > 0) {
    filesMap = optionsInitFiles;
  } else if (!filesMap && useSharedHash) {
    filesMap = readSharedFiles();
  }
  filesMap ??= getTemplate(appType) as Record<string, string>;

  // 将键值对转换为虚拟文件
  const files: Record<string, File> = {};
  for (const filename in filesMap || {}) {
    const code = (filesMap as Record<string, unknown>)[filename];
    if (typeof code !== 'string') continue;
    files[filename] = new File(filename, code);
  }
  if (Object.keys(files).length === 0) {
    const fallback = getTemplate(appType);
    for (const filename in fallback) {
      files[filename] = new File(filename, fallback[filename]);
    }
  }

  // 用户通过 initFiles / 分享链接传入文件但缺少 import-map.json 时，
  // 补充对应模板的默认 import map，避免预览崩溃且裸模块名（如 'vue'）无法解析
  if (!files[MapFile]) {
    // 没给 appType 时按文件内容推断该补哪套模板的依赖表
    // （否则一律补 JS/TS 那一份，vue 等依赖解析不了，预览一片空白）
    const templateType = appType || inferAppType(filesMap, store.vueVersion);
    const defaultImportMap = (getTemplate(templateType) as Record<string, string>)[MapFile];
    if (typeof defaultImportMap === 'string') {
      files[MapFile] = new File(MapFile, defaultImportMap);
    }
  }

  store.files = files;

  // 初始化入口文件
  store.entry = params.get('entry') || (lastApplied.entry as string | undefined) || '';
  if (!files[store.entry]) {
    store.entry = Object.keys(files)[0];
  }
  store.activeFile =
    params.get('activeFile') || (lastApplied.activeFile as string | undefined) || store.entry;
  if (!files[store.activeFile]) {
    store.activeFile = store.entry;
  }
}

watch(
  () => props.options,
  () => {
    init();
  },
  {
    deep: true,
    immediate: true,
  }
);

watch(
  () => [store.isMobile, store.showCode, store.showPreview],
  () => {
    if (!store.isMobile) return;
    if (store.showCode === false && store.mobileView === 'code') {
      store.mobileView = 'preview';
    }
    if (store.showPreview === false && store.mobileView === 'preview') {
      store.mobileView = 'code';
    }
    if (store.showCode === false && store.showPreview === true) {
      store.mobileView = 'preview';
    } else if (store.showPreview === false && store.showCode === true) {
      store.mobileView = 'code';
    }
  },
  { immediate: true }
);

watch(
  () => [store.isMobile, store.showFileBar],
  () => {
    if (!store.isMobile) return;
    if (store.showFileBar === false) {
      store.showMobileFileBar = false;
    }
  },
  { immediate: true }
);
</script>

<template>
  <div
    ref="rootEl"
    class="codeplayer-container"
    :class="{ 'is-mobile': store.isMobile, 'no-toolbar': !store.showToolbar }"
  >
    <Toolbar v-if="store.showToolbar" />
    <!-- AI 面板常驻挂载（关闭态停在屏幕外）；被 excludeTools 排除时不渲染 -->
    <AiPanel v-if="!store.excludeTools.includes('ai')" @close="() => {}" />
    <!-- 移动端布局 -->
    <template v-if="store.isMobile">
      <!-- 移动端选项卡 -->
      <div class="mobile-tabs">
        <button
          v-if="store.showCode"
          class="mobile-tab"
          :class="{ active: store.mobileView === 'code' }"
          @click="store.mobileView = 'code'"
        >
          <svg class="tab-icon" viewBox="0 0 24 24" fill="currentColor">
            <path
              d="M9.4 16.6L4.8 12l4.6-4.6L8 6l-6 6 6 6 1.4-1.4zm5.2 0l4.6-4.6-4.6-4.6L16 6l6 6-6 6-1.4-1.4z"
            />
          </svg>
          <span>代码</span>
        </button>
        <button
          v-if="store.showPreview"
          class="mobile-tab"
          :class="{ active: store.mobileView === 'preview' }"
          @click="store.mobileView = 'preview'"
        >
          <svg class="tab-icon" viewBox="0 0 24 24" fill="currentColor">
            <path
              d="M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z"
            />
          </svg>
          <span>预览</span>
        </button>
      </div>
      <!-- 移动端文件栏抽屉 -->
      <div
        v-if="store.showFileBar"
        class="mobile-file-drawer"
        :class="{ open: store.showMobileFileBar }"
      >
        <div class="drawer-overlay" @click="store.showMobileFileBar = false"></div>
        <div class="drawer-content">
          <FileBar />
        </div>
      </div>
      <!-- 移动端内容区 -->
      <div class="mobile-content">
        <div
          v-if="store.showCode"
          class="mobile-panel"
          :class="{ active: store.mobileView === 'code' }"
        >
          <CodeEditor />
        </div>
        <div
          v-if="store.showPreview"
          class="mobile-panel"
          :class="{ active: store.mobileView === 'preview' }"
        >
          <Preview @ready="emit('ready')" @error="(errs: Error[]) => emit('error', errs)" />
          <Loading v-if="!loaded" />
        </div>
      </div>
    </template>
    <!-- 桌面端布局 -->
    <template v-else>
      <div class="main-content main-content-top">
        <Splitter min="140px" max="300px" init-split="160px" :show-left="store.showFileBar">
          <template #left>
            <FileBar />
          </template>
          <template #right>
            <!-- 代码固定放 left、预览固定放 right；翻转布局由 Splitter 调换显示顺序。
                 此前靠对调插槽名实现翻转，插槽内容会被卸载重建：编辑器重新初始化、预览整页重载 -->
            <Splitter
              class="main-splitter"
              min="0%"
              max="100%"
              :reverse="store.reverse"
              :show-left="store.showCode"
              :show-right="store.showPreview"
            >
              <template #left>
                <CodeEditor />
              </template>
              <template #right>
                <Preview @ready="emit('ready')" @error="(errs: Error[]) => emit('error', errs)" />
                <Loading v-if="!loaded" />
              </template>
            </Splitter>
          </template>
        </Splitter>
      </div>
    </template>
  </div>
</template>

<style lang="less">
@import './index.less';

.codeplayer-container {
  color: var(--codeplayer-main-color);
}
</style>
