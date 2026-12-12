# Online Editor

<p align="center">
  浏览器代码编辑器 & 可视化运行组件，支持 Vue/React 等框架的在线编辑与预览
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/online-editor"><img src="https://img.shields.io/npm/v/online-editor.svg" alt="npm version"></a>
  <a href="https://www.npmjs.com/package/online-editor"><img src="https://img.shields.io/npm/dm/online-editor.svg" alt="npm downloads"></a>
  <a href="https://github.com/Huang-JunDong/code/blob/main/LICENSE"><img src="https://img.shields.io/npm/l/online-editor.svg" alt="license"></a>
</p>

---

## ✨ 特性

- 🎨 **多框架支持** - 支持 Vue 2/3、React、Svelte、Solid、HTML、JavaScript、TypeScript
- 🚀 **Monaco Editor** - 基于 VS Code 同款编辑器，提供专业的代码编辑体验：语法高亮、补全、诊断、跳转定义
- 📱 **响应式布局** - 同时支持桌面端和移动端
- 🎯 **即时预览** - 实时编译运行，所见即所得
- 🎛️ **高度可配置** - 丰富的配置项满足各种场景需求
- 🌙 **主题切换** - 支持亮色/暗色主题
- 🇨🇳 **中文界面** - 编辑器右键菜单 / 查找面板 / hover 提示已中文化
- ⌨️ **键盘可用** - 工具栏与文件栏按钮可用 Tab 聚焦、Enter / 空格 触发
- 🤖 **AI 助手** - 内置多厂商大模型面板，描述需求即可生成/修改代码并刷新预览

## 📦 安装

```bash
# npm
npm install online-editor

# yarn
yarn add online-editor

# pnpm
pnpm add online-editor
```

要求宿主使用 Vue 3.4 及以上版本。

## 🔨 使用

### 嵌入页面前置要求

1. **viewport 声明（移动端必读）**：宿主页面的 `<head>` 中必须包含

   ```html
   <meta name="viewport" content="width=device-width, initial-scale=1.0" />
   ```

   否则手机浏览器会按 ~980px 的桌面视口排版，组件将始终走桌面布局（不会出现移动端底部菜单 / 代码·预览标签页 / 文件抽屉）。组件在"移动真机 + 宽视口"时会输出一次 console.warn 提示 viewport 问题。

2. **容器高度**：组件铺满父元素（宽高均为 100%），父元素需要有确定的高度，例如 `height: 100vh`、`height: 100dvh` 或 `html / body / 容器` 的 100% 链。

3. **页面样式由宿主自己负责**：组件的样式只作用于自身内部，不会重置宿主页面的默认样式。如果希望页面没有浏览器默认的 `body` 外边距，请自行设置 `body { margin: 0 }`。

4. **服务端渲染（SSR / Nuxt 等同构框架）**：组件依赖浏览器环境，这段 `import` 如果在服务端执行会直接报错（`window is not defined`）。请保证引入组件的代码只在浏览器里执行：Nuxt 中把使用组件的那一层写成 `.client.vue` 文件；或在 `<ClientOnly>` 里配合 `defineAsyncComponent(() => import('online-editor'))` 引入，不要在服务端会执行到的文件顶部静态 `import`。其它 SSR 框架同理。

5. **只提供 ES 模块格式**：请用 `import OnlineEditor from 'online-editor'` 引入。自 2.0.0 起包内不再附带 CommonJS 产物，用 `require('online-editor')` 引入会报错

移动端下组件会按 `visualViewport` 的实际可视高度**自动铺满可视区**：即使宿主容器使用 `100vh` 定高（移动浏览器地址栏会压住视口底部一段），底部工具栏也始终保持在可视区内，无需滚动，底部不会留白。若想刻意留出空隙，可通过 `mobileHeightVh` 配置项或 `?mobileHeightVh=` URL 参数调整占比（10-100，默认 100 即自动铺满，如设 90 为 90vh 效果）。建议宿主容器高度优先使用 `100dvh` 或 `html/body 100%` 链，避免 `100vh`。

### 基础用法

```vue
<script setup>
import OnlineEditor from 'online-editor';
import 'online-editor/style.css';
</script>

<template>
  <OnlineEditor />
</template>
```

