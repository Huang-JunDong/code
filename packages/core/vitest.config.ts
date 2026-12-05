import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      path: 'path-browserify',
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.spec.ts'],
    // 编译插件中存在环境探针（如 eruda 按需加载），单测不触发即可
    testTimeout: 20000,
  },
});
