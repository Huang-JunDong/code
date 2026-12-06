// WASM 加速的内容哈希工具（基于 hash-wasm，底层为手调 WebAssembly 二进制）
// 用于：文件变更检测、内容去重、缓存失效判断
// 相比纯 JS 实现快 10-50 倍（大文件场景）
import { xxhash64 } from 'hash-wasm';

/**
 * 快速计算字符串内容的 xxHash64 哈希
 * 用于判断文件内容是否真正变更，避免无效的预览刷新与编译
 */
export async function contentHash(text: string): Promise<string> {
  return xxhash64(text);
}

/**
 * 批量计算多个文件的内容哈希
 */
export async function batchContentHash(
  entries: Record<string, string>
): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const [name, code] of Object.entries(entries)) {
    out[name] = await contentHash(code);
  }
  return out;
}

/**
 * 比较两个内容是否真正不同（哈希级快速比较）
 * 在预览刷新前调用，内容未变则跳过昂贵的编译管线
 */
export async function contentEquals(a: string, b: string): Promise<boolean> {
  if (a === b) return true;
  const [ha, hb] = await Promise.all([contentHash(a), contentHash(b)]);
  return ha === hb;
}
