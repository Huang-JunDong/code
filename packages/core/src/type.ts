/**
 * 可通过 excludeTools 移除的工具按钮。
 * ai：AI 助手（含面板与配置；该功能会把代码发送给第三方模型服务商，宿主可按合规要求整体关闭）
 */
export type Control = 'refresh' | 'copy' | 'share' | 'docs' | 'github' | 'console' | 'ai';

/**
 * 支持的应用类型
 * - vue/vue3: Vue 3.x 应用
 * - vue2: Vue 2.x 应用
 * - react: React 应用
 * - svelte: Svelte 应用
 * - solid: Solid.js 应用
 * - html: 纯 HTML 页面
 * - javascript/js: JavaScript 项目
 * - typescript/ts: TypeScript 项目
 */
export type AppType =
  | 'vue'
  | 'vue2'
  | 'vue3'
  | 'react'
  | 'svelte'
  | 'solid'
  | 'html'
  | 'javascript'
  | 'js'
  | 'typescript'
  | 'ts';

/**
 * 验证是否为有效的 AppType
 */
export function isValidAppType(value: string): value is AppType {
  const validTypes: AppType[] = [
    'vue',
    'vue2',
    'vue3',
    'react',
    'svelte',
    'solid',
    'html',
    'javascript',
    'js',
    'typescript',
    'ts',
  ];
  return validTypes.includes(value as AppType);
}

/**
 * 标准化 AppType（处理别名）
 */
export function normalizeAppType(appType: string): AppType {
  const aliasMap: Record<string, AppType> = {
    vue: 'vue3',
    js: 'javascript',
    ts: 'typescript',
  };
  const normalized = appType.toLowerCase();
  if (aliasMap[normalized]) {
    return aliasMap[normalized];
  }
  return isValidAppType(normalized) ? normalized : 'typescript';
}

export interface OnlineEditorOptions {
  /**
   * @description_en Whether to display the side file column, default value is true
   * @description_zh 是否展示侧文件栏，默认为 true
   */
  showFileBar?: boolean;
  /**
   * @description_en Whether to display the code editor, default value is true
   * @description_zh 是否展示代码编辑区，默认为 true
   */
  showCode?: boolean;
  /**
   * @description_en Whether to display the web preview, default value is true
   * @description_zh 是否展示 web 可视区，默认为 true
   */
  showPreview?: boolean;
  /**
   * @description_en Whether to display the toolbar, default value is true
   * @description_zh 是否展示工具栏，默认为 true
   */
  showToolbar?: boolean;
  /**
   * @description_en Entry file name. Defaults to the first file in the project
   * @description_zh 入口文件的文件名，若不设置，默认将项目里的第一个文件作为入口文件
   */
  entry?: string;
  /**
   * @description_en The file shown initially. Defaults to the entry file
   * @description_zh 初始化展示代码的文件的文件名，默认为入口文件
   */
  activeFile?: string;
  /**
   * @description_en Initialization files JSON string, format: Record<filename, code>
   * @description_zh 初始化文件 map，格式为：Record<filename, code>
   */
  initFiles?: Record<string, string>;
  /**
   * @description_en Application type. If initFiles is not configured, the initial files are generated according to appType. If initFiles is configured, the initial files come from initFiles; appType still decides which default import map is added when import-map.json is missing, and makes 'vue2' use the Vue 2 compiler by default
   * @description_zh 应用类型。若未配置 initFiles，会根据 appType 自动生成初始文件；若配置了 initFiles，初始文件以 initFiles 为准，appType 仍决定两件事：缺 import-map.json 时补哪套默认依赖表、'vue2' 时默认使用 Vue 2 编译器
   */
  appType?: AppType;
  /**
   * @description_en Control buttons to be removed from the toolbar
   * @description_zh 工具栏要移除的工具按钮
   */
  excludeTools?: Control[];
  /**
   * @description_en The initial font-size of code (8-48, default 14; out-of-range values are clamped)
   * @description_zh 初始的代码字号（8-48，默认 14，超出范围按边界值）
   */
  codeSize?: number;
  /**
   * @description_en The version of vue compiler
   * @description_zh vue 解析器的版本
   */
  vueVersion?: 2 | 3;
  /**
   * @description_en The theme
   * @description_zh 主题
   */
  theme?: 'light' | 'dark';
  /**
   * @description_en Whether to open the console
   * @description_zh 是否默认打开控制台
   */
  openConsole?: boolean;
  /**
   * @description_en Whether to show the eruda
   * @description_zh 是否展示 eruda
   */
  showEruda?: boolean;
  /**
   * @description_en Sandbox isolation for the preview iframe (opaque origin). Default: true.
   * Set to false to run user code same-origin with the host page (legacy behavior,
   * enables persistent storage access but exposes host DOM/cookies to user code).
   * @description_zh 预览 iframe 沙箱隔离（opaque origin），默认开启。设为 false 时用户代码
   * 与宿主页面同源运行（遗留行为，可用持久化存储，但用户代码可访问宿主 DOM/Cookie）
   */
  sandbox?: boolean;
  /**
   * @description_en The link of document. Only http(s) URLs are accepted; other protocols fall back to the default https://github.com
   * @description_zh 文档链接地址，只接受 http(s) 地址，其它协议回退为默认的 https://github.com
   */
  document?: string;
  /**
   * @description_en The link of github. Only http(s) URLs are accepted; other protocols fall back to the default https://github.com
   * @description_zh github 地址，只接受 http(s) 地址，其它协议回退为默认的 https://github.com
   */
  github?: string;
  /**
   * @description_en Mobile height as a percentage of the visible viewport (10-100). Default 100 (fills the real visible height). Only applies when the component fills the viewport on mobile
   * @description_zh 移动端高度占可视视口的百分比（10-100），默认 100（自动铺满真实可视高度，避免浏览器地址栏压住底部工具栏）。设为 90 等值可在底部留出空隙。仅移动端且组件铺满视口时生效
   */
  mobileHeightVh?: number;
}

export interface EditorExportFile {
  filename: string;
  code: string;
  isEntry: boolean;
  isActive: boolean;
}
