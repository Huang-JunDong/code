// AI 变更的审查逻辑（纯函数，不依赖全局 store 与编辑器，便于单测）。
// 由回复代码块构建待审查变更、判断变更是否过期、撤销删除时挑选回退文件
import { isValidTargetFilename, type ParsedCodeBlock } from './parse';
import { buildPendingChange, type PendingFileChange } from './diff';
import type { FileSource } from './prompt';

export interface RejectedBlock {
  filename: string;
  /** 未进入审查列表的原因（展示给用户，而不是静默丢弃） */
  reason: string;
}

export interface BuildChangesResult {
  changes: PendingFileChange[];
  rejected: RejectedBlock[];
}

/** 判断是否为项目入口配置文件 import-map.json（内容必须是合法 JSON） */
const isImportMap = (filename: string) => filename === 'import-map.json';

/**
 * 由 AI 回复中的代码块构建待审查变更。
 * - 同一文件出现多个代码块：保留第一个（模型的最终意图无法判定，全部应用会互相覆盖）
 * - 内容与现有文件完全相同：不生成卡片（没有可审查的差异）
 * - 文件名不合法 / import-map.json 不是合法 JSON：拒绝并给出原因
 */
export function buildChangesFromBlocks(
  blocks: ParsedCodeBlock[],
  files: FileSource
): BuildChangesResult {
  const changes: PendingFileChange[] = [];
  const rejected: RejectedBlock[] = [];
  const seen = new Set<string>();

  for (const block of blocks) {
    const { filename, code } = block;
    if (!isValidTargetFilename(filename)) {
      rejected.push({ filename, reason: '文件名不合法或文件类型不受支持' });
      continue;
    }
    if (seen.has(filename)) {
      rejected.push({ filename, reason: '同一文件出现了多个代码块，已保留第一个' });
      continue;
    }
    seen.add(filename);
    if (isImportMap(filename)) {
      try {
        JSON.parse(code);
      } catch {
        rejected.push({ filename, reason: 'import-map.json 内容不是合法 JSON' });
        continue;
      }
    }
    const oldCode = files[filename]?.code ?? null;
    if (oldCode === code) continue;
    changes.push(buildPendingChange(filename, oldCode, code));
  }

  return { changes, rejected };
}

/**
 * 变更是否已过期：AI 生成回答之后，目标文件又被改动过（用户手动编辑，
 * 或同一文件的其他变更先被接受）。过期变更展示的 diff 已不代表真实差异，
 * 接受它会静默覆盖这些改动，调用方应先向用户确认。
 */
export function isStaleChange(change: PendingFileChange, currentCode: string | null): boolean {
  if (change.state !== 'pending') return false;
  return currentCode !== change.oldCode;
}

/**
 * 撤销新建文件 / 删除文件后的回退目标：优先入口文件，否则剩余文件里的第一个。
 * 没有任何剩余文件时返回 null（调用方保持现状）。
 */
export function pickFallbackFile(
  removing: Set<string>,
  fileNames: string[],
  entry: string
): string | null {
  const remaining = fileNames.filter((name) => !removing.has(name));
  if (entry && remaining.includes(entry)) return entry;
  return remaining[0] ?? null;
}