### 配置选项

```vue
<script setup>
import OnlineEditor from 'online-editor';
import 'online-editor/style.css';

const options = {
  appType: 'vue3',
  theme: 'dark',
  showFileBar: true,
  showToolbar: true,
};
</script>

<template>
  <OnlineEditor :options="options" />
</template>
```

配置项支持运行中修改：宿主更新 `options` 里某一项，组件会跟着变化（如切换主题、显示/隐藏文件栏）。只有 `initFiles` / `appType` 真的换了，才会重建项目文件——宿主每次渲染传入内容相同的新对象（`:options="{ … }"` 的内联写法）不会丢失用户正在编辑的内容。

### 自定义初始文件

```vue
<script setup>
import OnlineEditor from 'online-editor';
import 'online-editor/style.css';

const options = {
  initFiles: {
    'App.vue': `<template>
  <h1>Hello World!</h1>
</template>`,
    'main.js': `import { createApp } from 'vue';
import App from './App.vue';
createApp(App).mount('#app');`,
  },
  entry: 'main.js',
};
</script>

<template>
  <OnlineEditor :options="options" />
</template>
```

> 💡 `initFiles`（或分享链接）中未提供 `import-map.json` 时，组件会根据项目内容推断类型并自动补充对应模板的默认 import map，保证 `vue` 等裸模块名可以正常解析。
>
> `entry` 不传时取项目里的**第一个文件**（内置模板即 `index.html`）。上面这个例子的第一个文件是 `App.vue`，所以需要像示例那样指定 `entry`。

### URL 参数与分享链接

- 配置项都可以通过 URL 查询参数传入，名称与配置项一致，例如 `?appType=react&theme=dark&showFileBar=false`、`?excludeTools=["copy","share"]`。首次加载时 **URL 参数优先于 `options`**；非法取值按默认值处理。
- 组件会把界面设置（主题、字号、各区域显隐等）同步回 URL（不产生历史记录，并保留路由库写入的 `history.state`），把项目文件压缩后保存在 `#` 之后。用户切换主题、拖动分栏后刷新页面，状态都还在。
- 工具栏的「分享链接」会复制当前完整地址（含项目内容），打开即可还原项目——即使宿主传入了 `initFiles`。
- 项目内容保存在地址栏里，项目很大时链接会很长。

### 错误提示

预览区底部内置错误浮层，实时展示编译错误（`[Compile]`）与运行时错误（`[Runtime]`）。运行时错误既包括未捕获的异常和未处理的 Promise 拒绝，也包括 Vue 这类框架自己接住、只打到 `console.error` 的错误——组件的 `setup`、事件处理函数、计算属性、渲染函数里抛出的异常都属于这一种。修复代码后浮层自动消失，也可手动关闭。同一条运行时错误重复触发时会合并计数（`×N`）。

## ⚙️ 配置项

| 属性 | 类型 | 默认值 | 说明 |
| -------------- | ------------------------ | ------- | -------------------------- |
| `showFileBar` | `boolean` | `true` | 是否展示侧文件栏 |
| `showCode` | `boolean` | `true` | 是否展示代码编辑区 |
| `showPreview` | `boolean` | `true` | 是否展示预览区（与 `showCode` 至少保留一个） |
| `showToolbar` | `boolean` | `true` | 是否展示工具栏 |
| `entry` | `string` | 项目里的第一个文件 | 入口文件名；内置模板的第一个文件即 `index.html` |
| `activeFile` | `string` | 入口文件 | 初始展示的文件 |
| `initFiles` | `Record<string, string>` | 内置模板 | 初始化文件 map |
| `appType` | `AppType` | `typescript` | 应用类型（不传时使用内置 TypeScript 模板） |
| `excludeTools` | `Control[]` | `[]` | 工具栏要移除的按钮；含 `'ai'` 时 AI 面板一并移除 |
| `codeSize` | `number` | `14` | 代码字号（8-48，超出范围按边界值） |
| `vueVersion` | `2 \| 3` | `3` | Vue 编译器版本 |
| `theme` | `'light' \| 'dark'` | `'light'` | 主题；会记住用户上次的选择 |
| `openConsole` | `boolean` | `false` | 是否默认打开控制台（打开时会自动启用调试面板） |
| `showEruda` | `boolean` | `false` | 是否在预览里展示 Eruda 调试工具 |
| `sandbox` | `boolean` | `true` | 预览沙箱隔离（opaque origin）。设为 `false` 时用户代码与宿主同源（可用持久化存储，但用户代码可访问宿主 DOM/Cookie，慎用） |
| `document` | `string` | `https://github.com` | 「查看文档」按钮跳转的 http(s) 地址 |
| `github` | `string` | `https://github.com` | 「查看 GitHub」按钮跳转的 http(s) 地址 |
| `mobileHeightVh` | `number` | `100` | 移动端高度占可视视口的百分比（10-100），默认自动铺满真实可视高度（避免地址栏压住底部工具栏）；设 90 等值可在底部留出空隙，也可通过 URL 参数调节 |

