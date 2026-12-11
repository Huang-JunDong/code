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
- 🚀 **Monaco Editor** - 基于 VS Code 同款编辑器，提供专业的代码编辑体验
- 📱 **响应式布局** - 同时支持桌面端和移动端
- 🎯 **即时预览** - 实时编译运行，所见即所得
- 🎛️ **高度可配置** - 丰富的配置项满足各种场景需求
- 🌙 **主题切换** - 支持亮色/暗色主题
- 🇨🇳 **中文界面** - 编辑器右键菜单 / 查找面板 / hover 提示已中文化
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

## 🔨 使用

### 嵌入页面前置要求（移动端必读）

宿主页面的 `<head>` 中必须包含 viewport 声明，否则手机浏览器会按 ~980px 的
桌面视口排版，组件将始终走桌面布局（不会出现移动端底部菜单 / 代码·预览标签页 /
文件抽屉）：

```html
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
```

移动端下组件会按 `visualViewport` 的实际可视高度**自动铺满可视区**：即使宿主
容器使用 `100vh` 定高（移动浏览器地址栏会压住视口底部一段），底部工具栏也
始终保持在可视区内，无需滚动，底部不会留白。若想刻意留出空隙，可通过
`mobileHeightVh` 配置项或 `?mobileHeightVh=` URL 参数调整占比（10-100，默认
100 即自动铺满，如设 90 为 90vh 效果）。建议宿主容器高度优先使用 `100dvh` 或 `html/body 100%`
链，避免 `100vh`。组件在"移动真机 + 宽视口"时会输出一次 console.warn 提示
viewport 问题。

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

> 💡 `initFiles`（或分享链接）中未提供 `import-map.json` 时，组件会根据 `appType` 自动补充对应模板的默认 import map，保证 `vue` 等裸模块名可以正常解析。

### 错误提示

预览区底部内置错误浮层，实时展示编译错误（`[Compile]`）与运行时错误（`[Runtime]`，通过 `window.onerror` / `unhandledrejection` 捕获），修复代码后浮层自动消失，也可手动关闭。

## ⚙️ 配置项


| 属性           | 类型                     | 默认值  | 说明                       |
| -------------- | ------------------------ | ------- | -------------------------- |
| `showFileBar`  | `boolean`                | `true`  | 是否展示侧文件栏           |
| `showCode`     | `boolean`                | `true`  | 是否展示代码编辑区         |
| `showPreview`  | `boolean`                | `true`  | 是否展示预览区             |
| `showToolbar`  | `boolean`                | `true`  | 是否展示工具栏             |
| `entry`        | `string`                 | -       | 入口文件名，默认第一个文件 |
| `activeFile`   | `string`                 | -       | 初始展示的文件             |
| `initFiles`    | `Record<string, string>` | -       | 初始化文件 map             |
| `appType`      | `AppType`                | -       | 应用类型                   |
| `excludeTools` | `Control[]`              | -       | 工具栏要移除的按钮；含 `'ai'` 时 AI 面板一并移除 |
| `codeSize`     | `number`                 | -       | 代码字号                   |
| `vueVersion`   | `2                       | 3`      | `3`                        |
| `theme`        | `'light'                 | 'dark'` | `'light'`                  |
| `openConsole`  | `boolean`                | `false` | 是否默认打开控制台         |
| `showEruda`    | `boolean`                | `false` | 是否展示 Eruda 调试工具    |
| `sandbox`      | `boolean`                | `true`  | 预览沙箱隔离（opaque origin）。设为 `false` 时用户代码与宿主同源（可用持久化存储，但用户代码可访问宿主 DOM/Cookie，慎用） |
| `document`     | `string`                 | -       | 文档链接地址               |
| `github`       | `string`                 | -       | GitHub 地址                |
| `mobileHeightVh` | `number`               | `100`   | 移动端高度占可视视口的百分比（10-100），默认自动铺满真实可视高度（避免地址栏压住底部工具栏）；设 90 等值可在底部留出空隙，也可通过 URL 参数调节 |

## 📣 事件

| 事件名 | 参数 | 说明 |
|------|------|------|
| `code-change` | `EditorExportFile[]` | 编辑器内容变化时触发，实时导出全部文件代码 |
| `ready` | - | 预览首次渲染完成时触发 |
| `error` | `Error[]` | 编译 / 运行错误发生时触发（含堆栈） |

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

## �️ 生产环境构建（通用）

`online-editor` 内部依赖 Monaco 等能力，会用到 Web Worker。在某些静态部署场景（相对路径、非根路径、CDN/反向代理等）下，构建产物里的 Worker chunk 地址可能解析不符合预期，导致 Worker 404 或无法启动。

下面提供一个通用的“构建后补丁”方案：在打包完成后遍历产物，把特定形式的 `new Worker(new URL(..., import.meta.url))` 改写成 `Blob + importScripts(...)`，让 Worker 使用 `location.href` 来解析并加载对应的 worker chunk。

### 1）新增构建后脚本（示例）

把下面脚本放到你的项目里（例如 `scripts/patch-workers.cjs`），然后在 build 后执行它即可：

