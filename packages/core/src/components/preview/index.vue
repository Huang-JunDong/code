<script setup lang="ts">
import { ref, Ref, computed, onMounted, onUnmounted, watch } from 'vue';
import { store } from '@/store';
import { Compiler } from '@/compiler';
import Loading from '../loading/index.vue';
import { Hooks, CompilerPluginParams, CompilerPluginResult } from '@/compiler/type';
import { contentHash } from '@/ai/wasm';

const emit = defineEmits<{
  (e: 'ready'): void;
  (e: 'error', errors: Error[]): void;
}>();

const errors = ref<Error[]>([]);
type RuntimeError = Error & { count: number };
const runtimeErrors = ref<RuntimeError[]>([]);
// 超出条数上限的运行时错误：只计数，不再逐条展示
const overflowErrors = ref(0);
const errorsDismissed = ref(false);
const allErrors = computed(() => {
  const list: Array<{ kind: string; message: string; stack?: string; count: number }> = [
    ...errors.value.map((e) => ({ kind: 'compile', message: e.message, stack: e.stack, count: 1 })),
    ...runtimeErrors.value.map((e) => ({
      kind: 'runtime',
      message: e.message,
      // 浮层里只展示消息本身：运行时错误的调用栈指向的是预览内部（about:srcdoc 的行号对不上用户
      // 的文件），放进浮层只会干扰；完整调用栈随 error 事件交给宿主
      stack: undefined,
      count: e.count,
    })),
  ];
  if (overflowErrors.value > 0) {
    list.push({
      kind: 'runtime',
      message: `…另有 ${overflowErrors.value} 条报错未展示（预览里有代码在反复抛错）`,
      stack: undefined,
      count: 1,
    });
  }
  return list;
});
const readyEmitted = ref(false);
const previewDOM = ref() as Ref<HTMLDivElement>;
const iframe = ref<HTMLIFrameElement>();
const loading = ref(true);
let loadingTimer: ReturnType<typeof setTimeout> | null = null;
let runId = 0;

function beginLoading(delay = 0) {
  if (loadingTimer) {
    clearTimeout(loadingTimer);
    loadingTimer = null;
  }
  if (delay <= 0) {
    loading.value = true;
    return;
  }
  loadingTimer = setTimeout(() => {
    loading.value = true;
    loadingTimer = null;
  }, delay);
}

function endLoading() {
  if (loadingTimer) {
    clearTimeout(loadingTimer);
    loadingTimer = null;
  }
  loading.value = false;
}

// 防抖定时器
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
const DEBOUNCE_DELAY = 300;
// 编辑触发的刷新延迟展示 Loading，避免闪烁
const DISPLAY_LOADING_DELAY = 1500;

// 内容哈希缓存（WASM 加速变更检测）
let lastContentHash = '';

// 防抖刷新函数：先用 WASM 哈希检测内容是否真正变更，未变更则跳过昂贵的编译管线
const contentKeyOf = () =>
  Object.keys(store.files)
    .sort()
    .map((name) => name + '\u0000' + (store.files[name]?.code ?? ''))
    .join('\u0001');

function debouncedRefresh() {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
  }
  debounceTimer = setTimeout(async () => {
    const hash = await contentHash(contentKeyOf());
    if (hash === lastContentHash) return;
    lastContentHash = hash;
    runSandbox(DISPLAY_LOADING_DELAY);
  }, DEBOUNCE_DELAY);
}

function emitErrorEvent() {
  emit('error', [...errors.value, ...runtimeErrors.value]);
}

// 运行时错误浮层的条数上限：预览里如果有代码在循环抛错（定时器 / 渲染死循环），
// 不能让它无限往浮层里塞节点
const MAX_RUNTIME_ERRORS = 50;
// 消息 → 已记录的错误及其在数组里的位置（同一条错误反复出现时合并计数）
const runtimeErrorIndex = new Map<string, { error: RuntimeError; position: number }>();
let errorEmitTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleErrorEvent() {
  // 连续抛错时每条都会走到这里：合并到下一拍再通知宿主，避免一秒触发成百上千次 error 事件
  if (errorEmitTimer) return;
  errorEmitTimer = setTimeout(() => {
    errorEmitTimer = null;
    emitErrorEvent();
  }, 50);
}

