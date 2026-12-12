// 文件名校验的共用规则。
// 文件栏的「新建 / 重命名」与 AI 写入必须使用同一套标准，否则会出现：
// 文件栏不允许创建的文件 AI 却能写进来（如 .md / .py），或文件栏允许的名字 AI 拒绝写入
export const VALID_EXTENSIONS = [
  '.js',
  '.ts',
  '.jsx',
  '.tsx',
  '.vue',
  '.svelte',
  '.json',
  '.css',
  '.less',
  '.scss',
  '.sass',
  '.html',
];

// 非法字符：路径分隔符 / 控制字符 / HTML 敏感字符。
// ? * : 也算非法：它们在 URL 里有含义（Monaco 用 file:/// 名字构造模型 URI 时 ? 后面会被当成查询串），
// Windows 文件名也不允许
export const INVALID_FILENAME_RE = /[\\/<>"'|`#$%^&{}[\];\s?*:]/;

/** 文件名是否包含非法字符（空白、路径分隔符、特殊符号等） */
export function hasInvalidFilenameChar(filename: string): boolean {
  return INVALID_FILENAME_RE.test(filename);
}

/** 扩展名是否在编辑器支持的列表内（不区分大小写） */
export function hasSupportedExtension(filename: string): boolean {
  if (!filename.includes('.')) return false;
  const ext = filename.slice(filename.lastIndexOf('.')).toLowerCase();
  return VALID_EXTENSIONS.includes(ext);
}
