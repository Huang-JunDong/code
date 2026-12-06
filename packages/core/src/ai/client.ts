// AI 聊天流式客户端：OpenAI 兼容（含各家兼容模式）与 Anthropic 两种协议
// 可靠性：连接/响应 30s 超时、流式空闲 60s 超时、未收到任何增量时自动重试一次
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

const CONNECT_TIMEOUT = 30000;
const IDLE_TIMEOUT = 60000;

export interface AiStreamCallbacks {
  onDelta: (text: string) => void;
  /** 空闲计时器刷新（流式期间有数据到达时调用） */
  onActivity: () => void;
}

async function readSseStream(
  response: Response,
  controller: AbortController,
  callbacks: AiStreamCallbacks,
  extract: (data: string) => string | null
): Promise<string> {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let full = '';

  while (true) {
    if (controller.signal.aborted) {
      reader.cancel().catch(() => {});
      throw controller.signal.reason instanceof Error
        ? controller.signal.reason
        : new DOMException('已中止', 'AbortError');
    }
    const { done, value } = await reader.read();
    if (done) break;
    callbacks.onActivity();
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
          callbacks.onDelta(text);
        }
      } catch {
        // 非法 JSON 片段忽略
      }
    }
  }
  return full;
}

function timeoutError(): Error {
  const e = new Error('连接超时（30 秒无响应）');
  e.name = 'TimeoutError';
  return e;
}

/** 单次尝试：连接超时由 controller 触发，流式空闲由 idleTimer 触发 */
async function streamOnce(
  options: AiStreamOptions,
  controller: AbortController,
  callbacks: AiStreamCallbacks
): Promise<string> {
  const { api, baseUrl, apiKey, model, messages } = options;
  const base = baseUrl.replace(/\/+$/, '');
  const signal = controller.signal;

  void signal; // signal 已通过 controller.signal 传递给 fetch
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
    const system = messages
      .filter((m) => m.role === 'system')
      .map((m) => m.content)
      .join('\n');
    const chat = messages.filter((m) => m.role !== 'system');
    const response = await fetch(`${base}/messages`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({ model, system, messages: chat, max_tokens: 8192, stream: true }),
      signal: controller.signal,
    });
    if (!response.ok) {
      let detail: string;
      try {
        detail = (await response.text()).slice(0, 300);
      } catch {
        detail = response.statusText;
      }
      throw new Error(`请求失败（${response.status}）：${detail || response.statusText}`);
    }
    return readSseStream(response, controller, callbacks, extractAnthropic);
  }

  const response = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({ model, messages, stream: true }),
    signal: controller.signal,
  });
  if (!response.ok) {
    let detail: string;
    try {
      detail = (await response.text()).slice(0, 300);
    } catch {
      detail = response.statusText;
    }
    throw new Error(`请求失败（${response.status}）：${detail || response.statusText}`);
  }
  return readSseStream(response, controller, callbacks, extractOpenai);
}

/** 流式对话（带 30s 连接超时、60s 空闲超时、未收到增量时自动重试一次） */
export async function streamChat(options: AiStreamOptions): Promise<string> {
  let attempt = 0;
  let gotDelta: boolean;

  while (true) {
    gotDelta = false;
    const controller = new AbortController();
    const relayAbort = () => controller.abort();
    options.signal.addEventListener('abort', relayAbort, { once: true });

    const connectTimer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
      controller.abort(timeoutError());
    }, CONNECT_TIMEOUT);
    let idleTimer: ReturnType<typeof setTimeout> | null = null;

    const callbacks: AiStreamCallbacks = {
      onDelta: (text) => {
        gotDelta = true;
        options.onDelta(text);
      },
      onActivity: () => {
        if (idleTimer) clearTimeout(idleTimer);
        idleTimer = setTimeout(() => {
          const e = new Error('响应中断（60 秒无数据）');
          e.name = 'TimeoutError';
          controller.abort(e);
        }, IDLE_TIMEOUT);
      },
    };

    try {
      return await streamOnce(options, controller, callbacks);
    } catch (error) {
      // 用户主动中止：直接抛出
      if (options.signal.aborted) throw error;
      // 未收到任何增量内容时不计入失败，允许自动重试一次（避免部分内容重复写入）
      if (gotDelta || attempt >= 1) throw error;
      attempt++;
      continue;
    } finally {
      options.signal.removeEventListener('abort', relayAbort);
      if (connectTimer) clearTimeout(connectTimer);
      if (idleTimer) clearTimeout(idleTimer);
    }
  }
}
