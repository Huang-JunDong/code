import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { nextTick } from 'vue';
import {
  resolveConfig,
  activeSettings,
  resolveProviderSettings,
  validateProviderSettings,
  hydrateMessages,
  hydrateChange,
} from './store';
import { isRetiredModel } from './providers';
import { buildPendingChange, diffLines, type PendingFileChange } from './diff';

describe('resolveConfig 配置还原', () => {
  it('没有保存过配置：当前服务商是 OpenAI，各家的配置都是空表，生效值取预设', () => {
    const config = resolveConfig(null, null);
    expect(config).toEqual({
      providerId: 'openai',
      providers: {},
      providerKeys: {},
      rememberKey: true,
    });
    expect(activeSettings(config)).toMatchObject({
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-5',
      apiKey: '',
    });
  });

  it('预设服务商下手填的模型 ID 刷新后原样保留（不被"旧模型迁移"替换）', () => {
    const config = resolveConfig(
      {
        providerId: 'deepseek',
        baseUrl: 'https://api.deepseek.com/v1',
        model: 'my-fine-tuned-model',
      },
      null
    );
    expect(activeSettings(config).model).toBe('my-fine-tuned-model');
  });

  it('已停用的旧模型迁移到该供应商默认模型', () => {
    for (const [providerId, model] of [
      ['deepseek', 'deepseek-chat'],
      ['openai', 'gpt-4o'],
      ['moonshot', 'moonshot-v1-8k'],
      ['anthropic', 'claude-3-5-sonnet-20241022'],
      ['zhipu', 'glm-4-plus'],
    ] as const) {
      const config = resolveConfig({ providerId, model }, null);
      const active = activeSettings(config);
      expect(isRetiredModel(providerId, model)).toBe(true);
      expect(active.model).not.toBe(model);
      expect(active.model).toBeTruthy();
    }
  });

  it('仍然有效的非预设模型（如 gpt-4.1）不会被误迁移', () => {
    expect(isRetiredModel('openai', 'gpt-4.1')).toBe(false);
    expect(isRetiredModel('openai', 'gpt-4o-mini')).toBe(false);
    expect(isRetiredModel('openai', 'gpt-5-custom')).toBe(false);
  });

  it('旧格式（只有 apiKey）：密钥归属保存时的服务商', () => {
    const config = resolveConfig(
      { providerId: 'deepseek', model: 'deepseek-v4-pro', apiKey: 'sk-deepseek' },
      null
    );
    expect(activeSettings(config).apiKey).toBe('sk-deepseek');
    expect(config.providerKeys).toEqual({ deepseek: 'sk-deepseek' });
  });

  it('各服务商的密钥相互隔离：切换服务商只带出该服务商自己的密钥', () => {
    const config = resolveConfig(
      {
        providerId: 'openai',
        model: 'gpt-5',
        apiKey: 'sk-openai',
        providerKeys: { openai: 'sk-openai', deepseek: 'sk-deepseek' },
      },
      null
    );
    expect(activeSettings(config).apiKey).toBe('sk-openai');
    const switched = resolveConfig(
      {
        providerId: 'custom',
        baseUrl: 'https://relay.example/v1',
        model: 'm',
        providerKeys: config.providerKeys,
      },
      null
    );
    // 自定义服务商没有保存过密钥 → 留空，而不是沿用 OpenAI 的
    expect(activeSettings(switched).apiKey).toBe('');
    expect(switched.providerKeys.deepseek).toBe('sk-deepseek');
  });

  it('关闭"记住密钥"：密钥只从会话存储恢复，不读 localStorage 里的密钥', () => {
    const config = resolveConfig(
      {
        providerId: 'openai',
        model: 'gpt-5',
        rememberKey: false,
        providerKeys: {},
        apiKey: 'sk-stale',
      },
      { providerKeys: { openai: 'sk-session' } }
    );
    expect(config.rememberKey).toBe(false);
    expect(activeSettings(config).apiKey).toBe('sk-session');
  });

  it('损坏的数据不会导致崩溃：未知服务商回退到自定义', () => {
    const config = resolveConfig({ providerId: 'gone-vendor', model: 123, baseUrl: 42 }, null);
    expect(config.providerId).toBe('custom');
    expect(activeSettings(config)).toMatchObject({ model: '', baseUrl: '' });
  });
});

