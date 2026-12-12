// 路径形制（相对导入 / src 引用）的统一解析，预览编译与"重命名时改引用"共用同一套规则：
// - `./x`、`../x`、`/x`（绝对路径，vite 项目习惯）→ 基于 importer 所在目录
//   归一化为 files 的平铺 key，并按 extensions 补全扩展名
// - bare import（npm 包）返回 null，交由浏览器 import-map 解析
// - 解析失败（形似路径但文件不存在）也返回 null，由调用方决定报错或保留
import { extensions } from '@/constant';

/** 相对路径 / 根路径写法：由这里改写成 __modules__ 协议；其它（裸模块名）交给浏览器 import-map */
export const isRelativeSource = (source: string) =>
  source.startsWith('./') || source.startsWith('../') || source.startsWith('/');

/** 带协议的地址（https:、data:、blob: …）：浏览器可直接加载，不需要 import-map */
export const isUrlLike = (source: string) => /^[a-z][a-z0-9+.-]*:/i.test(source);

export function resolveImportPath(
  importer: string,
  source: string,
  // 只需要能判断"这个文件名存不存在"
  files: Record<string, unknown>
): string | null {
  if (!isRelativeSource(source)) {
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
