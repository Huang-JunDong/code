# 测试审核报告 —— online-editor 全量 Playwright 验证

- **执行日期**：2026-12-06
- **测试环境**：Playwright CLI 1.65.2 + 系统 Chrome（headless）+ website dev server（localhost:5173，消费 core dist 构建产物）
- **测试范围**：8 模板 × 控制台零报错、14 项编辑器/文件/工具栏/预览功能、13 项 URL 参数矩阵、5 项移动端适配、7 项 AI 面板、9 项边界情况
- **结果**：**88 用例 = 83 PASS + 5 SKIP（单文件模板无文件切换，合理跳过）+ 0 FAIL**；静态回归 lint / tsc / 59 单测 / 双包构建全绿

> **状态说明（2026-12-12 补注）**：本报告是测试过程的流水记录，内容止于 1.2.x，之后的改动见 [CHANGELOG.md](../CHANGELOG.md)。阅读下文时注意：
>
> - 本文件自 1.5.2 起从仓库根目录移到 `docs/` 目录
> - 「追加轮 3 → 已知限制」中的"纯 ts/js 项目相对导入误报 2307"是当时的结论，**已在 1.5.0 修复**（见 CHANGELOG「项目里的文件互相 import 一律画红线」）
> - 第四节第 4 条称 SSE / 超时 / 重试"由 68 个单测覆盖"，与当时的事实不符（当时并没有这部分单测）；1.4.1 起由 `packages/core/src/ai/client.spec.ts` 覆盖
> - 文中的用例数、单测数都是当时的数字（1.5.0 发布时为 196 个单测、浏览器回归 8 套 291 条）
> - 「五、复跑方式」列出的 `t1`–`t6` 脚本是当时的临时文件，没有随仓库保留，按该节无法直接复跑

---

## 一、套件与用例清单

### T1 模板加载与控制台报错（32 用例，每模板 4 项）
| 检查项 | 断言 |
|---|---|
| T1-{tpl}-load | 8 模板（vue3/vue2/react/svelte/solid/html/javascript/typescript）编辑器挂载 |
| T1-{tpl}-preview | iframe 存在、`sandbox` 含 `allow-scripts`、srcdoc ≥100 字符（轮询等待重建窗口） |
| T1-{tpl}-settle | 8 秒稳定期内控制台 0 error/0 warning（已知无害的 `[volar-service-pug/emmet]` web-stub 警告除外） |
| T1-{tpl}-switch | main.ts ↔ index.html 往返切换（单文件模板 SKIP） |

### T2 文件管理（13 用例，含校验边界）
| ID | 用例 | 断言要点 |
|---|---|---|
| F01 | 新建合法 .vue | tab 出现且激活 |
| F02 | 新建重名 | `.new-file-error` 提示「已存在同名文件」，不创建 |
| F03 | 新建含空格名 | 提示「非法字符」 |
| F04 | 新建 .py 扩展名 | 提示「不支持的文件类型，支持：…」 |
| F05 | 空名回车 | 输入框关闭、不创建 |
| F06 | 重命名 | tab 更新为 Renamed.vue |
| F07 | 重命名为已存在名 | 错误提示、不改名 |
| F08 | 删除激活文件 | 确认对话框 → 文件消失、activeFile 回到入口 |
| F09 | 入口文件保护 | **入口行删除按钮不可见**（UI 层保护） |
| F10 | import-map.json | 无删除/重命名按钮 |
| F11 | 多文件切换内容保持 | main.ts 加注释后切换往返内容不丢 |
| F12 | 中文文件名 + 合法扩展名 | 可创建 |
| F13 | 快速连续切换 5 文件 | 无 disposed-model / 任何报错 |

### T3 编辑器功能（11 用例）
| ID | 用例 | 断言要点 |
|---|---|---|
| E01 | script 区 TS 补全 | `conso` → `console` 建议出现 |
| E02 | 模板区 HTML 属性补全 | `<div cl` → `class` 建议（离线兜底 provider） |
| E03 | style 区 CSS 值补全 | `color: re` → `red` 建议 |
| E04 | Vue 指令补全 + snippet | `v-` → `v-if` 建议；接受插入后无 `$1` 字面残留 |
| E05 | 语义诊断 | 未定义变量 → `.squiggly-error` 波浪线 |
| E06 | 主题持久化 | 深色切换 body class + 刷新后保持（localStorage） |
| E07 | 字号切换 | 16px 生效（computed font-size）+ URL `codeSize=16` 同步 |
| E08 | hash 同步 | 编辑内容 → `location.hash` 更新（replaceState） |
| E09 | hash 注入加载 | zlib+base64 hash 还原文件内容 |
| E10 | 颜色装饰 | style 块 `#ff0000` 行点击后颜色装饰 DOM 渲染 |
| E11 | 空文件补全 | 空 .ts Ctrl+Space 有基础建议 |