## 📣 事件

| 事件名 | 参数 | 说明 |
| ------ | ------------------- | ---------- |
| `code-change` | `EditorExportFile[]` | 文件名或文件内容变化时触发，导出全部文件代码（切换当前打开的文件不会触发） |
| `ready` | - | 预览渲染完成时触发 |
| `error` | `Error[]` | 编译 / 运行错误发生时触发（含堆栈；运行时错误的堆栈是预览里抛出时的真实调用栈） |

```vue
<script setup lang="ts">
import OnlineEditor, { type EditorExportFile } from 'online-editor';
import 'online-editor/style.css';

const handleCodeChange = (files: EditorExportFile[]) => {
  console.log(files);
};
const handleReady = () => {
  console.log('preview ready');
};
const handleError = (errors: Error[]) => {
  console.error(errors);
};
</script>

<template>
  <OnlineEditor
    @code-change="handleCodeChange"
    @ready="handleReady"
    @error="handleError"
  />
</template>
```

### AppType 类型

```typescript
type AppType = 'vue' | 'vue2' | 'vue3' | 'react' | 'svelte' | 'solid' | 'html' | 'javascript' | 'js' | 'typescript' | 'ts';
```

### Control 类型

```typescript
type Control = 'refresh' | 'copy' | 'share' | 'docs' | 'github' | 'console' | 'ai';
```

## 🏗️ 生产环境构建

组件用到的 Web Worker（Monaco 各语言的 worker 与 TypeScript 语言服务）是**模块 Worker**，文件在包的 `dist/assets/` 下（`*.worker-*.js`）。用 Vite 等打包工具构建宿主项目时**不需要任何额外配置，也不需要"构建后补丁"**：打包工具会把这些文件当作静态资源一起输出到产物目录（具体目录由打包工具的资源输出规则决定，Vite 默认是 `assets/`），运行时按主文件所在路径加载。

注意事项：

- 这些 worker 文件需要与页面**同源**可访问，不要单独指向跨域的 CDN。
- 无需、也不要再使用早期文档里的「patch-workers」脚本：它匹配的写法早已不存在；即使匹配上，`importScripts` 在模块 Worker 里也不可用，反而会把 worker 弄坏。

### 内容安全策略（CSP）

页面启用 CSP 时，组件正常运行需要的最小放行如下（以下为实测结论）：

| 指令 | 需要 | 原因 |
| --- | --- | --- |
| `script-src` | `'self' 'unsafe-inline' 'wasm-unsafe-eval'`，以及预览依赖所在的域名（默认 `https://esm.sh` 等） | 预览区以沙箱 iframe + 内联脚本的方式运行，并继承页面的策略；语法高亮用到 WebAssembly |
| `style-src` | `'self' 'unsafe-inline'` | 编辑器与提示浮层大量使用内联样式与动态插入的 `<style>`，不放行时布局会塌掉 |
| `worker-src` | `'self'`（打包器把 worker 内联成 `blob:` 地址时再加 `blob:`） | 语言服务 worker |

另外，**SCSS / Sass 编译依赖的 Sass 编译器内部使用了 `new Function`**，在 `script-src` 没有 `'unsafe-eval'` 的页面上，含 SCSS / Sass 的文件会编译失败并给出明确报错（其余功能不受影响）。Less / CSS 不受此限制。

## 🤖 AI 助手

