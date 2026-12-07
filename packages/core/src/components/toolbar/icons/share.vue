<script lang="ts" setup>
import { store } from '@/store';
import { watch, ref, onMounted } from 'vue';
import tippy from 'tippy.js';
import type { Instance, Props } from 'tippy.js';
import { TooltipText } from '@/constant';
import { message } from '@/utils';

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
        content: TooltipText.Share,
        placement: 'bottom',
        arrow: false,
        theme: store.theme === 'dark' ? '' : 'light',
      }) as unknown as Instance<Props>;
    },
    { immediate: true }
  );
});

async function share() {
  try {
    await navigator.clipboard.writeText(location.href);
    message('已将链接复制至剪切板', { type: 'success' });
  } catch (error) {
    // 非 HTTPS 环境或权限被拒绝时降级提示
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
