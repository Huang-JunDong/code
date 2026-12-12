// AI 面板状态与配置：面板/消息为模块级响应式（与全局单例 store 设计一致）
// 配置持久化到 localStorage（BYOK：密钥仅存本地浏览器，支持会话级密钥选项）
// 对话历史持久化到 localStorage（刷新后恢复）
import { reactive, watch } from 'vue';
import { getPreset, isRetiredModel } from './providers';
import { buildPendingChange, type PendingFileChange } from './diff';

const AI_CONFIG_KEY = 'codeplayer_ai_config_v1';
const AI_CONFIG_SS_KEY = 'codeplayer_ai_config_ss_v1';
const AI_CHAT_KEY = 'codeplayer_ai_chat_v1';
/** 流式期间每个增量都会改动消息，落盘做尾部防抖，避免每个 token 都整体序列化一次历史 */
const PERSIST_DEBOUNCE = 300;
/** 对话历史最多保留的条数（控制 localStorage 体积） */
const MAX_PERSISTED_MESSAGES = 50;

/** 单个服务商自己的配置。空串表示"用这家服务商的预设值" */
export interface AiProviderSettings {
  /** 接口地址 */
  baseUrl: string;
  /** 模型 ID */
  model: string;
}

export interface AiConfig {
  /** 当前选中的服务商 */
  providerId: string;
  /**
   * 各服务商自己的接口地址与模型，互不影响：此前地址和模型全局只有一份，
   * 换一家服务商就把上一家填的覆盖掉了，再切回来只剩预设默认值
   */
  providers: Record<string, AiProviderSettings>;
  /**
   * 各服务商各自的密钥。按服务商隔离：切换服务商时只带出该服务商自己保存过的密钥，
   * 避免把 A 家的密钥随请求发到 B 家的接口
   */
  providerKeys: Record<string, string>;
  /** 记住密钥（默认 true 存 localStorage；关闭后密钥仅存会话级 sessionStorage） */
  rememberKey: boolean;
}

/** 当前服务商实际生效的配置：单独设过的用设过的值，没设的用预设值 */
export interface AiActiveSettings {
  preset: ReturnType<typeof getPreset>;
  baseUrl: string;
  model: string;
  apiKey: string;
}

export interface AiChatMessage {
  role: 'user' | 'assistant';
  content: string;
  /** assistant 消息：待审查的文件变更（diff 审查模式） */
  changes?: PendingFileChange[];
  /** assistant 消息：回答失败（请求出错），不进入后续对话上下文 */
  failed?: boolean;
  /** assistant 消息：失败原因（随消息展示，重新打开面板后仍可见） */
  error?: string;
  /** assistant 消息：被用户手动中止 */
  aborted?: boolean;
  /** assistant 消息：被解析拒绝的代码块及原因 */
  rejected?: { filename: string; reason: string }[];
  /** 已执行撤销 */
  reverted?: boolean;
}

type Stored = Record<string, unknown> | null;

/** 读取存储里的 JSON（localStorage / sessionStorage 在隐私模式等场景可能不可用） */
function readJson(storage: Storage | undefined, key: string): Stored {
  try {
    const raw = storage?.getItem(key);
    return raw ? (JSON.parse(raw) as Stored) : null;
  } catch {
    return null;
  }
}

/**
 * 取 storage 对象。访问 `localStorage` 这个全局本身就会抛错的环境——没有 allow-same-origin 的 iframe、
 * 浏览器设了"阻止所有 Cookie"——返回 undefined。`typeof localStorage` 这种检查拦不住：
 * 它不会触发 getter，异常出在把 localStorage 当值取出来的那一刻
 */
function safeStorage(kind: 'local' | 'session'): Storage | undefined {
  try {
    return kind === 'local' ? localStorage : sessionStorage;
  } catch {
    return undefined;
  }
}

function defaultConfig(): AiConfig {
  return {
    providerId: getPreset('openai').id,
    providers: {},
    providerKeys: {},
    rememberKey: true,
  };
}

const str = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;
const trimmed = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const keyMap = (value: unknown): Record<string, string> => {
  const out: Record<string, string> = {};
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (typeof v === 'string') out[k] = v;
    }
  }
  return out;
};
/** 各服务商的地址 / 模型配置表（持久化数据 → AiProviderSettings），结构不对的条目丢弃 */
function settingsMap(value: unknown): Record<string, AiProviderSettings> {
  const out: Record<string, AiProviderSettings> = {};
  if (!value || typeof value !== 'object') return out;
  for (const [id, raw] of Object.entries(value as Record<string, unknown>)) {
    if (raw && typeof raw === 'object') {
      out[id] = {
        baseUrl: trimmed((raw as { baseUrl?: unknown }).baseUrl),
        model: trimmed((raw as { model?: unknown }).model),
      };
    }
  }
  return out;
}

