<template>
  <!-- 统一的框架徽标：品牌色圆角方块 + 字母（替代 emoji，跨平台渲染一致） -->
  <svg
    class="type-mark"
    viewBox="0 0 24 24"
    width="18"
    height="18"
    aria-hidden="true"
  >
    <rect width="24" height="24" rx="6" :fill="meta.bg" />
    <text
      x="12"
      :y="meta.two ? 15.5 : 15"
      text-anchor="middle"
      :fill="meta.fg"
      :font-size="meta.two ? 8.5 : 12"
      font-weight="700"
      font-family="'Segoe UI', system-ui, -apple-system, sans-serif"
      letter-spacing="0.2"
    >
      {{ meta.label }}
    </text>
  </svg>
</template>

<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{ type: string }>();

const MAP: Record<string, { label: string; bg: string; fg: string; two?: boolean }> = {
  vue3: { label: 'V', bg: '#41B883', fg: '#ffffff' },
  vue2: { label: 'V', bg: '#41B883', fg: '#ffffff' },
  react: { label: 'R', bg: '#61DAFB', fg: '#0F2A33' },
  solid: { label: 'S', bg: '#2C4F7C', fg: '#ffffff' },
  svelte: { label: 'S', bg: '#FF3E00', fg: '#ffffff' },
  ts: { label: 'TS', bg: '#3178C6', fg: '#ffffff', two: true },
  js: { label: 'JS', bg: '#F7DF1E', fg: '#1F2328', two: true },
};

const meta = computed(() => MAP[props.type] ?? { label: '?', bg: '#888', fg: '#fff' });
</script>

<style scoped>
.type-mark {
  display: block;
}
</style>
