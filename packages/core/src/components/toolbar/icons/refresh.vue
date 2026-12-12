<script lang="ts" setup>
import { ref } from 'vue';
import { TooltipText } from '@/constant';
import { store } from '@/store';
import { useTooltip } from '@/utils/tooltip';

const reference = ref<HTMLElement>();
useTooltip(reference, () => TooltipText.RefreshWebPreview);

function refresh() {
  store.rerenderID++;
}
</script>

<template>
  <div
    v-if="!store.excludeTools.includes('refresh')"
    ref="reference"
    class="toolbar-icon"
    role="button"
    aria-label="刷新预览"
    tabindex="0"
    @click="refresh"
    @keydown.enter="refresh"
    @keydown.space.prevent="refresh"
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
      <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
      <path d="M21 3v5h-5" />
    </svg>
  </div>
</template>
<style scoped lang="less">
@import './icon.less';
</style>
