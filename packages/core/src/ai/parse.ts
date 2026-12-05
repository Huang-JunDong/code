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
