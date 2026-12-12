import type { File, CompilerPluginParams } from '@/compiler';
import {
  babelParse,
  MagicString,
  walk,
  walkIdentifiers,
  extractIdentifiers,
  isInDestructureAssignment,
  isStaticProperty,
} from '@vue/compiler-sfc';
import type { ExportSpecifier, Identifier, Node } from '@babel/types';
import {
  modulesKey,
  exportKey,
  dynamicImportKey,
  moduleKey,
  scriptModuleRE,
  styleRE,
  MapFile,
} from '@/constant';
import { extensions } from '@/constant';
import { isRelativeSource, isUrlLike, resolveImportPath } from '../resolve';

interface ModuleContext {
  /** 编译过程中出现过的裸模块名（npm 包） */
  bareImports: Set<string>;
  /** 引用问题（不是语法错误）：收集后进错误浮层，不打断整次编译 */
  errors: Error[];
}

/**
 * 裸模块名能否被 import-map 解析（规则同浏览器：完全相等，或命中以 "/" 结尾的前缀映射）
 */
function isResolvableByImportMap(source: string, importMapCode?: string): boolean {
  if (isUrlLike(source)) return true;
  let imports: Record<string, unknown>;
  try {
    imports = JSON.parse(importMapCode ?? '{}')?.imports ?? {};
  } catch {
    return false;
  }
  return Object.keys(imports).some(
    (key) => key === source || (key.endsWith('/') && source.startsWith(key))
  );
}

export async function compileModulesForPreview(params: CompilerPluginParams) {
  const { fileMap: files, entry: entry } = params;
  const seen = new Set<File>();
  const modules: string[] = [];
  const styles: string[] = [];
  const links: string[] = [];
  const html: string[] = [];
  const ctx: ModuleContext = { bareImports: new Set(), errors: [] };
  processFile({
    files,
    file: files[entry],
    modules,
    styles,
    links,
    seen,
    html,
    ctx,
  });

  const importMapCode = files[MapFile]?.code;
  let importMapBroken = false;
  if (ctx.bareImports.size && importMapCode) {
    try {
      JSON.parse(importMapCode);
    } catch {
      // 依赖表本身坏了：只报这一条，不再把每个依赖都报成"未声明"
      importMapBroken = true;
      ctx.errors.push(new Error(`${MapFile} 不是合法的 JSON`));
    }
  }
  if (!importMapBroken) {
    for (const source of ctx.bareImports) {
      if (isResolvableByImportMap(source, importMapCode)) continue;
      ctx.errors.push(
        isRelativeSource(source)
          ? new Error(`找不到被 import() 的文件 "${source}"`)
          : new Error(`依赖 "${source}" 没有在 ${MapFile} 里声明，浏览器无法解析`)
      );
    }
  }
  params.result.errors.push(...ctx.errors);

  return { modules, styles, links, html };
}

// similar logic with Vite's SSR transform, except this is targeting the browser
function processFile(params: {
  files: Record<string, File>;
  file: File;
  modules: string[];
  styles: string[];
  links: string[];
  seen: Set<File>;
  html: string[];
  ctx: ModuleContext;
}) {
  const { files, file, modules, styles, links, seen, html, ctx } = params;
  if (seen.has(file)) {
    return [];
  }
  seen.add(file);

  if (file.filename.endsWith('.html')) {
    return processHtmlFile({
      files,
      src: file.code,
      filename: file.filename,
      modules,
      styles,
      links,
      seen,
      html,
      ctx,
    });
  }

  const [js, importedFiles, _links] = processModule(files, file.compiled.js, file.filename, ctx);
  // crawl child imports
  if (importedFiles.size) {
    for (const imported of importedFiles) {
      const importedFile = files[imported];
      if (!importedFile) {
        if (import.meta.env.DEV) {
          console.warn(`Warning: imported file "${imported}" not found in files`);
        }
        continue;
      }
      processFile({
        files,
        file: importedFile,
        modules,
        styles,
        links,
        seen,
        html,
        ctx,
      });
    }
  }
  // append css：放在子依赖的样式之后，与 Vite 的顺序一致（子组件模块先求值，父组件样式后注入、可覆盖子组件）
  if (file.compiled.css) {
    styles.push(file.compiled.css);
  }
  // push self
  modules.push(js);
  links.push(..._links);
}

