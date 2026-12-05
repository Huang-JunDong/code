import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import dts from 'vite-plugin-dts';
import path from 'path';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    vue(),
    dts({
      outDir: './types',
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
