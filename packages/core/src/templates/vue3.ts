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

// vue 版本必须与 arco 包内引用的 vue（jsdelivr 预解析为 3.5.44）一致，避免双 Vue 实例
const importMap = `
{
  "imports": {
    "vue": "https://cdn.jsdmirror.com/npm/vue@3.5.44/+esm",
    "@arco-design/web-vue": "https://cdn.jsdmirror.com/npm/@arco-design/web-vue@2.59.0/+esm",
    "@arco-design/web-vue/": "https://cdn.jsdmirror.com/npm/@arco-design/web-vue@2.59.0/"
  }
}
`.trim();

const envDts = `
/// <reference types="vite/client" />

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
