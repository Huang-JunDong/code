import { defineConfig, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';
import dts from 'vite-plugin-dts';
import path from 'path';

// monaco 内置语言模块（css / html / json / typescript 的 workerManager.js）里各有一段"备用通道"：
//   createWorker: () => new Worker(new URL('xxx.worker.js', import.meta.url), { type: 'module' })
// 它只在全局的 MonacoEnvironment.getWorker / getWorkerUrl 都不存在时才会执行，而组件启动时一定会登记
// getWorker（见 env.ts 的 loadMonacoEnv），运行时走不到。但宿主用打包工具引入本包时，会把它当成
// worker 入口，把同一个 worker 文件再打一份到产物根目录（四个语言合计多出约 8.9MB，且从不加载）。
// 构建时把这段替换成 undefined：Monaco 改抛
// "You must define a function MonacoEnvironment.getWorkerUrl or MonacoEnvironment.getWorker"。
function stripMonacoFallbackWorkers(): Plugin {
  const isWorkerManager =
    /[\\/]languages[\\/]features[\\/](css|html|json|typescript)[\\/]workerManager\.js$/;
  const fallback =
    /createWorker:\s*\(\)\s*=>\s*new Worker\(new URL\([^)]*\),\s*\{\s*type:\s*["']module["']\s*\}\)/g;
  return {
    name: 'online-editor:strip-monaco-fallback-workers',
    enforce: 'pre',
    transform(code, id) {
      if (!isWorkerManager.test(id)) return null;
      const next = code.replace(fallback, 'createWorker: undefined');
      return next === code ? null : { code: next, map: null };
    },
    // monaco 升级后写法若变了，上面的替换会静默失效、重复文件悄悄回来：
    // 产物里只要还残留备用通道，就让构建失败
    generateBundle(_options, bundle) {
      for (const output of Object.values(bundle)) {
        if (
          output.type === 'chunk' &&
          /createWorker:\s*\(\)\s*=>\s*new Worker\(/.test(output.code)
        ) {
          this.error(
            new Error(
              '产物里仍有 monaco 内置语言模块的备用 worker 创建代码，请按新版 monaco 的写法更新 stripMonacoFallbackWorkers'
            )
          );
        }
      }
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    vue(),
    stripMonacoFallbackWorkers(),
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
      // 只出 ESM：组件依赖浏览器环境，cjs 产物在 Node 里一加载就抛 window is not defined，
      // 从未真正可用，却占发布包约三分之一体积（约 20MB）
      formats: ['es'],
      fileName: '[name]',
      // vite 6+：库模式 CSS 产物名，保持对外约定 'style.css'
      cssFileName: 'style',
    },
    rollupOptions: {
      external: [/^vue/],
    },
  },
});