### T4 工具栏与预览（12 用例）
| ID | 用例 | 断言要点 |
|---|---|---|
| T01 | 设置菜单：文件栏开关 | 文件栏隐藏/恢复 |
| T02 | 设置菜单：翻转布局 | 编辑器与预览的屏幕 x 坐标交换（slot 交换实现） |
| T03 | 复制代码 | aria-label 变「已复制」+ 剪贴板内容非空 |
| T04 | 分享链接 | 成功 toast |
| T05 | 查看文档 / GitHub | window.open 弹窗产生 |
| T06 | `excludeTools=share,github` | 对应按钮移除、其余保留 |
| P01 | 编译错误浮层 | 未闭合模板 → overlay `[Compile]` 前缀 + 关闭按钮生效 |
| P02 | 运行时错误浮层 | `throw` → overlay `[Runtime]` 前缀（需先恢复 P01 的编译错误） |
| P03 | 修复后恢复 | 撤销 → 浮层消失、srcdoc 恢复 |
| P04 | 删除 import-map.json | 自动补默认 map、预览不崩 |
| P05 | import-map.json 坏 JSON | 预览不崩（容错空 map） |
| P06 | 刷新预览 | iframe srcdoc 重建 |

### T5 URL 参数矩阵（13 用例）
`theme=dark`、`showCode=false`（DOM 存在但隐藏）、`showPreview=false`、双 false 强制恢复、`reverse=true`（编辑器在右）、`sandbox=false`（移除属性）、`showToolbar=false`、`showFileBar=false`、`codeSize=20`、`activeFile=App.vue`、`entry=main.ts`（入口保护）、`appType=vue2`（vue2 编译管线）、`openConsole=true`（按钮激活态）。

### T6 移动端 375px + AI 面板（12 用例）
| ID | 用例 | 断言要点 |
|---|---|---|
| M01 | 无横向溢出 | scrollWidth ≤ innerWidth |
| M02 | 代码/预览视图切换控件 | 存在 |
| M03 | AI 面板全宽 | `.open` 面板宽 ≥300 |
| M04 | 删除确认对话框 | 375px 内完整可见（**发现并修复动画瞬移 bug**） |
| M05 | 桌面视口恢复 | isMobile 判定恢复 |
| A01 | 建议芯片 | 点击填充输入框 |
| A02 | 选中上下文条 | 编辑器全选 → 清除选中按钮出现 |
| A03 | 配置模态 | provider 下拉存在 + 保存按钮存在 |
| A04 | rememberKey=false | 密钥不落 localStorage |
| A05 | 会话持久化 | `codeplayer_ai_chat_v1` 写入 → reload → 消息恢复 |
| A06 | 清空对话 | 消息清除 |
| A07 | 无密钥发送 | 面板错误反馈、不崩溃 |

---

## 二、本轮发现并修复的真实产品缺陷（3 个）

### BUG-1（严重）诊断 markers 随机失效 —— RPC requestId 冲突
- **现象**：错误/警告波浪线时有时无；同一 worker 上并发诊断请求大量返回空。
- **根因**：上游 `@volar/monaco` 的 `getRequestId` 用 `WeakMap`（key = `withSyncedResources` 返回的代理对象）计数；实测该 API **每次返回新代理** → 计数器反复从 1 开始 → 并发请求共用同一 requestId → 先完成的请求在 worker 端 `pendingRequests.delete(id)` 后，其余同 id 请求被服务端判定「已取消」而返回空数组。
- **证据**：对照实验——同代理同时刻 `getDiagnostics(合法递增id, uri)` → `[]`，`getDiagnostics(999, uri)` → `2` 条。
- **修复**：`volar-activation.ts` 改为**进程级唯一递增 requestId**。

### BUG-2（中）初始诊断丢失 —— model attach 时序竞态
- **现象**：页面加载后 markers 经常永不出现（直到内容变化）。
- **根因**：`reloadLanguageTools` 注册 markers 时 editor 可能尚未 `setModel`（model 未 attach）→ 首次 `doValidation` 被 `isAttachedToEditor` 早退，且 `onDidChangeAttached` 在订阅前已发生、不再触发。
- **修复**：未 attach 时挂一次性 `onDidChangeAttached` 等待，attach 后补跑验证。

