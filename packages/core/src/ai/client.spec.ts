import { describe, it, expect, vi, afterEach } from 'vitest';
import { streamChat, describeAiError, isAiTimeoutError, isAiHttpError } from './client';
import type { AiStreamOptions } from './client';

// 以虚假计时器驱动：SSE 流按给定节奏出数据，直接快进到 30s / 60s 观察超时行为
const encoder = new TextEncoder();

type Piece = [atMs: number, text: string];

/** 模拟 SSE 流：各段在指定时刻发出，发完后关闭（closeAtMs 为 undefined 则不关闭） */
function sseResponse(pieces: Piece[], closeAtMs?: number, signal?: AbortSignal | null) {
  let done = false;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const abort = () => {
        if (done) return;
        done = true;
        // 与浏览器一致：中止后正在读取的响应体以中止原因报错
        controller.error(signal?.reason ?? new DOMException('已中止', 'AbortError'));
      };
      signal?.addEventListener('abort', abort, { once: true });
      if (signal?.aborted) abort();
      pieces.forEach(([at, text]) => {
        setTimeout(() => {
          if (!done) controller.enqueue(encoder.encode(text));
        }, at);
      });
      if (closeAtMs !== undefined) {
        setTimeout(() => {
          if (done) return;
          done = true;
          controller.close();
        }, closeAtMs);
      }
    },
    cancel() {
      done = true;
    },
  });
  return new Response(stream, { status: 200 });
}

