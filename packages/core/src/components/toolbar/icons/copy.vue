<script lang="ts" setup>
import { ref } from 'vue';
import { store } from '@/store';
import { message, copyText } from '@/utils';
import { useTooltip } from '@/utils/tooltip';
import { TooltipText } from '@/constant';

const reference = ref<HTMLElement>();
useTooltip(reference, () => TooltipText.CopyCode);

// 复制的是当前打开的这一个文件（不是整个项目），提示里带上文件名说清楚
async function copyCode() {
  const code = store.files[store.activeFile]?.code || '';
  try {
    await copyText(code);
    message(`已将 ${store.activeFile} 的代码复制至剪切板`, { type: 'success' });
  } catch {
    message('复制失败：当前环境不允许访问剪贴板', { type: 'danger' });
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
