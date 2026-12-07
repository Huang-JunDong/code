// AI 生成结果写入：更新文件存储 + 同步 Monaco 模型 + 触发预览刷新
// 完全复用现有架构（store.files → 编译管线 → srcdoc 预览），不引入新渲染通道
// 变更审查模式：AI 产物先以 pending diff 呈现，逐文件接受后才落盘，且保留撤销快照
import { editor, Uri } from 'monaco-editor';
import { store } from '@/store';
import { File } from '@/compiler';
import { isValidTargetFilename, type ParsedCodeBlock } from './parse';
import { buildPendingChange, type PendingFileChange } from './diff';

export interface ApplyResult {
  applied: string[];
  rejected: { filename: string; reason: string }[];
}

/** 同步 Monaco 模型内容（编辑器视图即时反映写入；新文件由 env 的 watchEffect 建模） */
export function syncMonacoModel(filename: string) {
  const model = editor.getModel(Uri.parse(`file:///${filename}`));
  const code = store.files[filename]?.code ?? '';
  if (model) {
    if (model.getValue() !== code) model.setValue(code);
  }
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

/** 将 AI 生成的文件写入项目（存在则覆盖，不存在则新建） */
export function applyGeneratedFiles(blocks: ParsedCodeBlock[]): ApplyResult {
  const applied: string[] = [];
  const rejected: ApplyResult['rejected'] = [];

  for (const block of blocks) {
    const { filename, code } = block;
    if (!isValidTargetFilename(filename)) {
      rejected.push({ filename, reason: '文件名不合法' });
      continue;
    }
    if (filename === 'import-map.json' && !/^\s*\{/.test(code)) {
      rejected.push({ filename, reason: 'import-map.json 内容不是合法 JSON' });
      continue;
    }
    writeCode(filename, code);
    applied.push(filename);
  }

  if (applied.length) {
    triggerPreviewRefresh();
  }

  return { applied, rejected };
}

/** 由 AI 回复代码块构建待审查变更（diff 已预计算） */
export function buildChangesFromBlocks(blocks: ParsedCodeBlock[]): PendingFileChange[] {
  const changes: PendingFileChange[] = [];
  const rejected: { filename: string; reason: string }[] = [];

  for (const block of blocks) {
    const { filename, code } = block;
    if (!isValidTargetFilename(filename)) {
      rejected.push({ filename, reason: '文件名不合法' });
      continue;
    }
    if (filename === 'import-map.json') {
      try {
        JSON.parse(code);
      } catch {
        rejected.push({ filename, reason: 'import-map.json 内容不是合法 JSON' });
        continue;
      }
    }
    const oldCode = store.files[filename]?.code ?? null;
    changes.push(buildPendingChange(filename, oldCode, code));
  }

  return changes;
}

/** 接受单个待审查变更：写入文件 + 同步编辑器 + 刷新预览，并记录撤销快照 */
export function acceptChange(change: PendingFileChange): void {
  if (change.state !== 'pending') return;
  writeCode(change.filename, change.newCode);
  change.state = 'accepted';
  triggerPreviewRefresh();
}

/** 撤销一组已接受的变更：恢复写入前内容（新建文件则移除） */
export function revertChanges(
  prev: { filename: string; code: string | null }[],
  changes?: PendingFileChange[]
): void {
  for (const item of prev) {
    const model = editor.getModel(Uri.parse(`file:///${item.filename}`));
    if (item.code === null) {
      // AI 新建的文件：移除
      delete store.files[item.filename];
      model?.dispose();
    } else {
      store.files[item.filename].code = item.code;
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

/** 构建系统提示词：携带当前项目上下文 */
export function buildSystemPrompt(): string {
  const files = Object.keys(store.files)
    .map((name) => `- ${name}${name === store.entry ? '（入口）' : ''}`)
    .join('\n');
  const importMap = store.files['import-map.json']?.code ?? '';

  return [
    '你是一个运行在浏览器在线代码编辑器中的网页代码生成助手。当前项目文件：',
    files || '（空项目）',
    importMap
      ? `\n当前 import-map.json（依赖经 import-map 映射 CDN 加载，默认 jsdmirror，历史项目可能为 esm.sh）：\n${importMap}`
      : '',
    '\n规则：',
    '1. 页面入口为 index.html，其中以 <script type="module"> 引入主脚本',
    '2. 第三方依赖通过 import-map 映射（默认 jsdmirror CDN，沿用现有映射的主机名），不得假设 npm 安装可用',
    '3. 需要修改或新增文件时，输出该文件的【完整内容】，并用带文件名的代码块标注，格式：```语言:文件名',
    '4. 只输出需要修改或新增的文件，不要输出未变更的文件',
    '5. 每个代码块前用一句话说明改动',
    '6. 回答使用中文',
  ]
    .filter(Boolean)
    .join('\n');
}