const openaiDelta = (content: string) =>
  `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;
const reasoningDelta = () =>
  `data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: '思考中' } }] })}\n\n`;

type MockFetch = ReturnType<typeof vi.fn>;

const lastFetch = () => fetch as unknown as MockFetch;

function makeOptions(onDelta: (text: string) => void = () => {}): AiStreamOptions {
  return {
    api: 'openai',
    baseUrl: 'https://mock.invalid/v1/',
    apiKey: 'test-key',
    model: 'mock',
    messages: [
      { role: 'system', content: '系统提示' },
      { role: 'user', content: '你好' },
    ],
    signal: new AbortController().signal,
    onDelta,
  };
}

/** 把（chunks, 间隔）展开成 Piece 列表：第 i 段在 interval × (i+1) 时发出 */
const evenly = (chunks: string[], intervalMs: number): Piece[] =>
  chunks.map((text, i) => [intervalMs * (i + 1), text]);

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('streamChat 超时', () => {
  it('收到响应头后连接计时器解除：持续出数据的长回答不会在 30 秒被掐断', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const pieces = evenly(
      Array.from({ length: 450 }, (_, i) => openaiDelta(`第${i}段`)),
      100
    );
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) =>
        sseResponse(pieces, 45_100, init.signal as AbortSignal)
      )
    );
    const deltas: string[] = [];
    const pending = streamChat(makeOptions((t) => deltas.push(t)));
    await vi.advanceTimersByTimeAsync(46_000);
    const full = await pending;

    expect(lastFetch()).toHaveBeenCalledTimes(1);
    expect(full).toBe(Array.from({ length: 450 }, (_, i) => `第${i}段`).join(''));
    expect(deltas).toHaveLength(450);
  });

  it('推理模型先思考 35 秒再出正文：只发一次请求且能拿到完整正文', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const pieces = evenly(
      [
        ...Array.from({ length: 175 }, reasoningDelta),
        openaiDelta('正文一'),
        openaiDelta('正文二'),
        'data: [DONE]\n\n',
      ],
      200
    );
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) =>
        sseResponse(pieces, 200 * pieces.length + 10, init.signal as AbortSignal)
      )
    );
    const pending = streamChat(makeOptions());
    await vi.advanceTimersByTimeAsync(37_000);
    const full = await pending;

    expect(lastFetch()).toHaveBeenCalledTimes(1);
    expect(full).toBe('正文一正文二');
  });

  it('响应头迟迟不来：30 秒连接超时（重试一次后仍失败）', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise<Response>((_, reject) => {
            init.signal!.addEventListener('abort', () =>
              reject((init.signal as AbortSignal).reason)
            );
          })
      )
    );
    const pending = streamChat(makeOptions());
    const assertion = expect(pending).rejects.toSatisfy(isAiTimeoutError);
    await vi.advanceTimersByTimeAsync(61_000);
    await assertion;

    expect(lastFetch()).toHaveBeenCalledTimes(2);
  });

  it('连接后超过 60 秒没有任何数据：空闲超时', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) =>
        sseResponse([], undefined, init.signal as AbortSignal)
      )
    );
    const pending = streamChat(makeOptions());
    const assertion = expect(pending).rejects.toMatchObject({
      name: 'TimeoutError',
      message: '响应中断（60 秒无数据）',
    });
    await vi.advanceTimersByTimeAsync(122_000);
    await assertion;
  });

  it('流到一半长时间停顿：抛出的是超时原因而不是通用 AbortError，且已收到数据不重试', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) =>
        sseResponse(
          [
            [100, openaiDelta('半截')],
            [70_100, openaiDelta('迟到的数据')],
          ],
          undefined,
          init.signal as AbortSignal
        )
      )
    );
    const pending = streamChat(makeOptions());
    const assertion = expect(pending).rejects.toMatchObject({
      name: 'TimeoutError',
      message: '响应中断（60 秒无数据）',
    });
    await vi.advanceTimersByTimeAsync(62_000);
    await assertion;

    expect(lastFetch()).toHaveBeenCalledTimes(1);
  });
});

describe('streamChat 重试', () => {
  it('一个字节都没收到就断线：自动重试一次并成功', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockRejectedValueOnce(new TypeError('Failed to fetch'))
        .mockImplementationOnce((_url: string, init: RequestInit) =>
          Promise.resolve(sseResponse([[10, openaiDelta('成功')]], 20, init.signal as AbortSignal))
        )
    );
    const pending = streamChat(makeOptions());
    await vi.advanceTimersByTimeAsync(1_000);

    expect(await pending).toBe('成功');
    expect(lastFetch()).toHaveBeenCalledTimes(2);
  });

  it('4xx（如密钥错误 401）不重试，并提取服务商返回的可读信息', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { message: 'Incorrect API key provided' } }), {
            status: 401,
          })
      )
    );
    const pending = streamChat(makeOptions());
    const caught = pending.catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(1_000);

    const error = (await caught) as Error;
    expect(error).toMatchObject({
      name: 'AiHttpError',
      status: 401,
      message: '请求失败（401）：Incorrect API key provided',
    });
    expect(isAiHttpError(error)).toBe(true);
    expect(lastFetch()).toHaveBeenCalledTimes(1);
  });

  it('用户主动中止：抛出 AbortError，不重试', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) =>
        sseResponse(
          [
            [5_000, openaiDelta('a')],
            [10_000, openaiDelta('b')],
          ],
          undefined,
          init.signal as AbortSignal
        )
      )
    );
    const controller = new AbortController();
    const options = makeOptions();
    options.signal = controller.signal;
    const pending = streamChat(options);
    const assertion = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await vi.advanceTimersByTimeAsync(1_000);
    controller.abort();
    await vi.advanceTimersByTimeAsync(1_000);
    await assertion;

    expect(lastFetch()).toHaveBeenCalledTimes(1);
  });
});

describe('streamChat 协议', () => {
  it('Anthropic：请求发往 /messages，system 单独传递，正文增量按 content_block_delta 拼接', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const events = [
      `event: message_start\ndata: ${JSON.stringify({ type: 'message_start', message: {} })}\n\n`,
      `event: content_block_start\ndata: ${JSON.stringify({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })}\n\n`,
      `event: content_block_delta\ndata: ${JSON.stringify({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '你好' } })}\n\n`,
      `event: content_block_delta\ndata: ${JSON.stringify({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '，世界' } })}\n\n`,
      `event: message_stop\ndata: ${JSON.stringify({ type: 'message_stop' })}\n\n`,
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) =>
        sseResponse(evenly(events, 10), 60, init.signal as AbortSignal)
      )
    );
    const options = makeOptions();
    options.api = 'anthropic';
    const pending = streamChat(options);
    await vi.advanceTimersByTimeAsync(500);

    expect(await pending).toBe('你好，世界');
    const [url, init] = lastFetch().mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://mock.invalid/v1/messages');
    expect(init.headers).toMatchObject({ 'x-api-key': 'test-key' });
    const body = JSON.parse(init.body as string);
    expect(body.system).toBe('系统提示');
    expect(body.messages).toEqual([{ role: 'user', content: '你好' }]);
    expect(body.stream).toBe(true);
  });

  it('接口地址末尾的斜杠不会拼出双斜杠', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) =>
        sseResponse([[10, openaiDelta('ok')]], 20, init.signal as AbortSignal)
      )
    );
    const options = makeOptions();
    options.baseUrl = 'https://mock.invalid/v1///';
    const pending = streamChat(options);
    await vi.advanceTimersByTimeAsync(500);

    expect(await pending).toBe('ok');
    expect((lastFetch().mock.calls[0] as [string])[0]).toBe(
      'https://mock.invalid/v1/chat/completions'
    );
  });
});

describe('streamChat 流内错误与残留数据', () => {
  it('流中途服务商下发 error 事件：立刻报错，不把半截回答当成正常完成，也不重试', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const errorEvent = `data: ${JSON.stringify({ error: { message: 'Rate limit reached', code: 'rate_limit' } })}\n\n`;
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) =>
        sseResponse(
          [
            [100, openaiDelta('前半')],
            [200, errorEvent],
            [300, openaiDelta('出错后的数据不该再被读到')],
          ],
          400,
          init.signal as AbortSignal
        )
      )
    );
    const deltas: string[] = [];
    const pending = streamChat(makeOptions((t) => deltas.push(t)));
    const assertion = expect(pending).rejects.toMatchObject({
      name: 'AiStreamError',
      message: '模型服务返回错误：Rate limit reached',
      code: 'rate_limit',
    });
    await vi.advanceTimersByTimeAsync(1_000);
    await assertion;

    // 已经收到过数据：重试会重复计费
    expect(lastFetch()).toHaveBeenCalledTimes(1);
    expect(deltas.join('')).toBe('前半');
  });

  it('Anthropic 的 error 事件同样识别', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const events = [
      `data: ${JSON.stringify({ type: 'content_block_delta', delta: { text: '开头' } })}\n\n`,
      `data: ${JSON.stringify({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } })}\n\n`,
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) =>
        sseResponse(evenly(events, 10), 40, init.signal as AbortSignal)
      )
    );
    const options = makeOptions();
    options.api = 'anthropic';
    const pending = streamChat(options);
    const assertion = expect(pending).rejects.toMatchObject({
      name: 'AiStreamError',
      code: 'overloaded_error',
      message: '模型服务返回错误：Overloaded',
    });
    await vi.advanceTimersByTimeAsync(200);
    await assertion;
  });

  it('error 字段为空的普通数据片不会被误判成错误', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) =>
        sseResponse(
          [
            [10, `data: {"error": null, "choices": [{"delta": {"content": "正常"}}]}\n\n`],
            [20, openaiDelta('内容')],
          ],
          30,
          init.signal as AbortSignal
        )
      )
    );
    const pending = streamChat(makeOptions());
    await vi.advanceTimersByTimeAsync(200);

    expect(await pending).toBe('正常内容');
  });

  it('最后一个事件不带结尾换行：这段增量不丢', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) =>
        sseResponse(
          [
            [10, 'data: {"choices":[{"delta":{"content":"A"}}]}\n\n'],
            [20, 'data: {"choices":[{"delta":{"content":"B"}}]}'],
          ],
          30,
          init.signal as AbortSignal
        )
      )
    );
    const pending = streamChat(makeOptions());
    await vi.advanceTimersByTimeAsync(200);

    expect(await pending).toBe('AB');
  });

  it('非法 JSON 片段被忽略，不影响后面的内容', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) =>
        sseResponse(
          [
            [10, 'data: {不是合法的 JSON\n\n'],
            [20, openaiDelta('后面')],
          ],
          30,
          init.signal as AbortSignal
        )
      )
    );
    const pending = streamChat(makeOptions());
    await vi.advanceTimersByTimeAsync(200);

    expect(await pending).toBe('后面');
  });
});

describe('describeAiError 提示翻译', () => {
  it('网络层失败提示包含跨域可能', () => {
    expect(describeAiError(new TypeError('Failed to fetch'))).toContain('跨域');
  });

  it('超时与 HTTP 错误原样给出可读信息', () => {
    const timeout = new Error('连接超时（30 秒内未收到响应）');
    timeout.name = 'TimeoutError';
    expect(describeAiError(timeout)).toBe('连接超时（30 秒内未收到响应）');
    const http = new Error('请求失败（401）：bad key') as Error & { status: number };
    http.status = 401;
    expect(describeAiError(http)).toBe('请求失败（401）：bad key');
  });
});
