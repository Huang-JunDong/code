import { MapFile } from '@/constant';

const indexHtml = `
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta http-equiv="X-UA-Compatible" content="IE=edge" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Code</title>
  </head>
  <body>
    <div id="app"></div>
  </body>
  <script type="module">
    import './main.ts';
  </script>
</html>
`.trim();

const mainTs = `
import { createApp } from 'vue'
import ArcoVue from '@arco-design/web-vue';
import App from './App.vue';
import '@arco-design/web-vue/dist/arco.css';

const app = createApp(App);
app.use(ArcoVue);
app.mount('#app');
`.trim();

const appVue = `
<template>
  <div class="container">
  </div>
</template>

<style lang="less">
.container {
  padding: 16px;
}
</style>
`.trim();

const importMap = `
{
  "imports": {
    "vue": "https://esm.sh/vue@3.5.47",
    "@arco-design/web-vue": "https://esm.sh/@arco-design/web-vue@2.59.0?deps=vue@3.5.47",
    "@arco-design/web-vue/": "https://esm.sh/@arco-design/web-vue@2.59.0/"
  }
}
`.trim();

// 不要写 `/// <reference types="vite/client" />`：浏览器里没有 vite 的类型可解析，
// 这一行只会让语言服务去 npm 上探测 @types/vite（每次打开项目都多两个 404 请求）
const envDts = `
declare module '*.vue'
declare module '*.css'
declare module '*.less'
declare module '*.scss'
`.trim();

export const Vue3Template = {
  'index.html': indexHtml,
  'main.ts': mainTs,
  'App.vue': appVue,
  'env.d.ts': envDts,
  [MapFile]: importMap,
};