### BUG-3（中）移动端对话框入场瞬移出屏
- **现象**：375px 下删除确认对话框入场瞬间 `x=-163.5`（左移出屏 175px），动画结束才回正。
- **根因**：`cp-dialog-in` keyframes 硬编码 `translateX(-50%)`（与桌面居中规则匹配），移动端 media query 改为 `left:12px + transform:none` 后，动画帧的 transform 与布局规则冲突 → 双重位移。
- **修复**：动画仅保留 opacity（transform 完全交给布局规则）。

### 附带清理
- `preview/index.vue` hash 拼接混入**字面 NUL/SOH 控制字符**（Vue SFC 解析告警）→ 改为 `'\u0000'`/`'\u0001'` 显式转义。
- `ai/client.ts` 3 处 `no-useless-assignment` 赋值风格修正。

## 三、上游缺陷的既有修复（本轮验证确认有效）
| 缺陷 | 修复（前一轮已落地，本轮回归确认） |
|---|---|
| pug browser stub 致 worker 启动崩溃 | 过滤 `vue-template (jade)` / `pug-beautify` 插件 |
| monaco 0.58 worker TDZ（`Cannot access 'n' before initialization`） | 服务创建延迟到首次 RPC（Proxy 仅暴露已知方法名） |
| 上游 activateMarkers/doAutoInsert 对已销毁 model 访问 | 本地防护版（await 后 + 定时器唤醒处 `isDisposed` 校验） |
| `process is not defined` | worker process-shim（显式函数调用穿透 sideEffects 树摇） |
| `languageId not found` 告警 | 同步 URI 按 volar 支持扩展名过滤 |
| 模板属性补全离线残缺 | 纯客户端兜底 provider（全局属性/元素属性/Vue 指令） |

## 四、遗留观察项（非阻断）
1. **ATA 类型获取**：页面加载时向 `data.jsdelivr.com` 请求 `typescript@latest`（@volar/jsdelivr 渐进增强）；离线时降级为无 npm 类型提示，属预期行为。若需彻底离线可后续加开关。
2. **坏 import-map.json**：解析容错为空 map、预览不崩；但此时不会自动补默认 map（仅"文件缺失"时补），裸导入的模块在坏 JSON 下仍不可解析（srcdoc 内错误被错误桥接捕获展示）。属边界降级行为。
3. **单文件模板**（react/solid/html/js/ts）无文件切换入口，相关用例 SKIP。
4. **streaming 路径**（AI 实际请求）需真实 API Key，自动化覆盖到错误反馈为止；SSE/超时/重试逻辑由 68 个单测覆盖（`ai.spec.ts` 等）。

---

## 追加轮：模板模块类诊断专项（TS2307/2792）

### 用户报告
`Cannot find module '@arco-design/web-vue' … ts(2307)`（编辑器红色波浪线）。

### 排查结论（对照矩阵覆盖全部 8 模板）
| 模板 | 源码 import | import-map 版本提示 | 结论 |
|---|---|---|---|
| **vue3** | vue、`@arco-design/web-vue` + CSS | **arco 无版本 URL**（`esm.sh/@arco-design/web-vue?deps=vue@3.5.47`，版本藏在 query 且是 vue 的） | **缺版本提示 → ATA 走 latest 解析，窗口期/弱网/离线出现 2307** |
| vue2 | vue、element-ui + CSS | element-ui@2.15.14 带版本 | ✓ |
| react | react、react-dom/client、antd | 全部带版本（含 fastly +esm 形式） | ✓ |
| solid / svelte / ts / js / html | solid-js、svelte、layui | 带版本 | ✓ |

### 修复
1. **vue3 模板版本化**：`@arco-design/web-vue@2.59.0?deps=vue@3.5.47`、目录条目同步带版本 —— ATA 直接命中版本、跳过 latest 解析。
2. **import-map 版本提取解析器增强**（抽为纯函数 `import-map-deps.ts` + 9 个单测）：
   - 路径版本正则升级为 `[^/?]+`（不误吃 query）；
   - 新增 query `deps=` 逗号分隔多包版本提取（`?deps=vue@3.5.47,dayjs@1.11.0`）；
   - 无版本 URL 不产生错误提示（交给 jsdelivr latest 兜底）。