// 接收 iframe 内运行时错误（srcdoc 运行时垫片 postMessage 上报）与控制台开关同步
const handleRuntimeMessage = (event: MessageEvent) => {
  if (event.source !== iframe.value?.contentWindow) return;
  const data = event.data as {
    __codeplayer_runtime_error__?: boolean;
    __codeplayer_console_toggled?: boolean;
    message?: string;
    stack?: string;
  } | null;
  if (!data) return;
  if (data.__codeplayer_console_toggled !== undefined) {
    // eruda 入口按钮在预览内切换控制台时同步回宿主
    store.openConsole = data.__codeplayer_console_toggled;
    return;
  }
  if (data.__codeplayer_runtime_error__ === true) {
    const message = String(data.message || 'Unknown error');
    const recorded = runtimeErrorIndex.get(message);
    if (recorded) {
      // 同一条错误只留一条、累加次数。替换数组元素而不是改属性：数组里存的是原始 Error 对象，
      // 直接改它的属性不会触发更新
      const next = Object.assign(new Error(message), { count: recorded.error.count + 1 });
      next.stack = recorded.error.stack;
      runtimeErrors.value.splice(recorded.position, 1, next);
      recorded.error = next;
    } else if (runtimeErrors.value.length >= MAX_RUNTIME_ERRORS) {
      overflowErrors.value += 1;
    } else {
      const error = Object.assign(new Error(message), { count: 1 });
      // 调用栈用预览里抛出时的真实调用栈（随 error 事件交给宿主）：在这里 new Error 得到的是
      // 宿主一侧的调用栈，指向组件内部，对使用者没有意义
      if (typeof data.stack === 'string' && data.stack) error.stack = data.stack;
      runtimeErrorIndex.set(message, { error, position: runtimeErrors.value.length });
      runtimeErrors.value.push(error);
    }
    errorsDismissed.value = false;
    scheduleErrorEvent();
  }
};

const resetRuntimeErrors = () => {
  runtimeErrors.value = [];
  overflowErrors.value = 0;
  runtimeErrorIndex.clear();
};

onMounted(() => {
  window.addEventListener('message', handleRuntimeMessage);
});

onUnmounted(() => {
  window.removeEventListener('message', handleRuntimeMessage);
  if (debounceTimer) {
    clearTimeout(debounceTimer);
  }
  if (loadingTimer) {
    clearTimeout(loadingTimer);
    loadingTimer = null;
  }
  if (errorEmitTimer) {
    clearTimeout(errorEmitTimer);
    errorEmitTimer = null;
  }
});

// eruda 调试工具源码本地打包（按需动态加载原始源码，内联进预览文档）
// 不再从 esm.sh 等 CDN 运行时加载，离线可用、无供应链风险
let erudaSourcePromise: Promise<string> | null = null;

async function loadErudaSource(): Promise<string> {
  erudaSourcePromise ??= import('eruda/eruda.js?raw').then((m) => m.default);
  return erudaSourcePromise;
}

const erudaPlugin = (hooks: Hooks) => {
  hooks.hook('before-emit', async (_: CompilerPluginParams, items: CompilerPluginResult) => {
    // 每次生成预览文档时判断（而不是在注册插件时判断一次）：
    // 编译器实例只创建一次，注册时关着的话运行中再打开也不会生效
    if (store.showEruda === false) {
      return;
    }
    const source = await loadErudaSource();
    // eruda 为 UMD 包：以内联经典脚本形式进入预览文档（self 即 window）
    // 控制台开关通过 postMessage 与宿主双向同步；安全区适配由垫片提供的
    // __codeplayer_setupConsoleSafeArea 完成（沙箱模式下无法跨文档操作）
    const bootstrap = [
      source,
      ';window.__eruda = window.eruda;',
      // displaySize 默认 80%——控制台会占掉预览区八成高度，主视角被挤成一条；
      // 改为 40% 给页面内容留主体（用户仍可在 eruda Settings 面板手动调）
      'window.eruda.init({ defaults: { displaySize: 40 } });',
      'if (window.__eruda._entryBtn) { window.__eruda._entryBtn.hide(); }',
      'window.addEventListener("message", function (e) { var d = e.data; if (d && typeof d.__codeplayer_toggle_console !== "undefined" && window.__eruda) { if (d.__codeplayer_toggle_console) { window.__eruda.show(); } else { window.__eruda.hide(); } } });',
      'if (window.__eruda._entryBtn && window.__eruda._entryBtn._events && window.__eruda._entryBtn._events.click) { window.__eruda._entryBtn._events.click.push(function () { setTimeout(function () { try { var devtools = window.__eruda._shadowRoot && window.__eruda._shadowRoot.querySelector(".eruda-dev-tools"); var visible = !!(devtools && window.getComputedStyle(devtools).display !== "none"); window.parent.postMessage({ __codeplayer_console_toggled: visible }, "*"); } catch (e) {} }, 320); }); }',
      'if (window.__codeplayer_setupConsoleSafeArea) { window.__codeplayer_setupConsoleSafeArea(); }',
    ].join('\n');
    items.headScripts = [...(items.headScripts ?? []), bootstrap];
  });
};

