// AI 聊天流式客户端：OpenAI 兼容（含各家兼容模式）与 Anthropic 两种协议
// 可靠性：连接 30s 超时（收到响应头即解除）、流式空闲 60s 超时、
// 未收到任何数据且错误可重试时自动重试一次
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

/** 服务商返回非 2xx 状态码；status 供调用方判断是否值得重试 */
export interface AiHttpError extends Error {
  status: number;
}

/**
 * 流进行中服务商下发错误（HTTP 状态是 200，错误藏在数据里）。
 * 常见于中转网关：限流、欠费、内容审查中断等。不停下来的话，半截回答会被当成正常完成。
 */
export interface AiStreamError extends Error {
  name: 'AiStreamError';
  /** 服务商给的错误类型 / 代码 */
  code?: string;
}

/** name 固定为 TimeoutError：连接超时 / 流式空闲超时 */
export interface AiTimeoutError extends Error {
  name: 'TimeoutError';
}

const CONNECT_TIMEOUT = 30000;
const IDLE_TIMEOUT = 60000;

interface AiStreamCallbacks {
  onDelta: (text: string) => void;
  /** 收到响应头：连接已建立，连接超时解除、空闲计时开始 */
  onConnected: () => void;
  /** 收到任意数据（含 SSE 注释、思考过程等非正文事件）：刷新空闲计时 */
  onActivity: () => void;
}

/**
 * 中止 fetch 时应当抛出的原因。
 * signal.reason 是 abort(reason) 传入的对象；未传 reason 的中止（用户主动停止）
 * 统一为 AbortError，调用方据此区分「用户停止」与「超时被掐断」。
 */
function abortReasonOf(signal: AbortSignal): Error {
  return signal.reason instanceof Error ? signal.reason : new DOMException('已中止', 'AbortError');
}

export function isAiHttpError(error: unknown): error is AiHttpError {
  return error instanceof Error && (error as AiHttpError).status !== undefined;
}

export function isAiTimeoutError(error: unknown): error is AiTimeoutError {
  return error instanceof Error && error.name === 'TimeoutError';
}

export function isAiStreamError(error: unknown): error is AiStreamError {
  return error instanceof Error && error.name === 'AiStreamError';
}

function timeoutError(message: string): AiTimeoutError {
  const e = new Error(message) as AiTimeoutError;
  e.name = 'TimeoutError';
  return e;
}

function httpError(status: number, detail: string): AiHttpError {
  const e = new Error(`请求失败（${status}）：${detail}`) as AiHttpError;
  e.name = 'AiHttpError';
  e.status = status;
  return e;
}

/**
 * 流里的错误事件：
 * - OpenAI 兼容格式：`{"error":{"message":"…","type":"…","code":"…"}}`（error 也可能是字符串）
 * - Anthropic：`{"type":"error","error":{"type":"overloaded_error","message":"…"}}`
 * 不是错误事件返回 null。
 */
function streamErrorOf(json: unknown): { detail: string; code?: string } | null {
  if (!json || typeof json !== 'object') return null;
  const record = json as Record<string, unknown>;
  const error = record.type === 'error' ? (record.error ?? record) : record.error;
  if (!error) return null;
  if (typeof error === 'string') {
    return { detail: error.trim().slice(0, 300) || '未知错误' };
  }
  if (typeof error !== 'object') return null;
  const { message, type, code } = error as Record<string, unknown>;
  const detail = typeof message === 'string' && message.trim() ? message.trim() : '';
  if (!detail && !type && !code) return null;
  return {
    detail: (detail || '未知错误').slice(0, 300),
    code: [type, code].find((value): value is string => typeof value === 'string' && !!value),
  };
}

function streamError(detail: string, code?: string): AiStreamError {
  const e = new Error(`模型服务返回错误：${detail}`) as AiStreamError;
  e.name = 'AiStreamError';
  e.code = code;
  return e;
}

/** 4xx 中只有 408/429 值得原样重试；其余（密钥错误、参数错误等）重试只会再失败一次 */
function isRetryable(error: unknown): boolean {
  return !isAiHttpError(error) || error.status === 408 || error.status === 429;
}

/** 从服务商的错误响应体里提取可读信息（各家字段命名不一），提取不到再回退为原始文本 */
async function errorDetail(response: Response): Promise<string> {
  let text: string;
  try {
    text = (await response.text()).slice(0, 2000);
  } catch {
    return response.statusText || '请求失败';
  }
  try {
    const json = JSON.parse(text);
    const message =
      json?.error?.message ??
      json?.message ??
      (typeof json?.error === 'string' ? json.error : null) ??
      json?.msg;
    if (typeof message === 'string' && message.trim()) return message.trim().slice(0, 300);
  } catch {
    // 非 JSON 响应体
  }
  return text.trim().slice(0, 300) || response.statusText || '请求失败';
}

/** 把异常翻译成面向用户的提示（网络/跨域、超时、HTTP 错误） */
export function describeAiError(error: unknown): string {
  const err = error as Error | undefined;
  if (!err) return '请求失败';
  if (isAiTimeoutError(err) || isAiHttpError(err)) return err.message;
  // fetch 的网络层失败统一表现为 TypeError（Failed to fetch / network error / Load failed），
  // 无法区分断网与跨域被拦截，两种可能都提示出来
  if (err instanceof TypeError || /fetch|network/i.test(err.message)) {
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    return offline
      ? '当前浏览器处于离线状态，请检查网络后重试'
      : '无法连接到模型服务商：网络不可达，或该服务商不允许浏览器直接跨域访问（可在配置中把接口地址换为中转网关）';
  }
  return err.message || String(error);
}