```js
const fs = require('fs');
const path = require('path');

const distDir = process.argv[2]
  ? path.resolve(process.cwd(), process.argv[2])
  : path.resolve(process.cwd(), 'dist');

function replaceWorkerUrls(filePath) {
  const data = fs.readFileSync(filePath, 'utf8');
  const workerPattern =
    /new Worker\(""\+new URL\(""\+new URL\("([^"]+\.js)",import\.meta\.url\)\.href,self\.location\)\.href\)/g;

  const newData = data.replace(workerPattern, (match, workerPath) => {
    return `new Worker(URL.createObjectURL(new Blob([\`importScripts("\${new URL("${workerPath}",location.href).href}")\`],{type:"text/javascript"})))`;
  });

  if (newData !== data) fs.writeFileSync(filePath, newData, 'utf8');
}

function traverseDirectory(dir) {
  const files = fs.readdirSync(dir);
  for (const file of files) {
    const filePath = path.join(dir, file);
    const stat = fs.statSync(filePath);
    if (stat.isDirectory()) traverseDirectory(filePath);
    else if (file.endsWith('.js')) replaceWorkerUrls(filePath);
  }
}

traverseDirectory(distDir);
```

### 2）在构建流程里执行

```json
{
  "scripts": {
    "build": "vite build && node ./scripts/patch-workers.cjs dist"
  }
}
```

如果你的产物目录不是 `dist`，把最后的参数改成对应目录名即可。

## 🤖 AI 助手

内置 AI 面板（工具栏机器人图标），接入各家大模型实现「描述需求 → 生成/修改代码 → 审查差异 → 接受后写入文件并刷新预览」：

- **服务商**：OpenAI / DeepSeek / Moonshot（Kimi）/ 智谱 GLM / 通义千问 / Anthropic / 自定义（任意 OpenAI 兼容端点，含中转站与自建网关）
- **BYOK 模式**：API Key 仅保存在本地浏览器 localStorage，按服务商分别保存、互不共用，请求由浏览器直连所配置的服务商，不经任何中间服务；关闭「记住密钥」则密钥仅保留在当前标签页的会话存储中（刷新仍可用，关闭标签页后清除）
- **流式输出**：SSE 流式渲染，可随时中止；30 秒内未收到响应、或传输开始后 60 秒无新数据会超时提示，长回答不会被截断
- **项目上下文**：提问时自动携带文件清单、`import-map.json` 与现有文件内容（当前打开的文件优先），修改已有文件以现有代码为基础
- **变更审查**：解析回复中「```语言:文件名」形式的代码块，以 diff 卡片逐文件「接受 / 拒绝」，接受后才写入文件，编辑器与预览同步刷新；同一回答已接受的变更可一键「撤销」。文件在 AI 回答后被改动过的卡片会标记「已过期」，接受前需确认覆盖
- **编辑器撤销**：接受变更在编辑器里是独立的一步，`Ctrl+Z` 可撤回，且不影响此前的编辑历史
- **安全边界**：路径穿越 / 非法文件名 / 不支持的文件类型 / 非法 `import-map.json` 的代码块不会写入，并在面板内说明原因
- **关闭 AI**：`excludeTools: ['ai']` 可移除工具栏 AI 按钮与整个面板
- **兼容性**：某服务商浏览器直连受限（CORS）时，将接口地址换为官方中转网关或自建代理即可；其中智谱 GLM 官方接口不允许浏览器直接跨域访问，预设地址需替换为支持跨域的中转网关后才能使用

使用：点击工具栏 AI 图标 → ⚙ 设置 填入服务商 / 接口地址 / API Key / 模型 → 输入需求发送 → 在回复下方的 diff 卡片中逐个「接受」（或「全部接受」）。保留手动敲入代码的全部能力，AI 与手动编辑共存。

## 🌐 外部资源本地化策略

组件内的外部 HTTP 资源分为三类，采用不同策略：

| 类别 | 资源 | 策略 |
| --- | --- | --- |
| 工具链（编辑器能力） | TypeScript 编译器、Svelte 编译器、eruda 调试工具 | **已完全本地化**：全部打包进组件产物（按需分块加载），离线可用，无 CDN 供应链风险 |
| Solid 编译插件 | babel-preset-solid | **CDN 加载（esm.sh）**：该包与打包后的 Babel 存在结构性冲突无法本地化，按需从 esm.sh 加载 ESM 版 |
| 预览运行时依赖 | import-map.json 中的 vue / arco / antd / element-ui 等框架库 | **保留 CDN（esm.sh），可自由编辑替换**：这是 Playground 的核心机制——预览运行的框架版本由用户通过 `import-map.json` 控制，内置本地包会破坏"用户自选版本"的能力 |
| 任意 npm 包类型提示 | Volar worker 按需从 jsDelivr 拉取 npm 包的 .d.ts（ATA） | **保留远程（渐进增强）**：包集合无法穷举打包；离线/被拦截时静默降级为无类型提示，不影响编辑与运行 |

如需完全内网部署：将 import-map.json 中的 CDN 地址替换为你内网镜像（该文件在文件栏可直接编辑），并接受类型提示降级或自建 fs provider。

## 📄 License

[MIT](./LICENSE)