describe('各服务商单独配置', () => {
  it('每家服务商的地址、模型、密钥各存各的：切换服务商互不覆盖', () => {
    const config = resolveConfig(
      {
        providerId: 'deepseek',
        rememberKey: true,
        providers: {
          openai: { baseUrl: 'https://my-proxy.example/v1', model: 'gpt-5.1' },
          deepseek: { baseUrl: '', model: 'deepseek-flash' },
        },
        providerKeys: { openai: 'sk-openai', deepseek: 'sk-deepseek' },
      },
      null
    );
    expect(activeSettings(config)).toMatchObject({
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-flash',
      apiKey: 'sk-deepseek',
    });
    expect(activeSettings({ ...config, providerId: 'openai' })).toMatchObject({
      baseUrl: 'https://my-proxy.example/v1',
      model: 'gpt-5.1',
      apiKey: 'sk-openai',
    });
  });

  it('留空 = 用预设值；自定义服务商没有预设值', () => {
    expect(resolveProviderSettings('openai', { baseUrl: '', model: '' })).toEqual({
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-5',
    });
    expect(resolveProviderSettings('custom', {})).toEqual({ baseUrl: '', model: '' });
  });

  it('旧格式只有一份地址和模型：归属保存时选中的那一家，其它家用预设值', () => {
    const config = resolveConfig(
      { providerId: 'moonshot', baseUrl: 'https://relay.example/moonshot', model: 'my-kimi' },
      null
    );
    expect(config.providers).toEqual({
      moonshot: { baseUrl: 'https://relay.example/moonshot', model: 'my-kimi' },
    });
    expect(activeSettings({ ...config, providerId: 'qwen' })).toMatchObject({
      baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      model: 'qwen3.7-max',
    });
  });

  it('持久化数据里结构不对的条目按"没填"处理，不影响其它服务商', () => {
    const config = resolveConfig(
      {
        providerId: 'openai',
        providers: {
          openai: { baseUrl: 'https://a.example/v1', model: 'x' },
          bad: 'nope',
          worse: { baseUrl: 1 },
        },
      },
      null
    );
    expect(config.providers).toEqual({
      openai: { baseUrl: 'https://a.example/v1', model: 'x' },
      worse: { baseUrl: '', model: '' },
    });
  });

  it('校验：自定义必须填地址和模型；预设服务商可以留空；地址必须是 http(s) 且不含空格', () => {
    expect(validateProviderSettings('custom', {})).toEqual({
      baseUrl: '请填写接口地址',
      model: '',
    });
    expect(validateProviderSettings('custom', { baseUrl: 'http://localhost:11434/v1' })).toEqual({
      baseUrl: '',
      model: '请填写模型 ID',
    });
    expect(
      validateProviderSettings('custom', { baseUrl: 'http://localhost:11434/v1', model: 'qwen3' })
    ).toEqual({ baseUrl: '', model: '' });
    expect(validateProviderSettings('openai', {})).toEqual({ baseUrl: '', model: '' });
    expect(validateProviderSettings('openai', { baseUrl: 'ftp://x.example' }).baseUrl).toBe(
      '接口地址需以 http:// 或 https:// 开头，且不含空格'
    );
    expect(
      validateProviderSettings('openai', { baseUrl: 'https://a b.example' }).baseUrl
    ).toContain('不含空格');
  });
});

