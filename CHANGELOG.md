# Changelog

本项目遵循 [Semantic Versioning](https://semver.org/)，历史版本为手动发布（无变更记录）。自 1.2.0 起补充变更说明。

## [Unreleased]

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

### 变更

- 全量升级依赖：monaco-editor 0.41→0.58、@volar/* 1.x→2.4、@vue/language-service 1.8→3.4、vite 5→8（rolldown）、eslint 8→10（flat config）、typescript 5.6→6.0、@babel/standalone 7→8 等
- 工具链 CDN 资源（jsdmirror / esm.sh / unpkg）本地化打包，剩余远程访问仅为 import-map 运行时依赖与 npm 类型获取（ATA），详见 README「外部资源本地化策略」
- 构建引擎切换为 rolldown：构建 56s → ~10s，主 chunk 16.8MB → 10.2MB
- 预览错误浮层展示 `[Compile]` / `[Runtime]` 分类与堆栈信息