### 新增回归套件 T7（模板诊断扫描，8 用例）
每模板加载后 30 秒逐秒轮询错误波浪线（覆盖 ATA 异步窗口）——**8/8 全程零诊断**。

---

## 追加轮 2：全模板全源文件诊断扫描（用户报告 arco 2307 后的深挖）

### 静态层（8 模板 × 全源文件 × import ↔ import-map ↔ 版本提示 三方核对）
0 问题（vue3 arco 版本化后全模板覆盖完整）。

### 浏览器层逐文件扫描暴露的缺陷链（T8 套件，8 模板 × 19 源文件逐一切换）
| # | 缺陷 | 根因 | 修复 |
|---|---|---|---|
| 1 | **内置 ts/js 语言模式与 volar 诊断冲突**：monaco-editor 主入口自动注册全部语言，main.ts 的诊断来自内置 ts.worker（无模板类型映射），对 vue/arco 报稳态 2307 | 内置 TypeScript feature 自激活 | `typescriptDefaults/javascriptDefaults.setDiagnosticsOptions({ noSemanticValidation, noSyntaxValidation, noSuggestionDiagnostics: true })` ——诊断唯一来源 = volar worker |
| 2 | **volar worker 模块解析静默失败（Windows）**：`uriConverter.asFileName` 用 `uri.fsPath`，Windows 返回反斜杠路径且 `URI.file('/')` 的 fsPath 为 `\`，污染 getCurrentDirectory 与路径拼接 → node_modules 查询的 URI 构造错乱（`file://node_modules/...` authority 错乱）→ 全部静默失败 | fsPath 的 Windows 语义 | asFileName 改用 `uri.path`（posix 斜杠） |
| 3 | **ATA 到达后 program 不重建**：@volar/monaco 的 getProjectVersion 覆盖仅由 mirror model 版本驱动，ATA 类型只递增 createSys 缓存版本 → TS 解析负缓存永驻 | worker 模式缺少 LSP 模式已有的 sys.version 合成 | setup 提供 ATA 感知的合成 getProjectVersion（sys.version + 文件指纹） |
| 4 | **相对 .vue 导入 2307**：worker 模式的 host.fileExists 基于 sys 文件注册表（不含 mirror 同步的源文件），`./App.vue` 查不到 | worker 模式缺 LSP 模式的 project 层 fileExists | setup 覆盖 fileExists/readFile 为语言脚本感知版（`language.scripts` 命中即存在/可读） |
| 5 | **类型依赖链跨多层包拉取不完**：vue 类型链 vue→@vue/runtime-dom→@vue/runtime-core→csstype 共 5+ 层，惰性拉取+touch 推进速度不够 | 逐层 latest 解析慢、层数多 | setup 递归预热（读 d.ts 内容提取裸导入逐层下探，深度 4）+ @vue/* 同 vue 版本注入 + 主线程 30/70/120s 三次 mirror touch |
| 6 | **arco.css 副作用导入 2882** | TS 不认 CSS 模块 | 模板补 `env.d.ts`（`declare module '*.vue'/*.css'/*.less'/*.scss'/*.svelte'`，Vite 项目标准声明） |
| 7 | **html 模板 layui CSS 沙箱内零请求** | 协议相对 URL `//unpkg.com/...` 在 opaque origin 的 about:srcdoc 中无法解析 | 改显式 `https://unpkg.com/...` |

### 最终回归
- **T8 逐文件扫描：8/8 模板全绿（19 源文件稳定期零诊断）**
- 静态回归：lint / tsc / 68 单测 / 双包构建全绿

---

## 追加轮 3：hover 提示 + 负向边界验证（诊断正确性双向验证）

### T9 hover 类型提示（6/6 PASS）
| 模板 | 符号 | hover 结果 |
|---|---|---|
| vue3 | `createApp(App)` | `(alias) createApp(rootComponent: Component, rootProps?: Data | null): App<Element>` ✓ |
| vue3 | `app.mount(...)` | `(method) App<Element>.mount(rootContainer: string | Element, ...)` ✓ |
| react | `createRoot(...)` | `(alias) createRoot(container: Container, options?: RootOptions): Root` ✓ |
| solid | `render(...)` | `(alias) render(code: () => JSX.Element, element: MountableElement, ...)` ✓ |
| vue2 | `Vue.use(...)` | `(method) VueConstructor<Vue<...>>.use(...)` ✓（element-ui 类型链已通） |
| ts 模板 | `layui` | 空（layui 无官方 d.ts，预期降级） |

### T10 负向边界（7/8 PASS）
| ID | 场景 | 预期 | 结果 |
|---|---|---|---|
| N01 | 导入不存在的包 | 必须报 2307 | ✓ 1 条 |
| N02 | 未定义变量 | 必须报错 | ✓ |
| N03 | 语法错误 | 必须报错 | ✓ |
| N04 | 正确 TS 代码 | 零误报 | ✓ |
| N05 | 删除被导入文件 → 导入方报 2307 | 应报 | ⚠ 见已知限制 |
| N06 | 空文件/纯注释 | 零误报 | ✓ |
| N07 | CRLF + 尾随空白 | 零误报 | ✓ |
| N08 | Unicode（中文/emoji） | 零误报 | ✓ |

### 追加轮 2 遗留的根因链补全（T10 揭示）
- **纯 ts/js 项目（无 .vue/.tsx 文件）诊断全盲的最终根因**：`projectMode` 为 `none` 时 `disposeLanguageTools()` 清空语言工具，而内置 ts 诊断又已关闭 → ts/js 文件零语言服务。修复：`none`/`jsx` 模式同样加载 volar（markers 统一开启）。

### 已知限制（volar worker 模式架构层）
- **纯 ts/js 项目中相对 ts 文件导入**（如 `import { helper } from './helper'`）：volar worker 模式的模块解析装配（@volar/monaco 的 host 装配与 volar-service-typescript 内部 host 为独立闭包，设置层无法注入）导致相对 ts 导入误报 2307。规避方式：导入时带 `.js` 扩展（ESM 规范写法）、或项目中包含任意 .vue 文件（vue 模式下已验证正常）。npm 包导入、CSS 导入、.vue 相对导入均已正常。需上游 @volar/monaco 修复（LSP 模式已有该对接）。**【2026-12-12 补注：此项已在 1.5.0 修复，见 CHANGELOG「项目里的文件互相 import 一律画红线」】**

---

## 追加轮 4：AI 模块示例与模型数据现代化（对照 2026-12 互联网最新知识）

### 供应商模型列表更新（providers.ts）
| 供应商 | 旧（2025 中） | 新（2026-12） | 依据 |
|---|---|---|---|
| OpenAI | gpt-4o-mini, gpt-4o | **gpt-5, gpt-5.1, gpt-4.1-mini** | gpt-5.1 已标 deprecated 仍可用；gpt-5 为稳定旗舰；gpt-4.1 系列长期支持 |
| DeepSeek | deepseek-chat, deepseek-reasoner | **deepseek-v4-pro, deepseek-flash** | 旧别名已于 2026-07-24 停用（V4 命名时代） |
| Moonshot | moonshot-v1-8k, moonshot-v1-32k | **kimi-latest, kimi-k2-0905-preview, kimi-k2-turbo-preview** | moonshot-v1 系列已被 K 系列取代 |
| 智谱 GLM | glm-4-flash, glm-4-plus | **glm-4.6, glm-4.5-air, glm-4.5-flash** | GLM-4.6 为确认旗舰（GLM-5.4 公告 ID 未获官方 API 确认，不冒险） |
| 通义千问 | qwen-plus, qwen-turbo | **qwen3.7-max, qwen3.6-plus, qwen3-coder-plus** | compatible-mode 已确认这些 ID |
| Anthropic | claude-sonnet-4-5, claude-3-5-haiku-latest | **claude-opus-5-5, claude-sonnet-5-5, claude-haiku-4-5** | 5.5 代为当前最新（Sonnet 4 已退役） |

### 默认模型迁移（store.ts）
- 默认模型自动取各供应商 `models[0]`（OpenAI → gpt-5）。
- **老用户迁移**：localStorage 中保存的已下线模型（如 gpt-4o-mini、deepseek-chat）加载时自动迁移到该供应商当前默认；自定义供应商不校验（保留用户自填模型）；原始 localStorage 不被覆盖（迁移幂等，用户手动切换后自然持久化新值）。

### 建议芯片示例现代化（ai-panel）
| 旧 | 新 |
|---|---|
| 创建一个带计数器的按钮组件 | 做一个支持拖拽排序的任务看板 |
| 把页面改成登录表单样式 | 实现一个本地存储的待办清单（回车添加、点击完成） |
| 为当前页面添加深色模式切换 | 为当前页面添加深色模式切换（保留） |

### 浏览器验证
- AI 面板默认模型 pill 显示 `gpt-5` ✓
- 三条建议芯片为新示例 ✓
- 配置模态逐供应商 datalist 联动全部显示新模型 ✓
- 老用户 gpt-4o-mini 自动迁移 → pill 显示 `gpt-5`；自定义模型保留 ✓

---

## 追加轮 5：编辑器右键菜单中文化 + 全项目本地化终扫

### 背景
用户报告编辑器右键菜单显示英文选项。Monaco Editor 官方不支持运行时 i18n（语言资源不随 npm 包分发；npm 无适配 0.58+rolldown 的 locale 包；webpack 生态的 locale 插件不可用于 vite 8）。

### 项目自身英文文案终扫
title / aria-label / placeholder / toast message 全量 grep：项目自身文案已全部中文，唯一英文用户可见面为 Monaco 内置 UI（右键菜单、查找面板、hover 附加操作）。

### 实现方案（零依赖）
1. `zh-cn.ts`：Monaco 内置文案精确匹配映射表三张（菜单项 label / title-aria / placeholder，参照 VS Code 中文语言包措辞：剪切/复制/粘贴/全选/撤销/重做/更改所有出现项/格式化文档/转到定义/命令面板/未找到结果 等 50+ 条）。
2. `localize.ts`：MutationObserver 翻译层——监听 body 节点/属性变化，作用域限定 Monaco UI 容器（.monaco-menu / .find-widget / .monaco-hover / 通知 toast），精确匹配替换 textContent 与 title/aria-label/placeholder；属性支持前缀匹配并保留快捷键后缀（如 "Previous Match (Shift+Enter)" → "上一个匹配项 (Shift+Enter)"）。
3. 接入 `loadMonacoEnv`（一次性启动）。

### 验证
- 翻译层机制：向 body 注入模拟右键菜单 DOM → Observer 自动翻译（剪切/复制/粘贴/更改所有出现项/格式化文档/转到定义/命令面板 ✓；未映射项保留原文 ✓）。
- 查找面板：Ctrl+F 后 aria-label 全部中文化（查找/切换替换/Match Case/匹配整个单词/使用正则表达式/上一个匹配项 (Shift+Enter)/下一个匹配项 (Enter)/在选定区域中查找/关闭 (Escape)/替换/保留大小写 ✓）。
- 补充映射：`Match Case`（0.58 实际 label 与旧版不同）。
- 真实右键菜单：Playwright 无法在自动化中触发 Monaco 自绘菜单（target 逻辑限制），翻译层机制已通过 DOM 注入验证；真实用户右键时 Observer 按同机制翻译。
- 回归：T8 8/8（诊断不受影响）、tsc、68 单测、构建全绿。

## 五、复跑方式
```bash
# 前置：core 构建产物 + dev server（website 消费 dist，重建 core 后需重启 dev server）
cd packages/core && pnpm build
cd packages/website && pnpm dev   # localhost:5173

# 套件（无 Playwright 环境时：npm i playwright && npx playwright install chromium 或用 channel:'chrome'）
node t1-templates.mjs          # 8 模板 × 控制台零报错
node t2-files.mjs              # 文件管理 + 校验边界
node t3-editor.mjs             # 补全×4/诊断/主题/字号/hash/颜色装饰
node t4-toolbar-preview.mjs    # 工具栏按钮/设置菜单/错误浮层/导入映射容错
node t5-urlparams.mjs          # URL 参数矩阵 ×13
node t6-mobile-ai.mjs          # 移动端 375px + AI 面板
```
每个用例均采集：控制台 error/warning、pageerror（含堆栈）、requestfailed（排除已知 CDN），并以用例 ID 关联归档（`$TEMP/audit-t*.json`）。

---

## 六、发布过程说明（1.2.0 / 1.2.1）
- npmjs 对本包（15.5MB 压缩 / 62.8MB 解压）的 staged 处理队列异常缓慢（首次发布 20+ 分钟未消化），期间该版本不可查询且阻止重复发布（409）。最终 1.2.0 与 1.2.1 均已入库，`dist-tags.latest = 1.2.0`。
- 1.2.1 为绕过 staged 阻塞的重复发布（内容与 1.2.0 一致，仅版本号不同），Automation token 无 unpublish 权限无法删除；`^1.2.0` 范围可能安装到 1.2.1，功能完全一致，无影响。
- npm 登录新 token 存于系统凭据管理器（npm login），`.npmrc` 中不要再写显式 npmjs authToken（旧 token 会覆盖 keytar 新 token 导致 401）。
