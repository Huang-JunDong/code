<script lang="ts" setup>
import { ref, onMounted, watch } from 'vue';
import { store } from '@/store';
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
        content: TooltipText.FormatCode,
        placement: 'bottom',
        arrow: false,
        theme: store.theme === 'dark' ? '' : 'light',
      }) as unknown as Instance<Props>;
    },
    { immediate: true }
  );
});
</script>

<template>
  <div
    v-if="!store.excludeTools.includes('format')"
    ref="reference"
    class="toolbar-icon format-code-icon"
    role="button"
    aria-label="格式化代码"
    tabindex="0"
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
      <line x1="3" x2="21" y1="6" y2="6" />
      <path d="M3 12h15a3 3 0 1 1 0 6h-4" />
      <polyline points="16 16 14 18 16 20" />
      <line x1="3" x2="10" y1="18" y2="18" />
    </svg>
  </div>
</template>

<style scoped lang="less">
@import './icon.less';

.format-code-icon {
  width: auto;
  font-size: 12px;
  white-space: nowrap;
  flex-wrap: nowrap;
  padding: 4px 8px;
  &:hover {
    color: var(--codeplayer-brand-active);
  }
}
</style>
