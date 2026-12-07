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
import Vue from 'vue';
import ElementUI from 'element-ui';
import 'element-ui/lib/theme-chalk/index.css';
import App from './App.vue';

Vue.use(ElementUI);

new Vue({
  el: '#app',
  render: h => h(App)
});
`.trim();

const appVue = `
<template>
  <div>
 
  </div>
</template>

<script>
export default {
  data() {
    return {
      buttonText: 'Default'
    }
  }
}
</script>

<style scoped>
</style>
`.trim();

// vue 版本必须与 element-ui 包内引用的 vue（jsdelivr 预解析为 2.7.14）一致，避免双 Vue 实例
const importMap = `
{
  "imports": {
    "vue": "https://cdn.jsdmirror.com/npm/vue@2.7.14/+esm",
    "element-ui": "https://cdn.jsdmirror.com/npm/element-ui@2.15.14/+esm",
    "element-ui/": "https://cdn.jsdmirror.com/npm/element-ui@2.15.14/"
  }
}
`.trim();

const envDts = `
declare module '*.vue'
declare module '*.css'
`.trim();
export const Vue2Template = {
  'index.html': indexHtml,
  'main.ts': mainTs,
  'App.vue': appVue,
  'env.d.ts': envDts,
  [MapFile]: importMap,
};
