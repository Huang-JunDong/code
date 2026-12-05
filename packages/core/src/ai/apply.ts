// AI 生成结果写入：更新文件存储 + 同步 Monaco 模型 + 触发预览刷新
// 完全复用现有架构（store.files → 编译管线 → srcdoc 预览），不引入新渲染通道
import { editor, Uri } from 'monaco-editor';
import { store } from '@/store';
import { File } from '@/compiler';
import { isValidTargetFilename, type ParsedCodeBlock } from './parse';

export interface ApplyResult {
  applied: string[];
  rejected: { filename: string; reason: string }[];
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
    if (filename === 'import-map.json' && !looksLikeImportMap(code)) {
      rejected.push({ filename, reason: 'import-map.json 内容不是合法 JSON' });
      continue;
    }

    const existing = store.files[filename];
    if (existing) {
      existing.code = code;
    } else {
      store.files[filename] = new File(filename, code);
    }
    applied.push(filename);
  }

  if (applied.length) {
    syncMonacoModels(applied);
    // 触发预览刷新（现有机制：工具栏刷新按钮同款）
    store.rerenderID++;
    // 展示最后一个被修改的文件
    store.activeFile = applied[applied.length - 1];
  }

  return { applied, rejected };
}

function looksLikeImportMap(code: string): boolean {
  try {
    const parsed = JSON.parse(code);
    return parsed && typeof parsed === 'object' && ('imports' in parsed || 'scopes' in parsed);
  } catch {
    return false;
  }
}

/** 同步 Monaco 模型内容（编辑器视图即时反映 AI 写入；新文件由 env 的 watchEffect 建模） */
function syncMonacoModels(filenames: string[]) {
  for (const name of filenames) {
    const model = editor.getModel(Uri.parse(`file:///${name}`));
    const code = store.files[name]?.code ?? '';
    if (model && model.getValue() !== code) {
      model.setValue(code);
    }
  }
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
    importMap ? `\n当前 import-map.json（依赖从 esm.sh CDN 加载）：\n${importMap}` : '',
    '\n规则：',
    '1. 页面入口为 index.html，其中以 <script type="module"> 引入主脚本',
    '2. 第三方依赖通过 import-map 映射（esm.sh），不得假设 npm 安装可用',
    '3. 需要修改或新增文件时，输出该文件的【完整内容】，并用带文件名的代码块标注，格式：```语言:文件名',
    '4. 只输出需要修改或新增的文件，不要输出未变更的文件',
    '5. 每个代码块前用一句话说明改动',
    '6. 回答使用中文',
  ]
    .filter(Boolean)
    .join('\n');
}
