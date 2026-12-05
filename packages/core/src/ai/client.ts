// AI 聊天流式客户端：OpenAI 兼容（含各家兼容模式）与 Anthropic 两种协议
import type { AiApiKind } from './providers';

export interface AiChatMessageParam {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AiStreamOptions {
  api: AiApiKind;
  baseUrl: string;
  apiKey: string;
  model: string;
  messages: AiChatMessageParam[];
  signal: AbortSignal;
  /** 每收到增量文本回调（流式渲染） */
  onDelta: (text: string) => void;
}

// SSE 逐行解析：从 fetch 流中提取增量文本并累计完整回复
async function readSseStream(
  response: Response,
  signal: AbortSignal,
  onDelta: (text: string) => void,
  extract: (data: string) => string | null
): Promise<string> {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let full = '';

  while (true) {
    if (signal.aborted) {
      reader.cancel().catch(() => {});
      throw new DOMException('已中止', 'AbortError');
    }
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const data = trimmed.slice(5).trim();
      if (!data || data === '[DONE]') continue;
      try {
        const text = extract(data);
        if (text) {
          full += text;
          onDelta(text);
        }
      } catch {
        // 非法 JSON 片段忽略
      }
    }
  }
  return full;
}

async function requestOrThrow(
  url: string,
  init: RequestInit,
  signal: AbortSignal
): Promise<Response> {
  const response = await fetch(url, { ...init, signal });
  if (!response.ok) {
    let detail = '';
    try {
      const text = await response.text();
      try {
        const json = JSON.parse(text);
        detail = json?.error?.message || json?.message || text;
      } catch {
        detail = text;
      }
    } catch {
      // ignore
    }
    throw new Error(
      `请求失败（${response.status}）：${detail.slice(0, 300) || response.statusText}`
    );
  }
  return response;
}

/** 流式对话：返回完整回复文本 */
export async function streamChat(options: AiStreamOptions): Promise<string> {
  const { api, baseUrl, apiKey, model, messages, signal, onDelta } = options;
  const base = baseUrl.replace(/\/+$/, '');

  const extractOpenai = (data: string): string | null => {
    const json = JSON.parse(data);
    return json?.choices?.[0]?.delta?.content ?? null;
  };
  const extractAnthropic = (data: string): string | null => {
    const json = JSON.parse(data);
    if (json?.type === 'content_block_delta' && json?.delta?.text) return json.delta.text;
    return null;
  };

  if (api === 'anthropic') {
    // Anthropic：system 独立字段 + 浏览器直连专用头
    const system = messages
      .filter((m) => m.role === 'system')
      .map((m) => m.content)
      .join('\n');
    const chat = messages.filter((m) => m.role !== 'system');
    const response = await requestOrThrow(
      `${base}/messages`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          // 允许浏览器直连（官方提供的开关头）
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: JSON.stringify({ model, system, messages: chat, max_tokens: 8192, stream: true }),
      },
      signal
    );
    return readSseStream(response, signal, onDelta, extractAnthropic);
  }

  // OpenAI 兼容（OpenAI / DeepSeek / Moonshot / GLM / Qwen / 自定义网关）
  const response = await requestOrThrow(
    `${base}/chat/completions`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ model, messages, stream: true }),
    },
    signal
  );
  return readSseStream(response, signal, onDelta, extractOpenai);
}