/**
 * 某个服务商生效的地址与模型（纯函数，便于单测）。
 * - 留空 = 用预设值
 * - 模型命中「已停用模型表」的换成预设的第一个模型；其余不在预设列表里的模型 ID
 *   （新发布的模型、微调模型等手填的）原样保留
 */
export function resolveProviderSettings(
  providerId: string,
  settings?: Partial<AiProviderSettings> | null
): AiProviderSettings {
  const preset = getPreset(providerId);
  const model = trimmed(settings?.model);
  return {
    baseUrl: trimmed(settings?.baseUrl) || preset.baseUrl,
    model: !model || isRetiredModel(preset.id, model) ? (preset.models[0] ?? '') : model,
  };
}

/** 某个服务商当前生效的全部请求参数（含密钥）。config.providerId 指向谁就是谁 */
export function activeSettings(config: AiConfig): AiActiveSettings {
  const preset = getPreset(config.providerId);
  return {
    preset,
    ...resolveProviderSettings(preset.id, config.providers[preset.id]),
    apiKey: config.providerKeys[preset.id] ?? '',
  };
}

/**
 * 校验一家服务商填写的地址与模型（配置弹窗用）。返回要显示在字段下方的错误，
 * 没有问题时两个字段都是空串。
 * - 地址：只有"自定义"没有预设地址，必须填；填了就必须是 http(s) 且不含空格
 * - 模型：留空用预设的第一个模型；预设里没有模型的（自定义）必须填
 */
export function validateProviderSettings(
  providerId: string,
  settings?: Partial<AiProviderSettings> | null
): { baseUrl: string; model: string } {
  const preset = getPreset(providerId);
  const baseUrl = trimmed(settings?.baseUrl);
  const resolved = resolveProviderSettings(preset.id, settings);
  if (!resolved.baseUrl) return { baseUrl: '请填写接口地址', model: '' };
  if (baseUrl && !/^https?:\/\/\S+$/i.test(baseUrl)) {
    return { baseUrl: '接口地址需以 http:// 或 https:// 开头，且不含空格', model: '' };
  }
  if (!resolved.model) return { baseUrl: '', model: '请填写模型 ID' };
  return { baseUrl: '', model: '' };
}

/**
 * 由已保存的配置还原（纯函数，便于单测）。
 * - 兼容旧格式：地址和模型全局只有一份（baseUrl / model），归属保存时的 providerId；
 *   密钥单独存为 apiKey / session.apiKey
 */
export function resolveConfig(saved: Stored, session: Stored): AiConfig {
  const config = defaultConfig();
  if (!saved) return config;

  const preset = getPreset(str(saved.providerId, config.providerId));
  const rememberKey = saved.rememberKey !== false;
  const localKeys = keyMap(saved.providerKeys);
  const sessionKeys = keyMap(session?.providerKeys);
  if (!localKeys[preset.id]) localKeys[preset.id] = str(saved.apiKey);
  if (!sessionKeys[preset.id]) sessionKeys[preset.id] = str(session?.apiKey);

  const providers = settingsMap(saved.providers);
  if (!providers[preset.id] && (trimmed(saved.baseUrl) || trimmed(saved.model))) {
    providers[preset.id] = { baseUrl: trimmed(saved.baseUrl), model: trimmed(saved.model) };
  }
  return {
    providerId: preset.id,
    providers,
    providerKeys: rememberKey ? localKeys : sessionKeys,
    rememberKey,
  };
}

function loadConfig(): AiConfig {
  return resolveConfig(
    readJson(safeStorage('local'), AI_CONFIG_KEY),
    readJson(safeStorage('session'), AI_CONFIG_SS_KEY)
  );
}

