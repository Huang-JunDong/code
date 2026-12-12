<script lang="ts" setup>
import { ref } from 'vue';
import { TooltipText } from '@/constant';
import { store } from '@/store';
import { useTooltip } from '@/utils/tooltip';

const reference = ref<HTMLElement>();
useTooltip(reference, () => TooltipText.Docs);

function readDocs() {
  // noopener：新页面拿不到 window.opener，文档地址里即使被塞进第三方页面也无法反向操作本页
  window.open(store.document, '_blank', 'noopener,noreferrer');
}
</script>

<template>
  <div
    v-if="!store.excludeTools.includes('docs')"
    ref="reference"
    class="toolbar-icon"
    role="button"
    aria-label="查看文档"
    tabindex="0"
    @click="readDocs"
    @keydown.enter="readDocs"
    @keydown.space.prevent="readDocs"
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
      <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
      <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
    </svg>
  </div>
</template>
<style scoped lang="less">
@import './icon.less';
</style>
