import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import dts from 'vite-plugin-dts';
import path from 'path';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    vue(),
    // 类型声明输出到 dist（与 JS 同目录）：dist 随 emptyOutDir 每次清空重建，不会残留旧声明
    // 注意选项名是 outDirs（复数）——vite-plugin-dts 5.x 起旧名 outDir 会被静默忽略，
    // 声明会落到默认的 dist，而 package.json 若还指向别处就会一直发布一份过时的类型快照
    dts({
      outDirs: 'dist',
      // 测试文件的声明不随包发布
      exclude: ['node_modules/**', 'src/**/*.spec.ts'],
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      path: 'path-browserify',
    },
  },
  css: {
    preprocessorOptions: {
      less: {
        additionalData: `@import "src/style/index.less";`,
      },
    },
  },
  define: {
    'process.env.NODE_ENV': '"production"',
    // @babel/types 8 内部探针（浏览器无 process）
    'process.env.BABEL_TYPES_8_BREAKING': 'false',
  },
  base: './',
  worker: {
    format: 'es',
  },
  build: {
    emptyOutDir: true,
    lib: {
      entry: {
        index: './src/index.ts',
      },
      formats: ['es', 'cjs'],
      fileName: '[name]',
      // vite 6+：库模式 CSS 产物名，保持对外约定 'style.css'
      cssFileName: 'style',
    },
    rollupOptions: {
      external: [/^vue/],
    },
  },
});