内置 AI 面板（工具栏机器人图标），接入各家大模型实现「描述需求 → 生成/修改代码 → 审查差异 → 接受后写入文件并刷新预览」：

- **服务商**：OpenAI / DeepSeek / Moonshot（Kimi）/ 智谱 GLM / 通义千问 / Anthropic / 自定义（任意 OpenAI 兼容端点，含中转站与自建网关）
- **各服务商独立配置**：每家服务商各自保存接口地址、模型和密钥，切换时互不影响；地址和模型留空即用该服务商的默认值。面板顶部的服务商菜单列出每家当前使用的模型，点一下即可切换
- **BYOK 模式**：API Key 仅保存在本地浏览器，按服务商分别保存、互不共用，请求由浏览器直连所配置的服务商，不经任何中间服务；勾选「记住密钥」保存在 localStorage（关闭标签页后仍在），否则保存在会话存储（刷新仍可用，关闭标签页后清除）
- **流式输出**：SSE 流式渲染，可随时中止；30 秒内未收到响应、或传输开始后 60 秒无新数据会超时提示，长回答不会被截断
- **项目上下文**：提问时自动携带文件清单、`import-map.json` 与现有文件内容（当前打开的文件优先），修改已有文件以现有代码为基础
- **变更审查**：解析回复中「```语言:文件名」形式的代码块，以 diff 卡片逐文件「接受 / 拒绝」，接受后才写入文件，编辑器与预览同步刷新；同一回答已接受的变更可一键「撤销」。文件在 AI 回答后被改动过的卡片会标记「已过期」，接受前需确认覆盖
- **编辑器撤销**：接受变更在编辑器里是独立的一步，`Ctrl+Z` 可撤回，且不影响此前的编辑历史
- **安全边界**：路径穿越 / 非法文件名 / 不支持的文件类型 / 非法 `import-map.json` 的代码块不会写入，并在面板内说明原因
- **关闭 AI**：`excludeTools: ['ai']` 可移除工具栏 AI 按钮与整个面板
- **兼容性**：某服务商浏览器直连受限（CORS）时，将接口地址换为官方中转网关或自建代理即可；其中智谱 GLM 官方接口不允许浏览器直接跨域访问，预设地址需替换为支持跨域的中转网关后才能使用

使用：点击工具栏 AI 图标 → 点击面板顶部的服务商胶囊（或 ⚙ 设置）选择服务商，填入 API Key 与接口地址 / 模型（留空用该服务商的默认值；各家可分别配置）→ 输入需求发送 → 在回复下方的 diff 卡片中逐个「接受」（或「全部接受」）。保留手动敲入代码的全部能力，AI 与手动编辑共存。

## 🌐 外部资源本地化策略

组件内的外部 HTTP 资源分为三类，采用不同策略：

| 类别 | 资源 | 策略 |
| --- | --- | --- |
| 工具链（编辑器能力） | TypeScript 编译器、Sass / Less 编译器、eruda 调试工具 | **已完全本地化**：全部打包进组件产物（按需分块加载——用到对应文件时才下载），离线可用，无 CDN 供应链风险 |
| Solid 编译插件 | babel-preset-solid | **CDN 加载（esm.sh）**：该包与打包后的 Babel 存在结构性冲突无法本地化，按需从 esm.sh 加载 ESM 版 |
| 预览运行时依赖 | import-map.json 中的 vue / arco / antd / element-ui 等框架库 | **保留 CDN（esm.sh），可自由编辑替换**：这是 Playground 的核心机制——预览运行的框架版本由用户通过 `import-map.json` 控制，内置本地包会破坏"用户自选版本"的能力 |
| 任意 npm 包类型提示 | Volar worker 按需从 jsDelivr 拉取 npm 包的 .d.ts（ATA） | **保留远程（渐进增强）**：包集合无法穷举打包；离线 / 被拦截时，从依赖包导入的标识符会标红（编辑与运行不受影响），项目内文件之间的引用不受影响 |

如需完全内网部署：将 import-map.json 中的 CDN 地址替换为你内网镜像（该文件在文件栏可直接编辑），并接受类型提示降级或自建 fs provider。

## 📄 License

[MIT](./LICENSE)
