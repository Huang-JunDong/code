<script lang="ts" setup>
import { onMounted, ref, watch } from 'vue';
import tippy from 'tippy.js';
import type { Instance, Props } from 'tippy.js';
import { TooltipText } from '@/constant';
import { store } from '@/store';
import { aiStore } from '@/ai/store';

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
        content: 'AI 助手',
        placement: 'bottom',
        arrow: false,
        theme: store.theme === 'dark' ? '' : 'light',
      }) as unknown as Instance<Props>;
    },
    { immediate: true }
  );
});

function toggle() {
  aiStore.panelOpen = !aiStore.panelOpen;
}
</script>
<template>
  <div
    ref="reference"
    class="toolbar-icon ai-toolbar-icon"
    :class="{ active: aiStore.panelOpen }"
    role="button"
    aria-label="AI 助手"
    tabindex="0"
    @click="toggle"
    @keydown.enter="toggle"
    @keydown.space.prevent="toggle"
  >
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="18" height="18">
      <path
        fill="currentColor"
        d="M12 2a2 2 0 0 1 2 2c0 .74-.4 1.39-1 1.73V7h3a3 3 0 0 1 3 3v1h.5A2.5 2.5 0 0 1 22 13.5v2A2.5 2.5 0 0 1 19.5 18H19v1a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3v-1h-.5A2.5 2.5 0 0 1 2 15.5v-2A2.5 2.5 0 0 1 4.5 11H5v-1a3 3 0 0 1 3-3h3V5.73A2 2 0 0 1 12 2Zm-1 7h-3a1 1 0 0 0-1 1v1h.5a2.5 2.5 0 0 1 0 5H7v1a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-1h-.5a2.5 2.5 0 0 1 0-5H17v-1a1 1 0 0 0-1-1h-3v1.27A2 2 0 0 1 11 8.73V9Z"
      />
    </svg>
  </div>
</template>
<style scoped lang="less">
@import './icon.less';
.ai-toolbar-icon.active {
  color: var(--codeplayer-brand, #1668dc);
}
</style>