// 编译器在构造时就按 Vue 版本选好了转换插件：运行中把 vueVersion 从 3 改成 2（或反过来）需要重建
const createCompiler = () =>
  new Compiler({
    plugins: [erudaPlugin],
    vueVersion: store.vueVersion,
  });
let compiler = createCompiler();

watch(
  () => store.openConsole,
  (val) => {
    // 沙箱模式下无法跨文档调用 eruda，通过 postMessage 通知预览内脚本
    iframe.value?.contentWindow?.postMessage({ __codeplayer_toggle_console: val }, '*');
    setTimeout(() => {
      iframe.value?.contentWindow?.postMessage({ __codeplayer_toggle_console: val }, '*');
    }, 350);
  }
);

let mounted = false;
onMounted(() => {
  renderSandbox();
  mounted = true;
});

// 调试面板开关 / Vue 版本在运行中被改掉：重建预览才生效（此前要等到下一次编辑）
watch([() => store.showEruda, () => store.vueVersion], ([, version]) => {
  // 编译器在构造时就按 Vue 版本选好了转换插件，版本变了得整个重建
  if (version !== compiler.vueVersion) {
    compiler = createCompiler();
  }
  if (mounted) renderSandbox();
});

// watch edit file
watch(
  () => [store.activeFile, store.files[store.activeFile]?.code],
  (newV, oldV) => {
    if (newV?.[0] !== oldV?.[0]) {
      return;
    }
    // import-map.json 也走防抖：此前每敲一个字符就整页重建一次预览
    debouncedRefresh();
  },
  { deep: true }
);

// watch add / delete / rename a file
// 监听的是"文件名清单"这个字符串：此前是 deep watch 再比较新旧值，
// 而 getter 每次返回同一个对象，新旧值永远相同，新增 / 删除文件后预览要等到下一次编辑才刷新
watch(
  () => Object.keys(store.files).sort().join('\u0001'),
  () => debouncedRefresh()
);

watch(() => store.rerenderID, renderSandbox);

function createFreshIframe() {
  // 每次运行都重建 iframe：彻底丢弃旧文档及其副作用
  // （定时器、window 监听器、已挂载的应用实例），避免编辑越改越卡
  iframe.value?.remove();
  const iframeEl = document.createElement('iframe');
  iframeEl.className = 'codeplayer-iframe';
  // 沙箱隔离：不给 allow-same-origin，用户代码运行在 opaque origin，
  // 无法访问宿主 DOM / Cookie / Storage，也无法劫持顶层窗口
  if (store.sandbox) {
    iframeEl.setAttribute('sandbox', 'allow-scripts allow-forms allow-modals allow-popups');
  }
  previewDOM.value.append(iframeEl);
  iframe.value = iframeEl;
}

// 统一的沙箱运行入口：文档以 srcdoc 组装（见 emit-html 插件），
// 编辑刷新与首渲染仅 Loading 展示策略不同
async function runSandbox(loadingDelay = 0) {
  if (!previewDOM.value) {
    return;
  }

  const currentRunId = ++runId;
  // 记下本轮运行对应的内容：随后若只因"文件清单变化"等触发防抖刷新，内容没变就不会白跑一遍
  const contentHashOfRun = await contentHash(contentKeyOf()).catch(() => null);
  if (currentRunId !== runId) return;
  if (contentHashOfRun !== null) lastContentHash = contentHashOfRun;
  beginLoading(loadingDelay);
  createFreshIframe();
  // 新一轮运行：清空上一轮的运行时错误，避免同一条错误跨刷新重复展示
  resetRuntimeErrors();
  errorsDismissed.value = false;

  const result: { errors: Error[] } = { errors: [] };
  try {
    await compiler.run({
      fileMap: store.files,
      result,
      entry: store.entry,
      iframe: iframe.value as HTMLIFrameElement,
    });
    errors.value = result.errors;
  } catch (e) {
    errors.value = [e as Error];
  }

  // srcdoc 文档的 load 事件在模块脚本执行完成后触发（module 脚本阻塞 load），
  // 8s 超时兜底（如模块内部长期顶层 await）
  const iframeEl = iframe.value as HTMLIFrameElement;
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    iframeEl.addEventListener('load', finish, { once: true });
    setTimeout(finish, 8000);
  });

  if (currentRunId === runId) {
    endLoading();
    if (!readyEmitted.value) {
      readyEmitted.value = true;
      emit('ready');
    }
    // 同步控制台初始状态
    iframeEl.contentWindow?.postMessage({ __codeplayer_toggle_console: store.openConsole }, '*');
    if (errors.value.length || runtimeErrors.value.length) {
      emitErrorEvent();
    }
  }
}

