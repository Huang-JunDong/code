<script setup lang="ts">
import { ref } from 'vue';
import { TooltipText } from '@/constant';
import { useTooltip } from '@/utils/tooltip';

const emit = defineEmits(['click']);
const reference = ref<HTMLElement>();
useTooltip(reference, () => TooltipText.RenameFile);
</script>
<template>
  <div
    ref="reference"
    data-toggle="tooltip"
    class="operate-btn"
    role="button"
    aria-label="重命名文件"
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
      <path
        d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"
      />
      <path d="m15 5 4 4" />
    </svg>
  </div>
</template>
