import { CompilerPluginParams } from '@/compiler/type';

/**
 * 解析 import-map.json 并检测框架类型
 */
export function detectFramework(params: CompilerPluginParams, frameworkKeys: string[]): boolean {
  const { fileMap } = params;
  const importMapFile = Object.values(fileMap).find((f) => f.filename === 'import-map.json');

  if (!importMapFile) return false;

  try {
    const importMap = JSON.parse(importMapFile.code);
    if (!importMap.imports) return false;

    return Object.keys(importMap.imports).some((key) =>
      frameworkKeys.some((fk) => key === fk || key.startsWith(fk + '/'))
    );
  } catch {
    return false;
  }
}

/**
 * 收集编译错误的辅助函数
 */
export function collectErrors(errors: Error[], error: unknown): void {
  if (error instanceof Error) {
    errors.push(error);
  } else {
    errors.push(new Error(String(error)));
  }
}

/**
 * 返回错误结果或 undefined
 */
export function getErrorResult(errors: Error[]): Error[] | undefined {
  return errors.length > 0 ? errors : undefined;
}

/**
 * 给编译错误补上文件名。
 * 所有模块最终内联在同一份预览文档里，不带文件名的报错
 * （如 "Unexpected token (1:32)"、"Undefined variable"）在多文件项目里无法定位。
 */
export function fileError(file: { filename: string }, error: unknown): Error {
  const message = error instanceof Error ? error.message : String(error);
  return new Error(
    message.startsWith(`[${file.filename}]`) ? message : `[${file.filename}] ${message}`
  );
}

/**
 * 编译失败时清空该文件的旧编译产物，
 * 避免预览在报错后仍静默使用上一次成功编译的过期代码
 */
export function invalidateCompiled(file: { compiled: { js: string; css: string } }): void {
  file.compiled.js = '';
  file.compiled.css = '';
}
