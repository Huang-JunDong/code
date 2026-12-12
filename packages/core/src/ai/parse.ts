// AI 回复解析：从助手消息中提取带文件名的代码块与纯文本说明
import { hasInvalidFilenameChar, hasSupportedExtension } from '@/utils/filename';

export interface ParsedCodeBlock {
  /** 代码语言标注（可能为空） */
  lang: string;
  /** 代码块标注的目标文件名（无文件名的块不参与写入） */
  filename: string;
  code: string;
}

export interface ParsedAiReply {
  /** 不含代码块的说明文本（去除围栏后剩余段落拼接） */
  text: string;
  /** 提取到的代码块（按出现顺序） */
  blocks: ParsedCodeBlock[];
}

// ```ts:main.ts  |  ```vue:src/App.vue  |  ```html:index.html
/**
 * 围栏代码块：开头至少 3 个反引号，结束围栏不能短于开头（CommonMark 规则）。
 * 代码内容里本身含有 ``` 时（比如模板字符串里写 Markdown），模型把外层围栏写成 4 个以上的反引号即可。
 * 此前只认恰好 3 个：这类代码会在内部的 ``` 处被截断，截出来的半截还是一张合法卡片，可以被接受写入
 */
const FENCED_BLOCK_SOURCE = /(`{3,})([\w+-]*)(?::([^`\n]+))?\n([\s\S]*?)\1`*/g;
const FENCED_BLOCK_RE = new RegExp(FENCED_BLOCK_SOURCE.source, 'g');

/**
 * 文件名合法性：平铺文件名，字符与扩展名规则与文件栏「新建/重命名」完全一致；
 * 另外禁止隐藏文件与连续点号（`..` 路径穿越写法）
 */
export function isValidTargetFilename(name: string): boolean {
  if (!name || hasInvalidFilenameChar(name)) return false;
  if (name.startsWith('.') || name.includes('..')) return false;
  return hasSupportedExtension(name);
}

export function parseAiReply(content: string): ParsedAiReply {
  const blocks: ParsedCodeBlock[] = [];
  const text = content.replace(
    FENCED_BLOCK_RE,
    (match, _fence: string, lang: string, filename: string, code: string) => {
      const name = (filename ?? '').trim();
      if (name && isValidTargetFilename(name)) {
        blocks.push({ lang: (lang ?? '').trim(), filename: name, code: code.replace(/\n$/, '') });
        // 提取为文件的代码块从说明文本中移除
        return '';
      }
      // 无文件名的块视为示例代码，保留在聊天文本中展示
      return match;
    }
  );

  return { text: text.replace(/\n{3,}/g, '\n\n').trim(), blocks };
}

// ---------- 消息分段渲染（聊天 UI 用） ----------

export type MessageSegment =
  | { type: 'text'; text: string }
  | {
      type: 'code';
      lang: string;
      filename: string;
      code: string;
      /** 流式中尚未闭合的代码块 */
      streaming?: boolean;
      /** 代码围栏未闭合（回答在此处仍在生成，或被中止 / 中断）——内容不完整，不可写入 */
      incomplete?: boolean;
    };

/**
 * 将助手消息拆分为文本段与代码段（聊天界面按段渲染）。
 * 与 parseAiReply 不同：无文件名的代码块也作为代码段渲染（带样式），
 * 且在流式传输中容忍未闭合的代码围栏（尾部视作"仍在生成"的代码块）。
 * streaming 为 false 时（已停止/已失败/已完成）未闭合的围栏只是普通代码块，
 * 不能再显示成"生成中"。
 */
export function parseMessageSegments(content: string, streaming = true): MessageSegment[] {
  const segments: MessageSegment[] = [];
  const re = new RegExp(FENCED_BLOCK_SOURCE.source, 'g');
  let last = 0;
  let match: RegExpExecArray | null;

  while ((match = re.exec(content)) !== null) {
    if (match.index > last) {
      segments.push({ type: 'text', text: content.slice(last, match.index) });
    }
    const name = (match[3] ?? '').trim();
    segments.push({
      type: 'code',
      lang: (match[2] ?? '').trim(),
      filename: name,
      code: match[4].replace(/\n$/, ''),
    });
    last = match.index + match[0].length;
  }

  // 尾部：优先识别未闭合的流式代码围栏（```lang:file\ncode…）
  const tail = content.slice(last);
  if (tail.trim()) {
    const fenceAt = tail.indexOf('```');
    if (fenceAt === -1) {
      segments.push({ type: 'text', text: tail });
    } else {
      const before = tail.slice(0, fenceAt);
      if (before.trim()) segments.push({ type: 'text', text: before });
      const rest = tail.slice(fenceAt + 3);
      const nl = rest.indexOf('\n');
      // 未闭合的围栏只有在该消息确实还在生成时才标记为"生成中"
      const header = (nl === -1 ? rest : rest.slice(0, nl)).trim();
      const code = nl === -1 ? '' : rest.slice(nl + 1);
      const headerMatch = header.match(/^([\w+-]*)(?::([^`\s]+))?$/);
      segments.push({
        type: 'code',
        lang: headerMatch?.[1] ?? '',
        filename: (headerMatch?.[2] ?? '').trim(),
        code,
        incomplete: true,
        ...(streaming ? { streaming: true } : {}),
      });
    }
  }

  return segments;
}