async function renderSandbox() {
  await runSandbox(0);
}

function dismissErrors() {
  errorsDismissed.value = true;
}

function formatError(err: {
  kind: string;
  message: string;
  stack?: string;
  count?: number;
}): string {
  const prefix = err.kind === 'runtime' ? '[Runtime] ' : '[Compile] ';
  // 同一条错误反复出现时带上次数（见 handleRuntimeMessage 的合并逻辑）
  const repeated = err.count && err.count > 1 ? `×${err.count}  ` : '';
  return prefix + repeated + (err.stack || err.message);
}
</script>

<template>
  <div class="codeplayer-iframe-container">
    <div ref="previewDOM" class="codeplayer-iframe-host"></div>
    <Loading v-if="loading" />
    <!-- 编译 / 运行错误浮层 -->
    <div v-if="allErrors.length && !errorsDismissed" class="codeplayer-error-overlay">
      <div class="codeplayer-error-header">
        <span class="codeplayer-error-title">
          {{ allErrors.length > 1 ? `发现 ${allErrors.length} 个错误` : '发现 1 个错误' }}
        </span>
        <button
          class="codeplayer-error-close"
          type="button"
          title="关闭提示"
          @click="dismissErrors"
        >
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="14" height="14">
            <path
              fill="currentColor"
              d="M12 10.586l4.95-4.95 1.414 1.414-4.95 4.95 4.95 4.95-1.414 1.414-4.95-4.95-4.95 4.95-1.414-1.414 4.95-4.95-4.95-4.95L7.05 5.636z"
            />
          </svg>
        </button>
      </div>
      <div class="codeplayer-error-body">
        <pre v-for="(err, i) in allErrors" :key="i" class="codeplayer-error-item">{{
          formatError(err)
        }}</pre>
      </div>
    </div>
  </div>
</template>

<style lang="less">
.codeplayer-error-overlay {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 998;
  max-height: 45%;
  display: flex;
  flex-direction: column;
  background-color: var(--codeplayer-error-bgc, #2b1a1d);
  background-image: linear-gradient(180deg, transparent, rgba(0, 0, 0, 0.12));
  border-top: 1px solid var(--codeplayer-error-border, #f53f3f);
  border-radius: var(--codeplayer-radius-lg) var(--codeplayer-radius-lg) 0 0;
  box-shadow: 0 -8px 24px rgba(0, 0, 0, 0.25);
  font-family: @font-family;
  .codeplayer-error-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 4px 8px;
    background-color: var(--codeplayer-error-border, #f53f3f);
    color: #fff;
    font-size: 12px;
    line-height: 18px;
    flex-shrink: 0;
    user-select: none;
    .codeplayer-error-close {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 22px;
      height: 22px;
      border: none;
      border-radius: var(--codeplayer-radius-md);
      background: transparent;
      color: #fff;
      cursor: pointer;
      transition: background-color var(--codeplayer-transition);
      &:hover {
        background-color: rgba(255, 255, 255, 0.22);
      }
      &:active {
        background-color: rgba(255, 255, 255, 0.32);
      }
    }
  }
  .codeplayer-error-body {
    flex: 1;
    overflow: auto;
    padding: 6px 8px;
  }
  .codeplayer-error-item {
    margin: 0 0 6px;
    padding: 4px 6px;
    white-space: pre-wrap;
    word-break: break-all;
    font-size: 12px;
    line-height: 18px;
    font-family: Consolas, Monaco, 'Courier New', monospace;
    color: var(--codeplayer-error-text, #ffbbbb);
  }
}
</style>
