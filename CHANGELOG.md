# Changelog

本项目遵循 [Semantic Versioning](https://semver.org/)，历史版本为手动发布（无变更记录）。自 1.2.0 起补充变更说明。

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
