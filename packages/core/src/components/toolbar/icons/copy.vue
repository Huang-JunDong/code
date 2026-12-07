<script lang="ts" setup>
import { ref, onMounted, watch } from 'vue';
import { store } from '@/store';
import { message } from '@/utils';
import tippy from 'tippy.js';
import type { Instance, Props } from 'tippy.js';
import { TooltipText } from '@/constant';

const reference = ref();
let tippyDOM: Instance<Props> | undefined;

onMounted(() => {
  watch(
    () => store.theme,
    () => {
      if (tippyDOM) {
        tippyDOM.destroy();
      }
      tippyDOM = tippy(reference.value, {
        content: TooltipText.CopyCode,
        placement: 'bottom',
        arrow: false,
        theme: store.theme === 'dark' ? '' : 'light',
      }) as unknown as Instance<Props>;
    },
    { immediate: true }
  );
});

// 复制成功反馈与"复制链接"保持一致：统一走顶部 message 提示
async function copyCode() {
  const code = store.files[store.activeFile]?.code || '';
  try {
    await navigator.clipboard.writeText(code);
    message('已将代码复制至剪切板', { type: 'success' });
  } catch (error) {
    // 非 HTTPS 环境或权限被拒绝时降级为 execCommand
    try {
      const textarea = document.createElement('textarea');
      textarea.value = code;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand('copy');
      textarea.remove();
      if (!ok) throw new Error('execCommand copy failed', { cause: error });
      message('已将代码复制至剪切板', { type: 'success' });
    } catch {
      message('复制失败: ' + String((error as Error)?.message || error), { type: 'danger' });
    }
  }
}
</script>

<template>
  <div
    v-if="!store.excludeTools.includes('copy')"
    ref="reference"
    class="toolbar-icon"
    role="button"
    aria-label="复制代码"
    tabindex="0"
    @click="copyCode"
    @keydown.enter="copyCode"
    @keydown.space.prevent="copyCode"
  >
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      stroke-width="1.7"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <rect width="13" height="13" x="8.5" y="8.5" rx="2.5" />
      <path d="M5 16c-1.1 0-2-.9-2-2V5a2 2 0 0 1 2-2h9c1.1 0 2 .9 2 2" />
    </svg>
  </div>
</template>

<style scoped lang="less">
@import './icon.less';
</style>
