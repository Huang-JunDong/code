import { CompilerPluginParams, CompilerPluginResult } from '@/compiler';
import { Hooks } from '@/compiler/type';
import { MapFile } from '@/constant';

/**
 * 预览文档以 srcdoc 形式整体组装，配合 iframe sandbox 属性实现用户代码与宿主页面的隔离：
 * - 不再通过 contentDocument 跨文档写入（沙箱模式下不可用）
 * - 运行时桥接 / storage 垫片 / 控制台适配以内联脚本形式进入预览文档
 */

// 内联进 <script> 的代码需要转义闭合标签，防止提前终止脚本
function escapeScript(code: string): string {
  return code.replace(/<\/script/gi, '<\\/script');
}

// 预览文档运行时垫片：模块协议 + 错误桥接 + storage/cookie 垫片 + eruda 控制台适配
const RUNTIME_SHIM = `
window.process = window.process || { env: {} };
window.__modules__ = {};
window.__export__ = function (mod, key, get) {
  Object.defineProperty(mod, key, { enumerable: true, configurable: true, get: get });
};
window.__dynamic_import__ = function (key) {
  return Promise.resolve(window.__modules__[key]);
};
window.__next__ = [];
(function () {
  function post(payload) {
    try {
      payload.__codeplayer_runtime_error__ = true;
      window.parent.postMessage(payload, '*');
    } catch (e) {}
  }
  window.addEventListener('error', function (e) {
    post({
      type: 'error',
      message: (e && e.message) || String((e && e.error) || 'Script error'),
      lineno: e && e.lineno,
      colno: e && e.colno,
      filename: (e && e.filename) || ''
    });
  });
  window.addEventListener('unhandledrejection', function (e) {
    var r = e && e.reason;
    post({ type: 'error', message: 'Unhandled rejection: ' + (r && r.message ? r.message : String(r)) });
  });
})();
(function () {
  // 沙箱（opaque origin）环境下 localStorage/sessionStorage/cookie 访问会抛 SecurityError，
  // 提供内存垫片保证用户代码（含常见框架初始化）可正常运行
  var probeOk = true;
  try {
    window.localStorage.getItem('__probe__');
  } catch (err) {
    probeOk = false;
  }
  if (!probeOk) {
    var makeMemoryStorage = function () {
      var store = new Map();
      return {
        getItem: function (k) { k = String(k); return store.has(k) ? store.get(k) : null; },
        setItem: function (k, v) { store.set(String(k), String(v)); },
        removeItem: function (k) { store.delete(String(k)); },
        clear: function () { store.clear(); },
        key: function (i) { return Array.from(store.keys())[i] || null; },
        get length() { return store.size; }
      };
    };
    try {
      Object.defineProperty(window, 'localStorage', { value: makeMemoryStorage(), configurable: true });
    } catch (e) {}
    try {
      Object.defineProperty(window, 'sessionStorage', { value: makeMemoryStorage(), configurable: true });
    } catch (e) {}
  }
  try {
    void document.cookie;
  } catch (err2) {
    try {
      Object.defineProperty(document, 'cookie', {
        get: function () { return ''; },
        set: function () {},
        configurable: true
      });
    } catch (e) {}
  }
})();
window.__codeplayer_setupConsoleSafeArea = function () {
  var style = document.createElement('style');
  style.textContent = 'body { padding-bottom: var(--codeplayer-console-safe-area, 0px) !important; }';
  document.head.appendChild(style);
  var update = function () {
    try {
      var eruda = window.__eruda;
      var devtools = eruda && eruda._shadowRoot && eruda._shadowRoot.querySelector('.eruda-dev-tools');
      var visible = devtools && window.getComputedStyle(devtools).display !== 'none';
      var height = visible ? devtools.getBoundingClientRect().height : 0;
      document.documentElement.style.setProperty(
        '--codeplayer-console-safe-area',
        Math.max(0, Math.floor(height)) + 'px'
      );
    } catch (e) {}
  };
  update();
  setInterval(update, 300);
};
window.addEventListener('message', function (e) {
  var d = e.data;
  if (d && typeof d.__codeplayer_toggle_console !== 'undefined' && window.__eruda) {
    if (d.__codeplayer_toggle_console) {
      window.__eruda.show();
    } else {
      window.__eruda.hide();
    }
  }
});
`.trim();

