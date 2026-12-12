<script lang="ts" setup>
import { ref } from 'vue';
import { TooltipText } from '@/constant';
import { store } from '@/store';
import { message, copyText } from '@/utils';
import { useTooltip } from '@/utils/tooltip';

const reference = ref<HTMLElement>();
useTooltip(reference, () => TooltipText.Share);

async function share() {
  try {
    // 链接带上 share=1：打开它的人应该看到现在这份代码。宿主页面每次都会传 initFiles 时，
    // 组件默认以 initFiles 为准，不加这个标记的话分享出去的链接打开后是宿主的初始代码
    const url = new URL(location.href);
    url.searchParams.set('share', '1');
    await copyText(url.href);
    message('已将链接复制至剪切板', { type: 'success' });
  } catch {
    // 两种复制方式都不可用（极少数环境）：提示手动复制
    message('复制失败，请手动复制浏览器地址栏链接', { type: 'danger' });
  }
}
</script>

<template>
  <div
    v-if="!store.excludeTools.includes('share')"
    ref="reference"
    class="toolbar-icon"
    role="button"
    aria-label="分享链接"
    tabindex="0"
    @click="share"
    @keydown.enter="share"
    @keydown.space.prevent="share"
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
      <path d="M15 3h6v6" />
      <path d="M10 14 21 3" />
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
    </svg>
  </div>
</template>
<style scoped lang="less">
@import './icon.less';
</style>