function getFileWithoutExt(filename: string, files: Record<string, File>) {
  if (!(filename in files)) {
    const ext = extensions.find((ext) =>
      Object.keys(files).some((name) => name === filename + ext)
    );
    if (ext) {
      filename += ext;
    } else {
      throw new Error(`File "${filename}" does not exist.`);
    }
  }
  return filename;
}

// 路径形制（相对导入 / src 引用）的统一解析：
// - `./x`、`../x`、`/x`（绝对路径，vite 项目习惯）→ 基于 importer 所在目录
//   归一化为 files 的平铺 key，并按 extensions 补全扩展名
// - bare import（npm 包）返回 null，交由浏览器 import-map 解析
// - 解析失败（形似路径但文件不存在）也返回 null，由调用方决定报错或保留
// （实现见 ../resolve.ts）

function processModule(
  files: Record<string, File>,
  src: string,
  filename: string,
  ctx: ModuleContext,
  // 同一个文件有多段内联模块脚本（HTML 入口）时，只有第一段可以声明模块对象
  options: { instantiate?: boolean } = {}
): [string, Set<string>, string[]] {
  const s = new MagicString(src);
  const links: string[] = [];

  filename = getFileWithoutExt(filename, files);
  // resolveImportPath 的目录基准：归一化后的真实平铺 key（含扩展名）
  const importer = filename;

  const ast = babelParse(src, {
    sourceFilename: filename,
    sourceType: 'module',
  }).program.body;

  const idToImportMap = new Map<string, string>();
  const declaredConst = new Set<string>();
  const importedFiles = new Set<string>();
  const importToIdMap = new Map<string, string>();
  let reexportCount = 0;

  function defineImport(node: Node, source: string) {
    const filename = resolveImportPath(importer, source, files);
    if (!filename) {
      throw new Error(`[${importer}] 找不到被导入的文件 "${source}"`);
    }
    if (importedFiles.has(filename)) {
      return importToIdMap.get(filename)!;
    }
    importedFiles.add(filename);
    const id = `__import_${importedFiles.size}__`;
    importToIdMap.set(filename, id);
    s.appendLeft(node.start!, `const ${id} = ${modulesKey}["${filename}"]\n`);
    return id;
  }

  function defineExport(name: string, local = name) {
    s.append(`\n${exportKey}(${moduleKey}, "${name}", () => ${local})`);
  }

  // 0. instantiate module
  if (options.instantiate !== false) {
    s.prepend(`const ${moduleKey} = ${modulesKey}["${filename}"] = {}\n`);
  }

  // 1. check all import statements and record id -> importName map
  for (const node of ast) {
    // import foo from 'foo' --> foo = __import_foo__.default
    // import { baz } from 'foo' --> baz = __import_foo__.baz
    // import * as ok from 'foo' --> ok = __import_foo__
    if (node.type === 'ImportDeclaration') {
      const source = node.source.value;
      if (isRelativeSource(source)) {
        const importId = defineImport(node, node.source.value);
        for (const spec of node.specifiers) {
          if (spec.type === 'ImportSpecifier') {
            idToImportMap.set(spec.local.name, `${importId}.${(spec.imported as Identifier).name}`);
          } else if (spec.type === 'ImportDefaultSpecifier') {
            idToImportMap.set(spec.local.name, `${importId}.default`);
          } else {
            // namespace specifier
            idToImportMap.set(spec.local.name, importId);
          }
        }
        s.remove(node.start!, node.end!);
      } else if (source.endsWith('.css')) {
        s.overwrite(node.start!, node.end!, '');
        links.push(source);
      } else {
        // 裸模块名（npm 包）保持原生 import，由浏览器 import-map 解析；记下来以便检查是否已声明
        ctx.bareImports.add(source);
      }
    }
  }

  // 2. check all export statements and define exports
  for (const node of ast) {
    // named exports
    if (node.type === 'ExportNamedDeclaration') {
      if (node.declaration) {
        if (
          node.declaration.type === 'FunctionDeclaration' ||
          node.declaration.type === 'ClassDeclaration'
        ) {
          // export function foo() {}
          defineExport(node.declaration.id!.name);
        } else if (node.declaration.type === 'VariableDeclaration') {
          // export const foo = 1, bar = 2
          for (const decl of node.declaration.declarations) {
            for (const id of extractIdentifiers(decl.id)) {
              defineExport(id.name);
            }
          }
        }
        s.remove(node.start!, node.declaration.start!);
      } else if (node.source) {
        const source = node.source.value;
        if (isRelativeSource(source)) {
          // export { foo, bar } from './foo'
          const importId = defineImport(node, source);
          for (const spec of node.specifiers) {
            defineExport(
              (spec.exported as Identifier).name,
              `${importId}.${(spec as ExportSpecifier).local.name}`
            );
          }
          s.remove(node.start!, node.end!);
        } else {
          // export { x } from 'vue'：裸模块名交给浏览器 import-map 解析。
          // 语句原位改成普通 import（"export" → "import"），再登记导出。
          // 此前把它当本地文件去解析，报找不到文件，整次编译失败
          s.overwrite(node.start!, node.start! + 6, 'import');
          for (const spec of node.specifiers) {
            defineExport((spec.exported as Identifier).name, (spec as ExportSpecifier).local.name);
          }
          ctx.bareImports.add(source);
        }
      } else {
        // export { foo, bar }
        for (const spec of node.specifiers) {
          const local = (spec as ExportSpecifier).local.name;
          const binding = idToImportMap.get(local);
          defineExport((spec.exported as Identifier).name, binding || local);
        }
        s.remove(node.start!, node.end!);
      }
    }

    // default export
    if (node.type === 'ExportDefaultDeclaration') {
      if ('id' in node.declaration && node.declaration.id) {
        // named hoistable/class exports
        // export default function foo() {}
        // export default class A {}
        const { name } = node.declaration.id;
        s.remove(node.start!, node.start! + 15);
        s.append(`\n${exportKey}(${moduleKey}, "default", () => ${name})`);
      } else {
        // anonymous default exports
        s.overwrite(node.start!, node.start! + 14, `${moduleKey}.default =`);
      }
    }

    // export * from './foo' —— 或从 npm 包转出
    if (node.type === 'ExportAllDeclaration') {
      const source = node.source.value;
      if (isRelativeSource(source)) {
        const importId = defineImport(node, source);
        s.remove(node.start!, node.end!);
        s.append(`\nfor (const key in ${importId}) {
        if (key !== 'default') {
          ${exportKey}(${moduleKey}, key, () => ${importId}[key])
        }
      }`);
      } else {
        // export * from 'vue' / export * as ns from 'vue'：改成命名空间 import 再转出
        const nsId = `__reexport_${reexportCount++}__`;
        s.overwrite(node.start!, node.source.start!, `import * as ${nsId} from `);
        const exported = (node as { exported?: Identifier }).exported?.name;
        if (exported) {
          s.append(`\n${exportKey}(${moduleKey}, ${JSON.stringify(exported)}, () => ${nsId})`);
        } else {
          s.append(`\nfor (const key in ${nsId}) {
        if (key !== 'default') {
          ${exportKey}(${moduleKey}, key, () => ${nsId}[key])
        }
      }`);
        }
        ctx.bareImports.add(source);
      }
    }
  }

  // 3. convert references to import bindings
  for (const node of ast) {
    if (node.type === 'ImportDeclaration') continue;
    walkIdentifiers(node, (id, parent, parentStack) => {
      const binding = idToImportMap.get(id.name);
      if (!binding) {
        return;
      }
      if (parent && isStaticProperty(parent) && parent.shorthand) {
        // let binding used in a property shorthand
        // { foo } -> { foo: __import_x__.foo }
        // skip for destructure patterns
        if (!(parent as any).inPattern || isInDestructureAssignment(parent, parentStack)) {
          s.appendLeft(id.end!, `: ${binding}`);
        }
      } else if (parent && parent.type === 'ClassDeclaration' && id === parent.superClass) {
        if (!declaredConst.has(id.name)) {
          declaredConst.add(id.name);
          // 别名声明要插在"包含这个类、直接位于块级作用域下的那条语句"之前。
          // 此前取 parentStack[1]：类自己就是顶层语句（class Foo extends Base {}），
          // 或写成 export default class extends Base {} 时它是 undefined，
          // 整次编译抛 "Cannot read properties of undefined (reading 'start')"，预览空白
          const chain = [...(parentStack as Node[]), parent as Node];
          let statement = chain[0];
          for (let i = chain.length - 2; i >= 0; i--) {
            if (chain[i].type === 'BlockStatement') {
              statement = chain[i + 1];
              break;
            }
          }
          s.prependRight(statement.start!, `const ${id.name} = ${binding};\n`);
        }
      } else {
        s.overwrite(id.start!, id.end!, binding);
      }
    });
  }

  // 4. convert dynamic imports
  //    目标文件必须加入 importedFiles 递归编译——动态导入不产生 ImportDeclaration，
  //    此前 __modules__ 中没有对应模块，懒加载拿到 undefined 直接崩；
  //    目标 key 也要归一化为真实平铺 key（无扩展名 / ../ / 形式此前一律漏掉）
  (walk as any)(ast, {
    enter(node: Node, parent: Node) {
      if (node.type === 'Import' && parent.type === 'CallExpression') {
        const arg = parent.arguments[0];
        if (arg.type === 'StringLiteral') {
          const resolved = resolveImportPath(importer, arg.value, files);
          if (resolved) {
            s.overwrite(node.start!, node.start! + 6, dynamicImportKey);
            s.overwrite(arg.start!, arg.end!, JSON.stringify(resolved));
            importedFiles.add(resolved);
          } else if (!isUrlLike(arg.value)) {
            // bare import（npm 包）保持原生 import()，由浏览器 import-map 解析
            ctx.bareImports.add(arg.value);
          }
        }
      }
    },
  });

  return [s.toString(), importedFiles, links];
}