export interface BuildPreviewDocumentParams {
  /** 入口 HTML 文档（模块脚本已被剥离），可能为空 */
  html?: string;
  /** import-map.json 原始内容 */
  importMapCode?: string;
  styles: string[];
  links: string[];
  /** 额外注入 </head> 前的脚本内容（如 eruda） */
  headScripts: string[];
  /** 编译后的模块代码，按序内联执行 */
  modules: string[];
  /** import-map 展开映射（用于相对路径样式解析） */
  linkMap: Record<string, string>;
}

function resolveLinkHref(link: string, linkMap: Record<string, string>): string | null {
  for (const key in linkMap) {
    if (link === key || `${link}/` === key) {
      return linkMap[key];
    }
    if (link.startsWith(key) && key.endsWith('/')) {
      return linkMap[key] + link.replace(key, '');
    }
  }
  return null;
}

function injectIntoDocument(doc: string, head: string, body: string): string {
  let out = doc;
  if (/<head[^>]*>/i.test(out)) {
    out = out.replace(/<head[^>]*>/i, (m) => m + '\n' + head);
  } else if (/<html[^>]*>/i.test(out)) {
    out = out.replace(/<html[^>]*>/i, (m) => `${m}\n<head>${head}</head>`);
  } else {
    out = `<!DOCTYPE html>\n<html>\n<head>${head}</head>\n<body>\n${out}`;
  }
  if (/<\/body>/i.test(out)) {
    out = out.replace(/<\/body>/i, (m) => `${body}\n${m}`);
  } else {
    out += `\n${body}`;
  }
  return out;
}

/** 组装预览 srcdoc 文档（纯函数） */
export function buildPreviewDocument(params: BuildPreviewDocumentParams): string {
  const headParts: string[] = [];

  // import map 必须先于任何模块脚本
  headParts.push(
    `<script type="importmap">${escapeScript(params.importMapCode ?? '{\n  "imports": {}\n}')}</script>`
  );
  headParts.push(`<script>${RUNTIME_SHIM}</script>`);

  for (const link of params.links) {
    const href = resolveLinkHref(link, params.linkMap);
    if (href) {
      headParts.push(`<link rel="stylesheet" type="text/css" href="${href}">`);
    }
  }
  if (params.styles.length) {
    headParts.push(`<style>${params.styles.join('\n')}</style>`);
  }
  for (const script of params.headScripts) {
    headParts.push(`<script>${escapeScript(script)}</script>`);
  }

  // 内联模块脚本按文档顺序执行（浏览器保证），无需逐个串行加载
  const bodyParts = params.modules.map(
    (code, i) =>
      `<script type="module">${escapeScript(code)}\nwindow.__next__[${i}] && window.__next__[${i}]();</script>`
  );

  const base =
    params.html && params.html.trim()
      ? params.html
      : '<!DOCTYPE html>\n<html>\n<head></head>\n<body></body>\n</html>';

  return injectIntoDocument(base, headParts.join('\n'), bodyParts.join('\n'));
}

function flattenScopeMappings(importMap: any) {
  const flattenedMappings: Record<string, string> = {};

  const imports = importMap?.imports ?? {};
  const scopes = importMap?.scopes ?? {};

  for (const key in imports) {
    flattenedMappings[key] = imports[key];
  }

  for (const scopePrefix in scopes) {
    const scopeMappings = scopes[scopePrefix];
    for (const scopeModulePath in scopeMappings) {
      const fullPath = `${scopePrefix}${scopeModulePath}`;
      flattenedMappings[fullPath] = scopeMappings[scopeModulePath];
    }
  }

  return flattenedMappings;
}

// 安全解析 import-map.json，缺失或非法时不抛错
function parseImportMap(code: string | undefined): Record<string, unknown> {
  if (!code) return {};
  try {
    const parsed = JSON.parse(code);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

async function emitHtml(params: CompilerPluginParams, result: CompilerPluginResult) {
  const { iframe, fileMap } = params;
  const importMapCode = fileMap[MapFile]?.code;

  if (!iframe) {
    return;
  }

  const doc = buildPreviewDocument({
    html: result.html[0],
    importMapCode,
    styles: result.styles,
    links: result.links,
    headScripts: result.headScripts ?? [],
    modules: result.modules,
    linkMap: flattenScopeMappings(parseImportMap(importMapCode)),
  });

  // srcdoc 赋值：沙箱属性由 preview 组件按 store.sandbox 配置设置
  iframe.srcdoc = doc;
}

export default function (hooks: Hooks) {
  hooks.hook('emit', emitHtml);
}