function persistConfig() {
  try {
    const active = activeSettings(aiConfig);
    // baseUrl / model / apiKey 是"当前这家生效值"的冗余字段，只为兼容只认这几个字段的旧版本
    const base = {
      providerId: aiConfig.providerId,
      rememberKey: aiConfig.rememberKey,
      providers: { ...aiConfig.providers },
      baseUrl: active.baseUrl,
      model: active.model,
    };
    if (aiConfig.rememberKey) {
      sessionStorage.removeItem(AI_CONFIG_SS_KEY);
      localStorage.setItem(
        AI_CONFIG_KEY,
        JSON.stringify({
          ...base,
          apiKey: active.apiKey,
          providerKeys: { ...aiConfig.providerKeys },
        })
      );
    } else {
      // 会话级：密钥仅入 sessionStorage，localStorage 不落盘任何密钥。
      // apiKey 是"当前这家密钥"的冗余字段，只为回退到旧版本时仍能读到
      sessionStorage.setItem(
        AI_CONFIG_SS_KEY,
        JSON.stringify({ apiKey: active.apiKey, providerKeys: { ...aiConfig.providerKeys } })
      );
      localStorage.setItem(AI_CONFIG_KEY, JSON.stringify({ ...base, providerKeys: {} }));
    }
  } catch {
    // 存储不可用时忽略（内存态仍可用）
  }
}

export const aiConfig = reactive<AiConfig>(loadConfig());

watch(aiConfig, persistConfig, { deep: true });

/** 切换当前使用的服务商（各服务商的配置互不影响，直接切即可） */
export function switchAiProvider(providerId: string): void {
  aiConfig.providerId = getPreset(providerId).id;
}

/**
 * 由配置弹窗保存。弹窗内的编辑都是草稿，「取消」不会走到这里，已生效配置不受影响。
 * 各服务商的草稿一次性全部生效；空密钥视为"没有密钥"，不再保留
 */
export function saveAiConfig(form: {
  providerId: string;
  rememberKey: boolean;
  /** 弹窗里各服务商的地址 / 模型草稿 */
  providers: Record<string, Partial<AiProviderSettings>>;
  /** 弹窗里各服务商的密钥草稿 */
  providerKeys: Record<string, string>;
}): void {
  const providers: Record<string, AiProviderSettings> = {};
  for (const [id, settings] of Object.entries(form.providers)) {
    providers[id] = { baseUrl: trimmed(settings.baseUrl), model: trimmed(settings.model) };
  }
  const providerKeys: Record<string, string> = {};
  for (const [id, key] of Object.entries(form.providerKeys)) {
    if (key.trim()) providerKeys[id] = key.trim();
  }
  Object.assign(aiConfig, {
    providerId: getPreset(form.providerId).id,
    rememberKey: form.rememberKey,
    providers,
    providerKeys,
  });
}

export interface AiUsage {
  /** 累计发送 token 估算 */
  prompt: number;
  /** 累计回复 token 估算 */
  completion: number;
}

export const aiStore = reactive({
  panelOpen: false,
  configOpen: false,
  /** 打开配置弹窗时定位到哪家服务商（空串 = 当前使用的这家） */
  configProviderId: '',
  streaming: false,
  messages: [] as AiChatMessage[],
  /** 累计 token 用量（估算） */
  usage: { prompt: 0, completion: 0 } as AiUsage,
  /** 对话历史无法继续保存到本地（面板据此给出提示）：见 persistBlocked 区分原因 */
  persistFailed: false,
  /** true：当前环境根本不允许使用本地存储（不是内容太大） */
  persistBlocked: false,
});

/**
 * 落盘形态：不保存 diff 明细（lines 是体积大头，恢复时按 oldCode/newCode 重新计算），
 * 布尔标记只在为 true 时写出
 */
interface PersistedMessage {
  role: 'user' | 'assistant';
  content: string;
  changes?: Pick<PendingFileChange, 'filename' | 'oldCode' | 'newCode' | 'isNew' | 'state'>[];
  failed?: true;
  aborted?: true;
  reverted?: true;
  error?: string;
  rejected?: { filename: string; reason: string }[];
}

function toPersistedMessage(message: AiChatMessage): PersistedMessage {
  const persisted: PersistedMessage = { role: message.role, content: message.content };
  if (message.changes) {
    persisted.changes = message.changes.map((c) => ({
      filename: c.filename,
      oldCode: c.oldCode,
      newCode: c.newCode,
      isNew: c.isNew,
      state: c.state,
    }));
  }
  if (message.failed) persisted.failed = true;
  if (message.aborted) persisted.aborted = true;
  if (message.reverted) persisted.reverted = true;
  if (message.error) persisted.error = message.error;
  if (message.rejected?.length) persisted.rejected = message.rejected;
  return persisted;
}

