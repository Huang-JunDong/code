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
} from '@/constant';
import { extensions } from '@/constant';

export async function compileModulesForPreview(params: CompilerPluginParams) {
  const { fileMap: files, entry: entry } = params;
  const seen = new Set<File>();
  const modules: string[] = [];
  const styles: string[] = [];
  const links: string[] = [];
  const html: string[] = [];
  processFile({
    files,
    file: files[entry],
    modules,
    styles,
    links,
    seen,
    html,
  });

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
}) {
  const { files, file, modules, styles, links, seen, html } = params;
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
    });
  }

  const [js, importedFiles, _links] = processModule(files, file.compiled.js, file.filename);
  // append css
  if (file.compiled.css) {
    styles.push(file.compiled.css);
  }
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
      });
    }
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
function resolveImportPath(
  importer: string,
  source: string,
  files: Record<string, File>
): string | null {
  if (!source.startsWith('./') && !source.startsWith('../') && !source.startsWith('/')) {
    return null;
  }
  const base = importer.includes('/') ? importer.slice(0, importer.lastIndexOf('/')) : '';
  const joined = source.startsWith('/') ? source.slice(1) : `${base ? base + '/' : ''}${source}`;
  const stack: string[] = [];
  for (const seg of joined.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      stack.pop();
    } else {
      stack.push(seg);
    }
  }
  let target = stack.join('/');
  if (!(target in files)) {
    const withExt = extensions.find((ext) => target + ext in files);
    if (!withExt) return null;
    target += withExt;
  }
  return target;
}

function processModule(
  files: Record<string, File>,
  src: string,
  filename: string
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

  function defineImport(node: Node, source: string) {
    const filename = resolveImportPath(importer, source, files);
    if (!filename) {
      throw new Error(`File "${source}" does not exist.`);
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
  s.prepend(`const ${moduleKey} = ${modulesKey}["${filename}"] = {}\n`);

  // 1. check all import statements and record id -> importName map
  for (const node of ast) {
    // import foo from 'foo' --> foo = __import_foo__.default
    // import { baz } from 'foo' --> baz = __import_foo__.baz
    // import * as ok from 'foo' --> ok = __import_foo__
    if (node.type === 'ImportDeclaration') {
      const source = node.source.value;
      const isRelative =
        source.startsWith('./') || source.startsWith('../') || source.startsWith('/');
      if (isRelative) {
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
        // export { foo, bar } from './foo'
        const importId = defineImport(node, node.source.value);
        for (const spec of node.specifiers) {
          defineExport(
            (spec.exported as Identifier).name,
            `${importId}.${(spec as ExportSpecifier).local.name}`
          );
        }
        s.remove(node.start!, node.end!);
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

    // export * from './foo'
    if (node.type === 'ExportAllDeclaration') {
      const importId = defineImport(node, node.source.value);
      s.remove(node.start!, node.end!);
      s.append(`\nfor (const key in ${importId}) {
        if (key !== 'default') {
          ${exportKey}(${moduleKey}, key, () => ${importId}[key])
        }
      }`);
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
          // locate the top-most node containing the class declaration
          const topNode = parentStack[1];
          s.prependRight(topNode.start!, `const ${id.name} = ${binding};\n`);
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
          }
          // bare import（npm 包 / CDN）保持原生 import()，由浏览器 import-map 解析
        }
      }
    },
  });

  return [s.toString(), importedFiles, links];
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
}) {
  const { files, src, filename, modules, styles, links, seen, html } = params;
  const deps: string[] = [];
  let jsCode = '';
  // 远端 URL（https、协议相对 //、data/blob）在 srcdoc 中可直接加载，保留原样；
  // 本地路径的解析基准是入口 html 所在目录，srcdoc 中相对引用一律失效，必须内联
  const isRemoteRef = (ref: string) =>
    /^(https?:)?\/\//i.test(ref) || /^(data|blob):/i.test(ref);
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
    });
  };

  // 0a. <script type="module" src="..."> 引用形式：递归编译目标文件并把产物
  //     模块前置（deps 先于入口壳上屏），随后移除该 src 标签。
  //     路径支持 ./x、../x、/src/x（绝对路径）与无扩展名（自动补全）。
  //     此前仅支持内联 content 形式，src 引用会被静默丢弃导致预览空白。
  const withoutModuleSrc = src.replace(
    /<script\b[^>]*type\s*=\s*(?:"module"|'module')[^>]*?\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)')[^>]*>\s*<\/script>/gi,
    (match, q1?: string, q2?: string) => {
      const ref = q1 ?? q2 ?? '';
      if (isRemoteRef(ref)) return match;
      const target = resolveImportPath(filename, ref, files);
      if (!target) return ''; // 目标不存在：移除引用，交由编辑器诊断提示
      compileInto(target);
      return ''; // 引用已被内联模块替代
    }
  );

  // 0b. <link rel="stylesheet" href="..."> 指向本地样式文件：递归编译后
  //     内容经 processFile 进 styles，移除标签（相对 href 在 srcdoc 中无法解析，
  //     此前被原样保留导致样式静默丢失）。rel/href 属性顺序不限。
  const withoutLocalLinks = withoutModuleSrc.replace(/<link\b[^>]*>/gi, (match) => {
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

  // 0c. <script src="..."> 经典脚本（非 module）指向本地 js/ts：读编译产物
  //     内联到原位置，保持经典脚本语义与执行顺序（此前原样保留，srcdoc 中静默失败）
  const processed = withoutLocalLinks.replace(
    /<script\b([^>]*)\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)')([^>]*)>\s*<\/script>/gi,
    (match, attrs: string, q1?: string, q2?: string) => {
      const ref = q1 ?? q2 ?? '';
      if (isRemoteRef(ref)) return match;
      if (/type\s*=\s*(?:"module"|'module')/i.test(attrs)) return match; // 0a 已处理
      const target = resolveImportPath(filename, ref, files);
      if (!target || !/\.(js|ts|mjs|cjs|jsx|tsx)$/i.test(target)) return match;
      const importedFile = files[target];
      if (!seen.has(importedFile)) compileInto(target);
      // 经典脚本不走 __modules__ 协议，直接内联编译产物（转义闭合标签防提前终止）
      const code = importedFile.compiled.js || '';
      return `<script>${code.replace(/<\/script/gi, '<\\/script')}</script>`;
    }
  );
  const result = processed
    .replace(scriptModuleRE, (_, content) => {
      const [code, importedFiles] = processModule(files, content, filename);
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
