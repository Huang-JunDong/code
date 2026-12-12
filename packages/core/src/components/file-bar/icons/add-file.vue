<script setup lang="ts">
import { ref } from 'vue';
import { TooltipText } from '@/constant';
import { useTooltip } from '@/utils/tooltip';

const emit = defineEmits(['click']);
const reference = ref<HTMLElement>();
useTooltip(reference, () => TooltipText.AddFile);
</script>
<template>
  <div
    ref="reference"
    class="operate-btn"
    role="button"
    aria-label="新建文件"
    tabindex="0"
    @click="emit('click')"
    @keydown.enter="emit('click')"
    @keydown.space.prevent="emit('click')"
  >
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      height="16"
      width="16"
      fill="none"
      stroke="currentColor"
      stroke-width="1.7"
      stroke-linecap="round"
      stroke-linejoin="round"
      class="file-option-button"
    >
      <rect width="18" height="18" x="3" y="3" rx="4" />
      <path d="M12 8v8" />
      <path d="M8 12h8" />
    </svg>
  </div>
</template>
