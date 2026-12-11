# Changelog

本项目遵循 [Semantic Versioning](https://semver.org/)，历史版本为手动发布（无变更记录）。自 1.2.0 起补充变更说明。

## [1.4.0] - 2026-12-11

### 变更

- **移除编辑器内悬浮工具条**：鼠标悬停编辑器时右上角弹出的"格式化 / 复制"毛玻璃胶囊（及其悬浮文字提示）整体移除，编辑区更简洁。顶部工具栏的复制按钮不变；格式化仍可用 Monaco 自带快捷键 `Shift+Alt+F` 与右键菜单"格式化文档"
- **`Control` 类型移除 `'format'`**：该选项原本只控制上述编辑器悬浮条里的格式化按钮，随悬浮条一并移除。此前传入 `'format'` 的宿主项目升级后为**类型错误**（运行时无影响，URL 参数 / JS 传入会被忽略），删除该项即可

## [1.3.3] - 2026-12-08

### 变更

- **预览运行时源回滚至 esm.sh**：1.3.2 曾将模板 import-map 迁移至 jsDelivr 国内镜像，验证中发现镜像边缘缓存的依赖解析代际不一致（react-dom/client 曾分别解析为 react 19.3.1 / 19.3.0）导致 react 模板间歇性"双 React 实例"（#527）。现整体回滚至 esm.sh 原始源，恢复确定性；类型获取（ATA）同步回滚
- 说明：esm.sh 在部分大陆网络环境下不可达，该环境下各模板预览将无法加载框架依赖（import-map.json 可自行编辑替换为可达镜像）

## [1.3.2] - 2026-12-08

### 修复

- **右键菜单**：首次显示中文、再次显示英文，且菜单与编辑器背景无法区分——monaco 0.58 默认将右键菜单挂入 shadow DOM，翻译层与主题变量均无法作用于其内部；现关闭 shadow DOM 使菜单回到普通文档流（`useShadowDOM: false`），并补齐主题的 `menu.border` / `widget.shadow` 配色
- **App.vue 嵌入段语法高亮**：`<style lang="less">` 等嵌入段整段无高亮——monaco-volar 内置语法仅 5 种，vue 语法嵌入的 less/scss/sass/postcss/jsx/tsx 等子作用域查表落空；现本地化 TextMate 语法数据并补全全部缺失子作用域映射
- **移动端点重命名/删除自动收起文件抽屉**：操作按钮点击冒泡到文件行触发"切换文件"；已阻断冒泡
- **移动端文件重命名/删除按钮不可见**：原仅鼠标悬停显示，触屏设备无法使用；现触屏下常显
- **文件列表图标变形**：svelte.svg viewBox 非方形被强制裁切；已修正为正方形居中并改等比缩放
- **暗色主题下对话框白底**：背景色硬编码未走主题变量；已改为主题令牌并升级圆角 / 阴影 / 遮罩
- **移动端底部工具栏被手势条遮挡**：补 `env(safe-area-inset-bottom)` 安全区留白
- **移动端高度与浏览器实际可视区不符**：组件现按 `visualViewport` 真实可视高度自动约束（默认铺满可视区，底部不再留白/被地址栏压住）

### 变更

- **预览运行时 CDN 迁移**：全部模板 import-map 从 esm.sh 迁移至国内可达的 jsDelivr 镜像（cdn.jsdmirror.com），并按包内依赖解析做版本对齐（vue 3.5.44 / vue 2.7.14 / react 19.3.1 单实例）；react-dom/client、solid-js/web、store、html 等子路径补显式映射。已知限制：svelte 模板与 antd-style 仍依赖 esm.sh（受限网络下不可用）
- **编辑器类型提示（ATA）源迁移**：npm 类型获取从 jsDelivr 全域名改写至国内可达源（文件走 jsdmirror、包元数据走 npmmirror），受限网络下不再刷屏 `data.jsdelivr.com` 连接错误
- **复制代码反馈与复制链接统一**：均为顶部提示条（"已将代码复制至剪切板"），按钮不再变形
- **eruda 控制台默认高度** 80% → 40%，预览区拿回主视角
- **全站 UI 升级**：工具栏 40px、全套细线条图标重绘、设置菜单 / 文件列表 / 对话框 / 加载态 / 报错浮层视觉统一、编辑器角落工具改毛玻璃胶囊、官网模板选择器改 SVG 品牌徽标
- **移动端选项卡对齐**：模板选择器与标签行同高居中

### 新增

- **`mobileHeightVh` 配置项**（props / URL 参数，10–100）：移动端高度占可视视口百分比，默认 100（自动铺满真实可视高度）
- 宿主页面缺少 viewport 声明时（移动真机 + 宽视口）输出一次性 console.warn 引导修复

### 回滚说明（2026-12-08）

- 1.3.2 曾将模板 import-map 与类型获取（ATA）源迁移至 jsDelivr 国内镜像，验证中发现镜像边缘缓存的依赖解析代际不一致会导致 react 模板间歇性"双 React 实例"（#527）；发布后已按用户要求**在源码中整体回滚至 esm.sh**（commit 0fad29a）。npm 上已发布的 1.3.2 包仍为镜像版，该回滚将随下个版本发布；受限网络下各模板预览依赖 esm.sh，不可达时预览无法运行
- 1.3.1 发布包因 npm 入队处理丢失未实际上架（tarball 404），内容与 1.3.2 一致，可忽略

## [1.3.0] - 2026-12-06

> 与 [1.2.4] 为同一份代码（1.2.4 发布后因镜像同步与版本策略调整，正式版本以 1.3.0 提供），内容如下。

### 修复（编译→预览链路"形式覆盖"缺口，以 `src` 引用排查为线索的全链路同类问题）
- 动态 `import('./x')` 的目标模块此前不进打包产物，运行时懒加载拿到 undefined 直接崩溃；现目标文件被递归编译并归一化为真实模块 key（含无扩展名 / `../` / `/` 开头形式）
- `import data from './data.json'`、`import logo from './logo.svg'` 此前静默得到空对象：新增 JSON 编译插件（编译为 `export default` 数据模块，语法错误进入错误浮层）与 SVG 资产插件（编译为 data URL 字符串；`import-map.json` 不作为数据模块）
- `../` 上级目录与 `/` 开头的绝对路径导入此前不被解析（仅支持 `./` 前缀），现统一由 `resolveImportPath` 基于 importer 目录归一化（`./x`、`../x`、`/src/x`、无扩展名自动补全）
- 入口 HTML 的 `<script type="module" src>` 引用支持 `/src/main.ts` 绝对路径写法（此前仅 `./` 前缀，vite 项目习惯写法被静默移除）
- 入口 HTML 的本地 `<link rel="stylesheet" href="./style.css">` 此前原样保留导致样式在 srcdoc 中静默丢失，现递归编译后内联收集
- 入口 HTML 的经典 `<script src="./x.js">` 此前原样保留导致静默失败，现读编译产物内联到原位置（保持经典脚本语义）
- 远端 CDN 资源（`https:`、协议相对 `//`、`data:`/`blob:`）的 script/link/module src 一律保留原样交给浏览器加载；顺带修复空内容匹配的正则会把远端 `<script type="module" src>` 整体吞掉的问题

### 清理
- 移除调试阶段遗留的内部观测日志（1.2.3 产物中含 [rl]/[dv]/[sb] 等调试输出）
- 移除已完成使命的一次性模板脚本 `scripts/add-envdts*.cjs`（env.d.ts 内容已固化进模板源码）

## [1.2.4] - 2026-12-06

> 过渡版本：与 1.3.0 同代码，npm 已发布但镜像同步受限，请直接使用 1.3.0。

## [1.2.3] - 2026-12-06

### 修复
- 修复预览入口 HTML 使用 `<script type="module" src="./xxx">` 引用形式时模块被静默丢弃的问题：分享链接 / 无模板项目中该写法导致预览空白、控制台无调试信息、页面结构不可见（processHtmlFile 此前仅处理内联 content 形式；src 引用现被递归编译并内联，产物按依赖顺序前置）

## [1.2.2] - 2026-12-06

### 修复
- 修复全局样式表（polish.less）中误用 Vue scoped 专用语法  导致编辑器悬浮工具条图标样式整段失效的问题（该文件非 scoped 上下文， 不会被转换，浏览器直接忽略整条规则；发布后由下游构建的 lightningcss 警告暴露）

## [1.2.0] - 2026-12-06

### 安全

- 预览 iframe 改为 srcdoc 渲染并默认启用 `sandbox` 隔离（opaque origin，可通过 `sandbox: false` 选项关闭），用户代码不再与宿主页面同源，无法访问宿主 DOM / Cookie / Storage，也无法劫持顶层窗口
- opaque origin 下的 `localStorage` / `sessionStorage` / `document.cookie` 提供内存垫片，用户代码调用不会抛 SecurityError
- 移除运行时从第三方 CDN（jsdmirror / esm.sh / unpkg）拉取并 eval 代码的供应链风险：TypeScript / Svelte 编译器、babel-preset-solid、eruda 全部本地打包

### 新增
- 新增 AI 助手面板：接入 OpenAI / DeepSeek / Moonshot / 智谱 GLM / 通义千问 / Anthropic / 自定义（OpenAI 兼容）等大模型服务
  - BYOK 模式（密钥仅存本地浏览器）、SSE 流式输出、可中止
  - 解析回复中的「```语言:文件名」代码块写入项目文件（拒绝路径穿越），编辑器与预览自动刷新
  - 手动编辑与 AI 接入共存，底层编译/预览架构不变

- 新增 `ready` 事件：预览首次渲染完成时触发
- 新增 `error` 事件：编译 / 运行错误发生时触发，参数为 `Error[]`
- 新增 `sandbox` 选项（默认 `true`）
- 新增 Vitest 单元测试与 GitHub Actions CI

### 修复

- 修复 `excludeTools` 配置 `'format'` 不生效的问题（编辑器悬浮工具条现遵循该配置）
- 修复剪贴板写入失败（非 HTTPS 环境 / 权限拒绝）时静默无提示的问题
- 修复对话框 `title` / `content` 直接拼接 innerHTML 导致的 DOM XSS（文件名含 HTML 时可注入宿主页面）
- 修复新建文件无扩展名 / 非法字符时无法被引用且报错晦涩的问题
- 修复 hookable 6 升级后 `compile-module` 产物丢失、transform 错误被丢弃的问题
- 修复每次按键新增浏览器历史记录导致后退键失效的问题
- 修复刷新预览时用户代码副作用（定时器 / 监听器 / 应用实例）残留导致越用越卡的问题
- 修复模块执行抛错或使用顶层 await 时预览永久 Loading 的问题（8s 超时兜底）
- 修复编译失败后预览静默沿用上一次成功产物的问题
- 修复 `initFiles` / 分享链接缺少 `import-map.json` 时预览崩溃的问题（现按 appType 自动补默认 import map）

- 新增 Monaco 内置 UI 中文化（右键菜单 / 查找面板 / hover 附加操作；Monaco 官方不支持运行时 i18n，实现零依赖 DOM 翻译层）
- 新增 hover 类型提示全链路：vue3 createApp/mount、react createRoot、solid render、vue2 Vue.use 均显示完整函数签名
- 新增模板资产声明 env.d.ts（*.vue/*.tsx/*.svelte/*.css 资产模块声明，覆盖 vue3/vue2/react/solid/svelte/ts/javascript）
- 新增 Playwright 全量验证体系（10 套件 / 112+ 用例：模板控制台零报错、逐文件诊断、hover、负向边界、移动端、AI 面板）
- 修复编辑器模块类诊断 TS2307 全链路失效（7 项根因：内置 ts 模式诊断冲突、Windows fsPath 路径污染、ATA 到达后 program 不重建、相对源文件 fileExists 缺失、类型链渐进拉取、模板协议相对 URL 沙箱失效、纯 ts/js 项目语言服务被清空）
- 修复 vue3 模板 arco 版本提示缺失（esm.sh 无版本 URL）导致的 ATA 窗口期/离线 2307
- 修复 @volar/monaco requestId 冲突导致并发诊断随机返回空的问题
- 修复 activateMarkers/doAutoInsertion 对已销毁 model 访问导致的 "Model is disposed!" 未捕获异常
- 修复 monaco 0.58 worker TDZ 契约（start 回调内禁同步 getMirrorModels）导致 worker 启动崩溃
- 变更 AI 供应商模型列表现代化（对照 2026-12 官方 API：gpt-5/deepseek-v4-pro/kimi-k2/glm-4.6/qwen3.7-max/claude-opus-5-5 等；DeepSeek 旧别名已停用）
- 变更 AI 面板示例芯片现代化；已下线旧模型自动迁移到各供应商当前默认

### 变更

- 全量升级依赖：monaco-editor 0.41→0.58、@volar/* 1.x→2.4、@vue/language-service 1.8→3.4、vite 5→8（rolldown）、eslint 8→10（flat config）、typescript 5.6→6.0、@babel/standalone 7→8 等
- 工具链 CDN 资源（jsdmirror / esm.sh / unpkg）本地化打包，剩余远程访问仅为 import-map 运行时依赖与 npm 类型获取（ATA），详见 README「外部资源本地化策略」
- 构建引擎切换为 rolldown：构建 56s → ~10s，主 chunk 16.8MB → 10.2MB
- 预览错误浮层展示 `[Compile]` / `[Runtime]` 分类与堆栈信息
