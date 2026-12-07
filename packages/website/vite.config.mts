import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [vue()],
  base: './',
  optimizeDeps: {
    // 不要预构建 online-editor，让它的 import.meta.url 能正确解析
    exclude: ['online-editor'],
  },
  // cache-bust: 调整此文件会改变 optimizeDeps 哈希，强制浏览器拉取新依赖模块
  worker: {
    format: 'es',
  },
  server: {
    // 监听所有网卡：手机可通过局域网 IP 访问（vite 启动时会打印 Network 地址）
    host: true,
    fs: {
      strict: false,
    },
  },

  build: {
    rollupOptions: {
      output: {
        assetFileNames: '[name]-[hash].[ext]',
      },
    },
  },
});