/** 由持久化数据重建变更卡片（diff 明细重新计算） */
export function hydrateChange(saved: Partial<PendingFileChange>): PendingFileChange {
  const change = buildPendingChange(
    str(saved.filename),
    typeof saved.oldCode === 'string' ? saved.oldCode : null,
    str(saved.newCode)
  );
  if (saved.state === 'accepted' || saved.state === 'rejected') change.state = saved.state;
  return change;
}

/** 由持久化数据重建消息列表（纯函数，便于单测） */
export function hydrateMessages(saved: Stored): AiChatMessage[] {
  if (!Array.isArray(saved?.messages)) return [];
  const out: AiChatMessage[] = [];
  for (const raw of saved.messages as Stored[]) {
    if (!raw || (raw.role !== 'user' && raw.role !== 'assistant')) continue;
    const message: AiChatMessage = { role: raw.role, content: str(raw.content) };
    if (Array.isArray(raw.changes)) {
      message.changes = (raw.changes as Stored[])
        .filter((c) => c && typeof c.filename === 'string' && typeof c.newCode === 'string')
        .map((c) => hydrateChange(c as Partial<PendingFileChange>));
    }
    if (raw.failed === true) message.failed = true;
    if (raw.aborted === true) message.aborted = true;
    if (raw.reverted === true) message.reverted = true;
    if (typeof raw.error === 'string') message.error = raw.error;
    if (Array.isArray(raw.rejected)) {
      message.rejected = (raw.rejected as unknown[])
        .filter(
          (r): r is { filename: string; reason: string } =>
            !!r &&
            typeof (r as { filename?: unknown }).filename === 'string' &&
            typeof (r as { reason?: unknown }).reason === 'string'
        )
        .map((r) => ({ filename: r.filename, reason: r.reason }));
    }
    out.push(message);
  }
  return out;
}

let persistTimer: ReturnType<typeof setTimeout> | null = null;

function persistMessagesNow() {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  const storage = safeStorage('local');
  try {
    if (!storage) throw new DOMException('Storage is not available', 'SecurityError');
    if (aiStore.messages.length === 0) {
      // 没有对话（从未发起，或刚被清空）：移除记录，不写回一条空的
      // （清空本身也会触发监听，没有这一步的话 300ms 后本地会重新出现一条空历史）
      storage.removeItem(AI_CHAT_KEY);
    } else {
      const messages = aiStore.messages.slice(-MAX_PERSISTED_MESSAGES).map(toPersistedMessage);
      storage.setItem(
        AI_CHAT_KEY,
        JSON.stringify({
          messages,
          usage: { prompt: aiStore.usage.prompt, completion: aiStore.usage.completion },
        })
      );
    }
    aiStore.persistFailed = false;
    aiStore.persistBlocked = false;
  } catch (error) {
    // 面板据此提示（内存态不受影响）。SecurityError = 环境不允许存；其余多半是配额超限
    aiStore.persistFailed = true;
    aiStore.persistBlocked = error instanceof Error && error.name === 'SecurityError';
  }
}

/** 离开页面前把防抖中的最后一次改动落盘 */
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', persistMessagesNow);
}

function restoreMessages() {
  // 模块加载时执行：这里抛错会让整个组件在 import 阶段白屏（不只是 AI 面板不可用）
  const saved = readJson(safeStorage('local'), AI_CHAT_KEY);
  if (!saved) return;
  const messages = hydrateMessages(saved);
  if (messages.length) aiStore.messages = messages;
  const usage = saved.usage as Partial<AiUsage> | undefined;
  if (typeof usage?.prompt === 'number' && typeof usage.completion === 'number') {
    aiStore.usage = { prompt: usage.prompt, completion: usage.completion };
  }
}

restoreMessages();

watch(
  () => [aiStore.messages, aiStore.usage],
  () => {
    if (persistTimer) clearTimeout(persistTimer);
    persistTimer = setTimeout(persistMessagesNow, PERSIST_DEBOUNCE);
  },
  { deep: true }
);

export function pushMessage(msg: AiChatMessage): AiChatMessage {
  const m = reactive(msg);
  aiStore.messages.push(m);
  return m;
}

export function clearMessages() {
  aiStore.messages = [];
  aiStore.usage = { prompt: 0, completion: 0 };
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  aiStore.persistFailed = false;
  aiStore.persistBlocked = false;
  try {
    safeStorage('local')?.removeItem(AI_CHAT_KEY);
  } catch {
    // 存储不可用时忽略
  }
}
