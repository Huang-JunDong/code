import { describe, it, expect } from 'vitest';
import { buildHistory } from './history';
import type { AiChatMessage } from './store';

const user = (content: string): AiChatMessage => ({ role: 'user', content });
const assistant = (content: string, extra: Partial<AiChatMessage> = {}): AiChatMessage => ({
  role: 'assistant',
  content,
  ...extra,
});

describe('buildHistory 对话历史构建', () => {
  it('正常的问答原样进入历史', () => {
    const history = buildHistory([user('问一'), assistant('答一'), user('问二')], assistant(''));
    expect(history).toEqual([
      { role: 'user', content: '问一' },
      { role: 'assistant', content: '答一' },
      { role: 'user', content: '问二' },
    ]);
  });

  it('当前这轮的空回答占位不进入历史', () => {
    const current = assistant('');
    const history = buildHistory([user('问一'), current], current);
    expect(history).toEqual([{ role: 'user', content: '问一' }]);
  });

  it('与 send() 的实际用法一致：本轮提问与回答占位都排除，提问只在末尾出现一次', () => {
    const q1 = user('问一');
    const a1 = assistant('答一');
    const q2 = user('问二');
    const a2 = assistant('');
    const params = [...buildHistory([q1, a1, q2, a2], [q2, a2]), { role: 'user', content: '问二' }];
    expect(params.filter((m) => m.content === '问二')).toHaveLength(1);
    expect(params).toEqual([
      { role: 'user', content: '问一' },
      { role: 'assistant', content: '答一' },
      { role: 'user', content: '问二' },
    ]);
  });

  it('失败的回答不进入历史，对应的提问一并丢弃', () => {
    const failed = assistant('', { failed: true, error: '请求失败（401）：bad key' });
    const history = buildHistory([user('坏问题'), failed, user('好问题')], assistant(''));
    expect(history).toEqual([{ role: 'user', content: '好问题' }]);
  });

  it('被用户中止的半截回答不进入历史', () => {
    const aborted = assistant('写了一半的代码', { aborted: true });
    const history = buildHistory([user('问一'), aborted, assistant('完整回答')], assistant(''));
    expect(history).toEqual([{ role: 'assistant', content: '完整回答' }]);
  });

  it('旧版本把中止标记拼在内容末尾的数据同样被排除', () => {
    const legacy = assistant('写了一半\n\n（已中止）');
    const history = buildHistory([user('问一'), legacy], assistant(''));
    expect(history).toEqual([]);
  });

  it('只保留最近 limit 条', () => {
    const messages: AiChatMessage[] = [];
    for (let i = 0; i < 8; i++) messages.push(user(`问${i}`), assistant(`答${i}`));
    const history = buildHistory(messages, assistant(''), 4);
    expect(history.map((m) => m.content)).toEqual(['问6', '答6', '问7', '答7']);
  });

  it('不会因为丢弃回答而留下连续两条 user 消息', () => {
    const history = buildHistory(
      [
        user('问一'),
        assistant('', { failed: true }),
        user('问二'),
        assistant('', { failed: true }),
        user('问三'),
      ],
      assistant('')
    );
    expect(history).toEqual([{ role: 'user', content: '问三' }]);
  });
});
