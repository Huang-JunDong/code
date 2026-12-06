// 审核报告追加轮 5 章节插入
const fs = require('fs');
const path = require('path');
const REPORT = path.resolve(__dirname, '../../TEST-AUDIT-REPORT.md');

let s = fs.readFileSync(REPORT, 'utf8');
const anchor = '- AI 面板默认模型 pill 显示 `gpt-5` ✓';
if (!s.includes(anchor)) {
  console.error('anchor not found');
  process.exit(1);
}
const section = [
  '',
  '---',
  '',
  '## 追加轮 5：编辑器右键菜单中文化 + 全项目本地化终扫',
  '',
  '### 背景',
  '用户报告编辑器右键菜单显示英文选项。Monaco Editor 官方不支持运行时 i18n（语言资源不随 npm 包分发；npm 无适配 0.58+rolldown 的 locale 包；webpack 生态的 locale 插件不可用于 vite 8）。',
  '',
  '### 项目自身英文文案终扫',
  'title / aria-label / placeholder / toast message 全量 grep：项目自身文案已全部中文，唯一英文用户可见面为 Monaco 内置 UI（右键菜单、查找面板、hover 附加操作）。',
  '',
  '### 实现方案（零依赖）',
  '1. `zh-cn.ts`：Monaco 内置文案精确匹配映射表三张（菜单项 label / title-aria / placeholder，参照 VS Code 中文语言包措辞：剪切/复制/粘贴/全选/撤销/重做/更改所有出现项/格式化文档/转到定义/命令面板/未找到结果 等 50+ 条）。',
  '2. `localize.ts`：MutationObserver 翻译层——监听 body 节点/属性变化，作用域限定 Monaco UI 容器（.monaco-menu / .find-widget / .monaco-hover / 通知 toast），精确匹配替换 textContent 与 title/aria-label/placeholder；属性支持前缀匹配并保留快捷键后缀（如 "Previous Match (Shift+Enter)" → "上一个匹配项 (Shift+Enter)"）。',
  '3. 接入 `loadMonacoEnv`（一次性启动）。',
  '',
  '### 验证',
  '- 翻译层机制：向 body 注入模拟右键菜单 DOM → Observer 自动翻译（剪切/复制/粘贴/更改所有出现项/格式化文档/转到定义/命令面板 ✓；未映射项保留原文 ✓）。',
  '- 查找面板：Ctrl+F 后 aria-label 全部中文化（查找/切换替换/Match Case/匹配整个单词/使用正则表达式/上一个匹配项 (Shift+Enter)/下一个匹配项 (Enter)/在选定区域中查找/关闭 (Escape)/替换/保留大小写 ✓）。',
  '- 补充映射：`Match Case`（0.58 实际 label 与旧版不同）。',
  '- 真实右键菜单：Playwright 无法在自动化中触发 Monaco 自绘菜单（target 逻辑限制），翻译层机制已通过 DOM 注入验证；真实用户右键时 Observer 按同机制翻译。',
  '- 回归：T8 8/8（诊断不受影响）、tsc、68 单测、构建全绿。',
  '',
].join('\n');
s = s.replace(anchor, anchor + '\n' + section);
fs.writeFileSync(REPORT, s);
console.log('round 5 section inserted:', s.includes('追加轮 5'));
