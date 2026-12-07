// Monaco Editor 内置文案 zh-cn 映射（精确匹配）。
// monaco-editor 官方不支持运行时 i18n（语言资源不随 npm 包分发），
// 通过 localize.ts 的 DOM 翻译层应用本表：右键菜单、查找面板、hover 提示。
// 快捷键提示（如 "Shift+Alt+F"）保留原文不翻译。

/** 菜单项/按钮 可见文本映射 */
export const MONACO_ZH_LABELS: Record<string, string> = {
  // 右键菜单：剪贴板
  Cut: '剪切',
  Copy: '复制',
  Paste: '粘贴',
  'Select All': '全选',
  Undo: '撤销',
  Redo: '重做',
  // 右键菜单：编辑
  'Change All Occurrences': '更改所有出现项',
  'Rename Symbol': '重命名符号',
  'Format Document': '格式化文档',
  'Format Selection': '格式化选定内容',
  Find: '查找',
  Replace: '替换',
  'Find In Selection': '在选定区域中查找',
  'Replace In Selection': '在选定区域中替换',
  'Add Cursor Below': '在下方添加光标',
  'Add Cursor Above': '在上方添加光标',
  'Add Cursors to Line Ends': '在行尾添加光标',
  'Select All Occurrences of Find Match': '选择所有匹配项',
  'Toggle Line Comment': '切换行注释',
  'Comment Selection': '注释选定内容',
  // 右键菜单：导航
  'Go to Definition': '转到定义',
  'Go to Declaration': '转到声明',
  'Go to Type Definition': '转到类型定义',
  'Go to References': '转到引用',
  'Find References': '查找引用',
  'Go to Symbol...': '转到符号...',
  'Go to Symbol in Editor...': '在编辑器中转到符号...',
  Peek: '预览',
  'Peek Problem': '预览问题',
  'Peek Definition': '速览定义',
  'Go Back': '后退',
  'Go Forward': '前进',
  'Go to Problem': '转到问题',
  'View Problem': '查看问题',
  'No quick fixes available': '没有可用的快速修复',
  // 右键菜单：其他
  'Command Palette': '命令面板',
  'Copy Path': '复制路径',
  'Developer: Inspect Tokens': '开发者：检查 Token',
  'Developer: Toggle Developer Tools': '开发者：切换开发者工具',
  'Toggle Word Wrap': '切换自动换行',
  'Toggle Tab Key Moves Focus': '切换 Tab 键移动焦点',
  'Reveal in File Explorer': '在文件资源管理器中显示',
  // hover 附加操作
  'Copy Message': '复制消息',

  'Quick Fix...': '快速修复...',
  // 查找面板消息
  'No results found.': '未找到结果。',
  'No results.': '没有结果。',
  'No previous results': '未找到上一个结果',
  'No further results': '未找到下一个结果',
  'Text you entered in a find input is too long to search.': '在查找框中输入的文本过长，无法搜索。',
};

/** title/aria-label 属性映射（查找面板按钮等） */
export const MONACO_ZH_TITLES: Record<string, string> = {
  Find: '查找',
  Replace: '替换',
  'Toggle Replace': '切换替换',
  Close: '关闭',
  'Previous Match': '上一个匹配项',
  'Next Match': '下一个匹配项',
  'Select All Occurrences': '选择所有匹配项',
  'Match Case': '区分大小写',
  'Toggle Case Sensitivity': '区分大小写',
  'Match Whole Word': '匹配整个单词',
  'Use Regular Expression': '使用正则表达式',
  'Preserve Case': '保留大小写',
  'Find in Selection': '在选定区域中查找',
  'Replace All': '全部替换',
  View: '视图',
  Problem: '问题',
  'View Problem': '查看问题',
  'Open Settings': '打开设置',
  'Hide Find': '隐藏查找',
};

/** placeholder 映射 */
export const MONACO_ZH_PLACEHOLDERS: Record<string, string> = {
  Find: '查找',
  Replace: '替换',
};
