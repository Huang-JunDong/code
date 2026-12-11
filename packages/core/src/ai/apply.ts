// AI 生成结果写入：更新文件存储 + 同步 Monaco 模型 + 触发预览刷新
// 完全复用现有架构（store.files → 编译管线 → srcdoc 预览），不引入新渲染通道
// 变更审查模式：AI 产物先以 pending diff 呈现，逐文件接受后才落盘，且保留撤销快照
import { editor, Uri } from 'monaco-editor';
import { store } from '@/store';
import { File } from '@/compiler';
import type { ParsedCodeBlock } from './parse';
import type { PendingFileChange } from './diff';
import {
  buildChangesFromBlocks as buildChanges,
  isStaleChange,
  pickFallbackFile,
  type BuildChangesResult,
} from './review';
import { buildSystemPromptText } from './prompt';

const modelOf = (filename: string) => editor.getModel(Uri.parse(`file:///${filename}`));

/**
 * 以"独立的一步可撤销编辑"整体替换模型内容。
 * - 不用 setValue：setValue 会清空模型的撤销栈——AI 写入当前文件后用户按 Ctrl+Z
 *   既撤不回这次修改，自己之前的编辑历史也一并丢失
 * - 前后各打一个撤销步边界：Monaco 会把新编辑追加进"仍未闭合"的上一步
 *   （用户正在连续输入时那一步是开着的），不打边界的话按一次 Ctrl+Z
 *   会把 AI 的写入和用户刚才的输入一起撤掉；写完之后也不让后续输入并进这一步
 */
function replaceModelContent(model: editor.ITextModel, code: string) {
  if (model.getValue() === code) return;
  model.pushStackElement();
  model.pushEditOperations([], [{ range: model.getFullModelRange(), text: code }], () => null);
  model.pushStackElement();
}

/** 同步 Monaco 模型内容（编辑器视图即时反映写入；新文件由 env 的 watchEffect 建模） */
export function syncMonacoModel(filename: string) {
  const model = modelOf(filename);
  if (model) replaceModelContent(model, store.files[filename]?.code ?? '');
}

function writeCode(filename: string, code: string) {
  const existing = store.files[filename];
  if (existing) {
    existing.code = code;
  } else {
    store.files[filename] = new File(filename, code);
  }
  syncMonacoModel(filename);
}

/** 触发预览刷新（现有机制：工具栏刷新按钮同款） */
export function triggerPreviewRefresh() {
  store.rerenderID++;
}

/** 由 AI 回复代码块构建待审查变更（diff 已预计算）；无法写入的块给出原因 */
export function buildChangesFromBlocks(blocks: ParsedCodeBlock[]): BuildChangesResult {
  return buildChanges(blocks, store.files);
}

/** 变更是否已过期：目标文件在 AI 生成回答之后又被改动过 */
export function isStale(change: PendingFileChange): boolean {
  return isStaleChange(change, store.files[change.filename]?.code ?? null);
}

/**
 * 接受单个待审查变更：写入文件 + 同步编辑器 + 刷新预览。
 * 变更已过期时默认拒绝写入（返回 false），调用方确认覆盖后以 force 再调用
 */
export function acceptChange(
  change: PendingFileChange,
  options: { force?: boolean } = {}
): boolean {
  if (change.state !== 'pending') return false;
  if (!options.force && isStale(change)) return false;
  writeCode(change.filename, change.newCode);
  change.state = 'accepted';
  triggerPreviewRefresh();
  return true;
}

/** 撤销一组已接受的变更：恢复写入前内容（AI 新建的文件则移除） */
export function revertChanges(
  prev: { filename: string; code: string | null }[],
  changes?: PendingFileChange[]
): void {
  // 被移除的文件若正是当前打开的文件，必须先切走再删（与文件栏手动删除一致）：
  // 否则编辑器挂着已销毁的模型，整个编辑区会变成空白
  const removing = new Set(prev.filter((item) => item.code === null).map((item) => item.filename));
  if (removing.has(store.activeFile)) {
    const fallback = pickFallbackFile(removing, Object.keys(store.files), store.entry);
    if (fallback) store.activeFile = fallback;
  }

  for (const item of prev) {
    if (item.code === null) {
      // AI 新建的文件：移除
      delete store.files[item.filename];
      modelOf(item.filename)?.dispose();
    } else {
      // 撤销前该文件被手动删掉的情况：按原内容恢复
      if (!store.files[item.filename]) {
        store.files[item.filename] = new File(item.filename, item.code);
      } else {
        store.files[item.filename].code = item.code;
      }
      syncMonacoModel(item.filename);
    }
  }
  if (changes) {
    for (const c of changes) {
      if (c.state === 'accepted') c.state = 'pending';
    }
  }
  triggerPreviewRefresh();
}

/** 构建系统提示词：携带当前项目上下文（文件清单、import-map、现有文件内容） */
export function buildSystemPrompt(): string {
  return buildSystemPromptText({
    files: store.files,
    entry: store.entry,
    activeFile: store.activeFile,
  });
}