describe('AI 配置落盘', () => {
  const KEY = 'codeplayer_ai_config_v1';
  const SS_KEY = 'codeplayer_ai_config_ss_v1';
  let storage: Record<string, string>;
  let session: Record<string, string>;
  /** 建两个服务商的配置：OpenAI 走自建代理、DeepSeek 用默认地址 */
  const twoProviders = {
    openai: { baseUrl: 'https://proxy.example/v1', model: 'gpt-5.1' },
    deepseek: { baseUrl: '', model: 'deepseek-flash' },
  };

  beforeEach(() => {
    // store 模块在加载时读取 localStorage，每个用例都要一份全新的模块实例
    vi.resetModules();
    storage = {};
    session = {};
    const make = (bag: Record<string, string>) => ({
      getItem: (key: string) => (key in bag ? bag[key] : null),
      setItem: (key: string, value: string) => {
        bag[key] = value;
      },
      removeItem: (key: string) => {
        delete bag[key];
      },
    });
    vi.stubGlobal('localStorage', make(storage));
    vi.stubGlobal('sessionStorage', make(session));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const load = async () => {
    const mod = await import('./store');
    return { mod, active: () => mod.activeSettings(mod.aiConfig) };
  };

  it('保存后各家服务商的地址、模型、密钥都写入本地存储，并保留旧版本认得的冗余字段', async () => {
    const { mod, active } = await load();
    mod.saveAiConfig({
      providerId: 'deepseek',
      rememberKey: true,
      providers: { ...twoProviders },
      providerKeys: { openai: ' sk-openai ', deepseek: 'sk-deepseek', custom: '   ' },
    });
    await nextTick();
    expect(storage[KEY]).toBeDefined();
    const saved = JSON.parse(storage[KEY]);
    expect(saved).toMatchObject({
      providerId: 'deepseek',
      rememberKey: true,
      providers: twoProviders,
      providerKeys: { openai: 'sk-openai', deepseek: 'sk-deepseek' },
      // 冗余字段 = 当前这家（DeepSeek）的生效值；地址留空所以是预设地址
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-flash',
      apiKey: 'sk-deepseek',
    });
    expect(active()).toMatchObject({
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-flash',
      apiKey: 'sk-deepseek',
    });
  });

  it('切换服务商：生效值换成那一家的，各家自己保存的配置原样不动', async () => {
    const { mod, active } = await load();
    mod.saveAiConfig({
      providerId: 'deepseek',
      rememberKey: true,
      providers: { ...twoProviders },
      providerKeys: { openai: 'sk-openai', deepseek: 'sk-deepseek' },
    });
    await nextTick();
    mod.switchAiProvider('openai');
    await nextTick();
    expect(active()).toMatchObject({
      baseUrl: 'https://proxy.example/v1',
      model: 'gpt-5.1',
      apiKey: 'sk-openai',
    });
    const saved = JSON.parse(storage[KEY]);
    expect(saved.providerId).toBe('openai');
    expect(saved.providers).toEqual(twoProviders);
    // 切回去还是 DeepSeek 自己的那一套
    mod.switchAiProvider('deepseek');
    await nextTick();
    expect(active()).toMatchObject({
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-flash',
      apiKey: 'sk-deepseek',
    });
  });

  it('关闭"记住密钥"：密钥只写会话存储，本地存储不落任何密钥，各家的地址和模型照常保存', async () => {
    const { mod } = await load();
    mod.saveAiConfig({
      providerId: 'openai',
      rememberKey: false,
      providers: { ...twoProviders },
      providerKeys: { openai: 'sk-openai', deepseek: 'sk-deepseek' },
    });
    await nextTick();
    const saved = JSON.parse(storage[KEY]);
    expect(saved.providerKeys).toEqual({});
    expect(saved.apiKey).toBeUndefined();
    expect(saved.providers).toEqual(twoProviders);
    expect(JSON.parse(session[SS_KEY]).providerKeys).toEqual({
      openai: 'sk-openai',
      deepseek: 'sk-deepseek',
    });
    // 冗余字段 = 当前这家（OpenAI）的密钥：回退到旧版本时它只认 apiKey
    expect(JSON.parse(session[SS_KEY]).apiKey).toBe('sk-openai');
  });

  it('刷新后按各家保存的配置还原', async () => {
    storage[KEY] = JSON.stringify({
      providerId: 'openai',
      rememberKey: true,
      providers: twoProviders,
      providerKeys: { openai: 'sk-openai', deepseek: 'sk-deepseek' },
    });
    const { mod, active } = await load();
    expect(active()).toMatchObject({
      baseUrl: 'https://proxy.example/v1',
      model: 'gpt-5.1',
      apiKey: 'sk-openai',
    });
    mod.switchAiProvider('deepseek');
    expect(active()).toMatchObject({
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-flash',
      apiKey: 'sk-deepseek',
    });
  });
});

describe('hydrateMessages 对话历史恢复', () => {
  it('按 oldCode/newCode 重新计算 diff 明细与统计', () => {
    const [message] = hydrateMessages({
      messages: [
        {
          role: 'assistant',
          content: '回答',
          changes: [
            {
              filename: 'a.js',
              oldCode: 'const a = 1;',
              newCode: 'const a = 2;\nconst b = 3;',
              isNew: false,
              state: 'accepted',
            },
          ],
        },
      ],
    });
    const change = message.changes![0];
    expect(change.state).toBe('accepted');
    expect(change.added).toBe(2);
    expect(change.removed).toBe(1);
    expect(change.lines).toEqual(diffLines('const a = 1;', 'const a = 2;\nconst b = 3;'));
    expect(change.expanded).toBe(false);
  });

  it('状态标记与失败原因一并恢复', () => {
    const messages = hydrateMessages({
      messages: [
        { role: 'user', content: '问' },
        { role: 'assistant', content: '', failed: true, error: '连接超时（30 秒内未收到响应）' },
        { role: 'assistant', content: '半截', aborted: true },
      ],
    });
    expect(messages[1]).toMatchObject({ failed: true, error: '连接超时（30 秒内未收到响应）' });
    expect(messages[2]).toMatchObject({ aborted: true });
  });

  it('忽略结构不合法的条目', () => {
    expect(hydrateMessages(null)).toEqual([]);
    expect(hydrateMessages({ messages: 'oops' })).toEqual([]);
    const messages = hydrateMessages({
      messages: [
        null,
        { role: 'robot', content: 'x' },
        { role: 'assistant', changes: [{ filename: 1 }] },
        { role: 'user' },
      ],
    });
    expect(messages).toHaveLength(2);
    expect(messages[0].changes).toEqual([]);
  });

  it('hydrateChange 只接受合法的审查状态', () => {
    expect(hydrateChange({ filename: 'a.js', newCode: 'x', state: 'rejected' }).state).toBe(
      'rejected'
    );
    // 损坏的数据：故意传入类型之外的状态值
    expect(
      hydrateChange({
        filename: 'a.js',
        newCode: 'x',
        state: 'whatever' as PendingFileChange['state'],
      }).state
    ).toBe('pending');
  });
});

describe('对话历史落盘', () => {
  const KEY = 'codeplayer_ai_chat_v1';
  let storage: Record<string, string>;
  let writes: string[];
  let quotaExceeded: boolean;

  beforeEach(() => {
    vi.useFakeTimers();
    // store 模块在加载时读取 localStorage / 注册监听，每个用例都要一份全新的模块实例
    vi.resetModules();
    storage = {};
    writes = [];
    quotaExceeded = false;
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => (key in storage ? storage[key] : null),
      setItem: (key: string, value: string) => {
        if (quotaExceeded) throw new Error('QuotaExceededError');
        writes.push(key);
        storage[key] = value;
      },
      removeItem: (key: string) => {
        delete storage[key];
      },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const load = async () => {
    const mod = await import('./store');
    return { store: mod.aiStore, pushMessage: mod.pushMessage, clearMessages: mod.clearMessages };
  };
  /** 等监听排入防抖定时器，再走完防抖时长 */
  const flush = async () => {
    await nextTick();
    vi.advanceTimersByTime(300);
  };

  it('流式期间内容连续变化只落盘一次（防抖合并）', async () => {
    const { pushMessage } = await load();
    const message = pushMessage({ role: 'assistant', content: '' });
    for (const piece of ['你', '你好', '你好，世界']) {
      message.content = piece;
      await nextTick();
    }
    vi.advanceTimersByTime(299);
    expect(writes).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(writes).toEqual([KEY]);
    expect(JSON.parse(storage[KEY]).messages[0].content).toBe('你好，世界');
  });

  it('落盘内容不含 diff 明细（体积大头，恢复时重新计算）', async () => {
    const { pushMessage } = await load();
    pushMessage({ role: 'user', content: '问' });
    pushMessage({
      role: 'assistant',
      content: '答',
      changes: [buildPendingChange('a.js', 'const a = 1;', 'const a = 2;')],
      failed: true,
      error: '请求失败（401）：bad key',
    });
    await flush();
    const saved = JSON.parse(storage[KEY]);
    expect(saved.messages[1]).toMatchObject({
      role: 'assistant',
      content: '答',
      failed: true,
      error: '请求失败（401）：bad key',
    });
    expect(saved.messages[1].changes[0]).toEqual({
      filename: 'a.js',
      oldCode: 'const a = 1;',
      newCode: 'const a = 2;',
      isNew: false,
      state: 'pending',
    });
    expect(saved.usage).toEqual({ prompt: 0, completion: 0 });
  });

  it('超出本地存储配额：标记失败，下一次写入成功后清除标记', async () => {
    const { store, pushMessage } = await load();
    pushMessage({ role: 'user', content: '问' });
    quotaExceeded = true;
    await flush();
    expect(store.persistFailed).toBe(true);
    quotaExceeded = false;
    pushMessage({ role: 'user', content: '再问' });
    await flush();
    expect(store.persistFailed).toBe(false);
    expect(store.persistBlocked).toBe(false);
    expect(JSON.parse(storage[KEY]).messages).toHaveLength(2);
  });

  it('访问 localStorage 本身就抛错的环境（沙箱 iframe、浏览器禁用 Cookie）：模块照常加载，不白屏', async () => {
    // typeof localStorage 不会触发 getter，异常出在把它当值取出来时——必须真的用 getter 模拟
    Object.defineProperty(globalThis, 'localStorage', {
      get() {
        throw new DOMException(
          'The user denied permission to access the database',
          'SecurityError'
        );
      },
      configurable: true,
    });
    const { store, pushMessage } = await load();
    expect(store.messages).toHaveLength(0);

    pushMessage({ role: 'user', content: '问' });
    await flush();
    expect(store.persistFailed).toBe(true);
    expect(store.persistBlocked).toBe(true);
  });

  it('清空对话：移除本地记录，且不会在防抖后再写回一条空记录', async () => {
    const { store, pushMessage, clearMessages } = await load();
    pushMessage({ role: 'user', content: '问' });
    await flush();
    expect(storage[KEY]).toBeDefined();

    clearMessages();
    // 清空改动了消息列表，同样会触发一次延迟落盘
    await flush();
    expect(KEY in storage).toBe(false);
    expect(store.messages).toHaveLength(0);
    expect(store.usage).toEqual({ prompt: 0, completion: 0 });
    expect(store.persistFailed).toBe(false);
  });

  it('只保留最近 50 条', async () => {
    const { pushMessage } = await load();
    for (let i = 0; i < 60; i++) pushMessage({ role: 'user', content: `问${i}` });
    await flush();
    const saved = JSON.parse(storage[KEY]).messages;
    expect(saved).toHaveLength(50);
    expect(saved[0].content).toBe('问10');
    expect(saved[49].content).toBe('问59');
  });

  it('刷新后从本地记录恢复对话与 token 用量', async () => {
    storage[KEY] = JSON.stringify({
      messages: [{ role: 'user', content: '旧问' }],
      usage: { prompt: 12, completion: 34 },
    });
    const { store } = await load();
    expect(store.messages.map((m) => m.content)).toEqual(['旧问']);
    expect(store.usage).toEqual({ prompt: 12, completion: 34 });
  });
});
