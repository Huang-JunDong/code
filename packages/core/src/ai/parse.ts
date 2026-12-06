// AI 回复解析：从助手消息中提取带文件名的代码块与纯文本说明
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
const FENCED_BLOCK_RE = /```([\w+-]*)(?::([^`\n]+))?\n([\s\S]*?)```/g;

/** 文件名合法性：平铺文件名（与文件栏一致），禁止路径穿越/目录分隔/空白 */
export function isValidTargetFilename(name: string): boolean {
  if (!name) return false;
  if (/[\\/\s]/.test(name)) return false;
  if (name.includes('..')) return false;
  return /^[\w\u4e00-\u9fa5.-]+\.[A-Za-z0-9]+$/.test(name);
}

export function parseAiReply(content: string): ParsedAiReply {
  const blocks: ParsedCodeBlock[] = [];
  const text = content.replace(
    FENCED_BLOCK_RE,
    (match, lang: string, filename: string, code: string) => {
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
    };

/**
 * 将助手消息拆分为文本段与代码段（聊天界面按段渲染）。
 * 与 parseAiReply 不同：无文件名的代码块也作为代码段渲染（带样式），
 * 且容忍流式传输中的未闭合代码围栏（尾部视作流式代码块）。
 */
export function parseMessageSegments(content: string): MessageSegment[] {
  const segments: MessageSegment[] = [];
  const re = /```([\w+-]*)(?::([^`\n]+))?\n([\s\S]*?)```/g;
  let last = 0;
  let match: RegExpExecArray | null;

  while ((match = re.exec(content)) !== null) {
    if (match.index > last) {
      segments.push({ type: 'text', text: content.slice(last, match.index) });
    }
    const name = (match[2] ?? '').trim();
    segments.push({
      type: 'code',
      lang: (match[1] ?? '').trim(),
      filename: name,
      code: match[3].replace(/\n$/, ''),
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
      const header = (nl === -1 ? rest : rest.slice(0, nl)).trim();
      const code = nl === -1 ? '' : rest.slice(nl + 1);
      const headerMatch = header.match(/^([\w+-]*)(?::([\w./-]+))?$/);
      segments.push({
        type: 'code',
        lang: headerMatch?.[1] ?? '',
        filename: headerMatch?.[2] ?? '',
        code,
        streaming: true,
      });
    }
  }

  return segments;
}