/** 读取标签属性串里某个属性的值（支持双引号 / 单引号 / 不加引号；没有该属性返回 null） */
function readAttr(attrs: string, name: string): string | null {
  const match = new RegExp(
    `(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`,
    'i'
  ).exec(attrs);
  if (!match) return null;
  return (match[1] ?? match[2] ?? match[3] ?? '').trim();
}

function processHtmlFile(params: {
  files: Record<string, File>;
  src: string;
  filename: string;
  modules: string[];
  styles: string[];
  links: string[];
  seen: Set<File>;
  html: string[];
  ctx: ModuleContext;
}) {
  const { files, src, filename, modules, styles, links, seen, html, ctx } = params;
  const deps: string[] = [];
  let jsCode = '';
  // 远端 URL（https、协议相对 //、data/blob）在 srcdoc 中可直接加载，保留原样；
  // 本地路径的解析基准是入口 html 所在目录，srcdoc 中相对引用一律失效，必须内联
  const isRemoteRef = (ref: string) => /^(https?:)?\/\//i.test(ref) || /^(data|blob):/i.test(ref);
  const compileInto = (target: string) => {
    const importedFile = files[target];
    if (seen.has(importedFile)) return;
    processFile({
      files,
      file: importedFile,
      modules: deps,
      styles,
      links,
      seen,
      html,
      ctx,
    });
  };

  // 0a. 带 src 的 <script> 标签，按 type 属性区分：
  //     - 远端地址：原样保留，交给浏览器加载；
  //     - type="module"：递归编译目标文件，产物作为模块前置（deps 先于入口壳上屏），移除该标签；
  //     - 经典脚本：把编译产物内联到原位置，保持经典脚本语义与执行顺序；
  //     - 目标不存在：报错（此前模块脚本被悄悄删掉、经典脚本原样保留，然后在 srcdoc 里静默失败）。
  //     此前用两条正则分别匹配，模块脚本那条要求 type 写在 src 之前且带引号：
  //     `<script src="./main.js" type="module">`、`type=module` 不带引号都会被当成经典脚本原样内联，
  //     同时又被按模块编译——执行两遍，或因为里面带 import 报语法错误。
  const withoutScriptSrc = src.replace(
    /<script\b([^>]*)>([\s\S]*?)<\/script>/gi,
    (match, attrs: string) => {
      const ref = readAttr(attrs, 'src');
      // 内联脚本：模块的见下方 scriptModuleRE，经典的保持原样
      if (ref === null) return match;
      if (isRemoteRef(ref)) return match;
      const target = resolveImportPath(filename, ref, files);
      const isModule = (readAttr(attrs, 'type') || '').toLowerCase() === 'module';
      if (!target) {
        ctx.errors.push(new Error(`[${filename}] <script src="${ref}"> 指向的文件不存在`));
        return '';
      }
      if (isModule) {
        compileInto(target);
        return ''; // 引用已被内联模块替代
      }
      if (!/\.(js|ts|mjs|cjs|jsx|tsx)$/i.test(target)) return match;
      compileInto(target);
      // 经典脚本不走 __modules__ 协议，直接内联编译产物（转义闭合标签防提前终止）
      const code = files[target].compiled.js || '';
      return `<script>${code.replace(/<\/script/gi, '<\\/script')}</script>`;
    }
  );

  // 0b. <link rel="stylesheet" href="..."> 指向本地样式文件：递归编译后
  //     内容经 processFile 进 styles，移除标签（相对 href 在 srcdoc 中无法解析，
  //     此前被原样保留导致样式静默丢失）。rel/href 属性顺序不限。
  const withoutLocalLinks = withoutScriptSrc.replace(/<link\b[^>]*>/gi, (match) => {
    const rel = /rel\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(match);
    const href = /href\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(match);
    if (!rel || !href) return match;
    if (!/stylesheet/i.test(rel[1] ?? rel[2] ?? '')) return match;
    const ref = href[1] ?? href[2] ?? '';
    if (isRemoteRef(ref)) return match;
    const target = resolveImportPath(filename, ref, files);
    if (!target || !/\.(css|scss|less|sass)$/i.test(target)) return match;
    compileInto(target);
    return ''; // 内容已进 styles
  });

  let inlineModuleSeen = false;
  const result = withoutLocalLinks
    .replace(scriptModuleRE, (_, content) => {
      // 入口里可以有多段内联模块脚本，它们的产物会拼进同一个 <script type="module">。
      // 只有第一段可以声明模块对象，否则同一个脚本里 "__module__" 重复声明，整段不执行
      const [code, importedFiles] = processModule(files, content, filename, ctx, {
        instantiate: !inlineModuleSeen,
      });
      inlineModuleSeen = true;
      if (importedFiles.size) {
        for (const imported of importedFiles) {
          const importedFile = files[imported];
          if (!importedFile) {
            console.warn(`Warning: imported file "${imported}" not found in files`);
            continue;
          }
          processFile({
            files,
            file: importedFile,
            modules: deps,
            styles,
            links,
            seen,
            html,
            ctx,
          });
        }
      }
      jsCode += '\n' + code;
      return '';
    })
    .replace(styleRE, (_, content) => {
      styles.push(`\n${content}\n`);
      return '';
    });
  html.push(result);
  modules.push(...deps);
  modules.push(jsCode);
}
