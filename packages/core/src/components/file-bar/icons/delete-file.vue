<script setup lang="ts">
import { ref } from 'vue';
import { TooltipText } from '@/constant';
import { store } from '@/store';
import { message, dialog } from '@/utils';
import { useTooltip } from '@/utils/tooltip';

const props = defineProps<{ filename: string }>();

// 删除文件
const deleteFile = (e: Event) => {
  e.stopPropagation();
  if (props.filename === store.entry) {
    message('不能删除入口文件', { type: 'danger' });
    return;
  }
  dialog({
    title: '提示',
    content: `确定要删除 ${props.filename} 吗?`,
    confirm: () => {
      if (store.activeFile === props.filename) {
        store.activeFile = store.entry;
      }
      const tempFiles = { ...store.files };
      delete tempFiles[props.filename];
      store.files = tempFiles;
    },
  });
};

const reference = ref<HTMLElement>();
useTooltip(reference, () => TooltipText.DeleteFile);
</script>
<template>
  <div
    ref="reference"
    class="operate-btn delete-operate"
    :class="{ 'hide-file-operate': store.entry === props.filename }"
    role="button"
    aria-label="删除文件"
    tabindex="0"
    @click="deleteFile"
    @keydown.enter="deleteFile"
    @keydown.space.prevent="deleteFile"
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
      <path d="M3 6h18" />
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
      <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
    </svg>
  </div>
</template>