async function readSseStream(
  response: Response,
  controller: AbortController,
  callbacks: AiStreamCallbacks,
  extract: (json: unknown) => string | null
): Promise<string> {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let full = '';

  const consume = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) return;
    const data = trimmed.slice(5).trim();
    if (!data || data === '[DONE]') return;
    let json: unknown;
    try {
      json = JSON.parse(data);
    } catch {
      // 非法 JSON 片段忽略
      return;
    }
    // 服务商在流里报错：立刻停，不能把已经收到的半截当成完整回答
    const failure = streamErrorOf(json);
    if (failure) {
      reader.cancel().catch(() => {});
      throw streamError(failure.detail, failure.code);
    }
    const text = extract(json);
    if (text) {
      full += text;
      callbacks.onDelta(text);
    }
  };

  while (true) {
    if (controller.signal.aborted) {
      reader.cancel().catch(() => {});
      throw abortReasonOf(controller.signal);
    }
    let chunk: ReadableStreamReadResult<Uint8Array>;
    try {
      chunk = await reader.read();
    } catch (error) {
      // 中止 fetch 时，浏览器对"正在读取的响应体"抛出的是通用 AbortError，
      // 而不是 abort(reason) 传入的原因。此处还原成真实原因（如超时），
      // 否则调用方无法区分「用户主动停止」与「超时被掐断」
      if (controller.signal.aborted) throw abortReasonOf(controller.signal);
      throw error;
    }
    if (chunk.done) {
      // 流结束：把解码器和缓冲区里的残留处理掉。
      // 有些网关的最后一个事件不带结尾换行，不处理的话这一段增量会丢
      buffer += decoder.decode();
      if (buffer) consume(buffer);
      break;
    }
    callbacks.onActivity();
    buffer += decoder.decode(chunk.value, { stream: true });

    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) consume(line);
  }
  return full;
}

/** 单次尝试：连接超时在收到响应头时解除，其后由空闲计时器接管 */
async function streamOnce(
  options: AiStreamOptions,
  controller: AbortController,
  callbacks: AiStreamCallbacks
): Promise<string> {
  const { api, baseUrl, apiKey, model, messages } = options;
  const base = baseUrl.replace(/\/+$/, '');
  const extractOpenai = (json: unknown): string | null => {
    const delta = (json as { choices?: Array<{ delta?: { content?: string | null } }> })
      ?.choices?.[0]?.delta;
    return delta?.content ?? null;
  };
  const extractAnthropic = (json: unknown): string | null => {
    const event = json as { type?: string; delta?: { text?: string } };
    if (event?.type === 'content_block_delta' && event?.delta?.text) return event.delta.text;
    return null;
  };

  let response: Response;
  if (api === 'anthropic') {
    const system = messages
      .filter((m) => m.role === 'system')
      .map((m) => m.content)
      .join('\n');
    const chat = messages.filter((m) => m.role !== 'system');
    response = await fetch(`${base}/messages`, {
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
  } else {
    response = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ model, messages, stream: true }),
      signal: controller.signal,
    });
  }
  // 连接已建立：从这一刻起"多久没收到数据"才是有效的超时依据
  callbacks.onConnected();
  if (!response.ok) {
    throw httpError(response.status, await errorDetail(response));
  }
  return readSseStream(
    response,
    controller,
    callbacks,
    api === 'anthropic' ? extractAnthropic : extractOpenai
  );
}

/**
 * 流式对话。
 * - 连接超时 30s：仅在收到响应头之前计时，长回答不会因为总耗时长而被掐断
 * - 空闲超时 60s：连接建立后任意 60s 没有收到数据则中止（推理模型的思考事件同样算数据）
 * - 自动重试：仅当本次尝试「一个字节都没收到」且错误可重试时，重试一次
 */
export async function streamChat(options: AiStreamOptions): Promise<string> {
  let attempt = 0;

  while (true) {
    const controller = new AbortController();
    const relayAbort = () => controller.abort();
    options.signal.addEventListener('abort', relayAbort, { once: true });

    // 本次尝试是否收到过任何数据：收到过说明服务商已在处理，不能再重试（会重复计费）
    let received = false;
    let connectTimer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
      controller.abort(timeoutError('连接超时（30 秒内未收到响应）'));
    }, CONNECT_TIMEOUT);
    let idleTimer: ReturnType<typeof setTimeout> | null = null;
    const armIdle = () => {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        controller.abort(timeoutError('响应中断（60 秒无数据）'));
      }, IDLE_TIMEOUT);
    };

    const callbacks: AiStreamCallbacks = {
      onDelta: options.onDelta,
      onConnected: () => {
        if (connectTimer) {
          clearTimeout(connectTimer);
          connectTimer = null;
        }
        armIdle();
      },
      onActivity: () => {
        received = true;
        armIdle();
      },
    };

    try {
      return await streamOnce(options, controller, callbacks);
    } catch (error) {
      // 计时器触发的中止：还原为真实原因（超时）。浏览器在流式读取阶段抛出的是
      // 通用 AbortError，不还原就会被调用方当成"用户主动停止"而静默吞掉
      const cause =
        !options.signal.aborted &&
        controller.signal.aborted &&
        controller.signal.reason instanceof Error
          ? controller.signal.reason
          : error;
      if (options.signal.aborted || received || attempt >= 1 || !isRetryable(cause)) {
        throw cause;
      }
      attempt++;
    } finally {
      options.signal.removeEventListener('abort', relayAbort);
      if (connectTimer) clearTimeout(connectTimer);
      if (idleTimer) clearTimeout(idleTimer);
    }
  }
}
