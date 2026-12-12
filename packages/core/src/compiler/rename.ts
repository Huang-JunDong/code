import { MapFile } from '@/constant';
import type { File } from './type';
import { isRelativeSource, resolveImportPath } from './resolve';

/** 会被改写引用的文件类型 */
const REWRITABLE = /\.(?:[cm]?js|jsx|ts|tsx|vue|svelte|html)$/i;

// import x from '…' / export { x } from '…' / import('…') / require('…')
const SPECIFIER_RE = /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*)(['"])([^'"\n]+)\1/g;
// 入口 html / 模板里的 <script src="…">、<link href="…">
const TAG_ATTR_RE = /(?:<script\b[^>]*?\bsrc\s*=\s*|<link\b[^>]*?\bhref\s*=\s*)(['"])([^'"\n]+)\1/g;

const extOf = (name: string) => {
  const index = name.lastIndexOf('.');
  return index > 0 ? name.slice(index) : '';
};
/** 文件名去掉目录部分 */
const baseOf = (name: string) => name.slice(name.lastIndexOf('/') + 1);

/**
 * 重命名文件后，把其它文件里指向它的引用改成新名字。
 * 只改"确实指向这个文件"的相对引用；npm 包名、远端地址不碰。
 * 原来省略扩展名的写法尽量保持省略，除非省略后会解析到别的文件。
 *
 * 必须在真正改名之前调用（解析引用要靠旧文件名）。
 *
 * @returns 被改动的文件名
 */
export function rewriteImportsOnRename(
  files: Record<string, File>,
  oldName: string,
  newName: string
): string[] {
  const changed: string[] = [];
  if (oldName === newName) return changed;
  const oldBase = baseOf(oldName);
  const newBase = baseOf(newName);
  // 改名之后的文件名集合：用来验证改写后的引用确实指向新文件
  const after: Record<string, true> = {};
  for (const key of Object.keys(files)) after[key] = true;
  delete after[oldName];
  after[newName] = true;

  for (const [name, file] of Object.entries(files)) {
    if (name === oldName || name === MapFile || !REWRITABLE.test(name)) continue;
    const code = file.code;
    const edits: Array<[number, number, string]> = [];
    for (const regex of [SPECIFIER_RE, TAG_ATTR_RE]) {
      regex.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = regex.exec(code))) {
        const specifier = match[2];
        if (!isRelativeSource(specifier)) continue;
        if (resolveImportPath(name, specifier, files) !== oldName) continue;
        // 引用里写全了旧文件名 → 直接换成新文件名
        let prefix = specifier.endsWith(oldBase) ? specifier.slice(0, -oldBase.length) : null;
        if (prefix === null) {
          // 引用省略了扩展名（./App → App.vue）
          const bare = specifier.slice(specifier.lastIndexOf('/') + 1);
          if (oldBase.startsWith(bare) && extOf(oldBase) === oldBase.slice(bare.length)) {
            prefix = specifier.slice(0, -bare.length);
          }
        }
        if (prefix === null) continue;
        // 优先保持省略扩展名的写法；省略后会解析到别的文件时写全名
        const options = [prefix + newBase];
        if (!specifier.endsWith(oldBase)) {
          options.unshift(prefix + newBase.slice(0, newBase.length - extOf(newBase).length));
        }
        const next = options.find((option) => resolveImportPath(name, option, after) === newName);
        if (!next || next === specifier) continue;
        const end = match.index + match[0].length - 1; // 结束引号之前
        edits.push([end - specifier.length, end, next]);
      }
    }
    if (edits.length) {
      // 从后往前替换，前面的位置才不会串
      edits.sort((a, b) => b[0] - a[0]);
      let result = code;
      for (const [start, end, text] of edits) {
        result = result.slice(0, start) + text + result.slice(end);
      }
      file.code = result;
      changed.push(name);
    }
  }
  return changed;
}
