// 发给模型的对话历史构建（纯函数）
import type { AiChatMessage } from './store';
import type { AiChatMessageParam } from './client';

/** 旧版本把中止标记直接拼在回答末尾（无 aborted 字段），按文本特征兼容识别 */
const LEGACY_ABORTED_RE = /\n*（已中止）\s*$/;

/**
 * 取最近 limit 条历史消息。exclude 传入本轮的提问与回答占位（它们会单独追加，不能重复）。
 * 失败 / 被中止 / 内容为空的回答不进入上下文：
 * - 旧实现把报错文案写进回答内容，下一次提问时模型会看到"自己说过"一句"请求出错：…"
 * - 半截回答同样会误导模型
 * 丢掉回答时连同对应的那条提问一起丢，避免历史里出现连续两条 user 消息
 */
export function buildHistory(
  messages: AiChatMessage[],
  exclude: AiChatMessage | AiChatMessage[],
  limit = 10
): AiChatMessageParam[] {
  const skipped = Array.isArray(exclude) ? exclude : [exclude];
  const kept: AiChatMessageParam[] = [];
  for (const m of messages) {
    if (skipped.includes(m)) continue;
    const unusable =
      m.role === 'assistant' &&
      (m.failed || m.aborted || !m.content.trim() || LEGACY_ABORTED_RE.test(m.content));
    if (unusable) {
      if (kept[kept.length - 1]?.role === 'user') kept.pop();
      continue;
    }
    kept.push({ role: m.role, content: m.content });
  }
  return kept.slice(-limit);
}
