<script lang="ts" setup>
import { store } from '@/store';
import { onMounted, ref, watch } from 'vue';
import tippy from 'tippy.js';
import type { Instance, Props } from 'tippy.js';
import { TooltipText } from '@/constant';

const reference = ref();
let tippyDOM: Instance<Props> | undefined;

onMounted(() => {
  watch(
    () => [store.theme, store.openConsole],
    () => {
      if (tippyDOM) {
        tippyDOM.destroy();
      }
      tippyDOM = tippy(reference.value, {
        content: TooltipText.ToggleConsole(store.openConsole),
        placement: 'bottom',
        arrow: false,
        theme: store.theme === 'dark' ? '' : 'light',
      }) as unknown as Instance<Props>;
    },
    { immediate: true }
  );
});

function toggle() {
  store.openConsole = !store.openConsole;
}
</script>

<template>
  <div
    v-if="store.showEruda && !store.excludeTools.includes('console')"
    ref="reference"
    class="toolbar-icon"
    :class="{ active: store.openConsole }"
    role="button"
    :aria-label="TooltipText.ToggleConsole(store.openConsole)"
    tabindex="0"
    @click="toggle"
    @keydown.enter="toggle"
    @keydown.space.prevent="toggle"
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
      <rect width="18" height="18" x="3" y="3" rx="3" />
      <path d="m7 9 2 2-2 2" />
      <path d="M12 14h5" />
    </svg>
  </div>
</template>
<style scoped lang="less">
@import './icon.less';
.active {
  color: var(--codeplayer-brand);
  background-color: var(--codeplayer-icon-hover-bgc);
}
</style>
