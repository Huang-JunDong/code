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

export interface AiConfig {
  providerId: string;
  baseUrl: string;
  /** 当前服务商的密钥 */
  apiKey: string;
  model: string;
  /** 记住密钥（默认 true 存 localStorage；关闭后密钥仅存会话级 sessionStorage） */
  rememberKey: boolean;
  /**
   * 各服务商各自的密钥。按服务商隔离：切换服务商时只带出该服务商自己保存过的密钥，
   * 避免把 A 家的密钥随请求发到 B 家的接口
   */
  providerKeys: Record<string, string>;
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

function defaultConfig(): AiConfig {
  const preset = getPreset('openai');
  return {
    providerId: preset.id,
    baseUrl: preset.baseUrl,
    apiKey: '',
    model: preset.models[0] ?? '',
    rememberKey: true,
    providerKeys: {},
  };
}

const str = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;
const keyMap = (value: unknown): Record<string, string> => {
  const out: Record<string, string> = {};
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (typeof v === 'string') out[k] = v;
    }
  }
  return out;
};

/**
 * 由已保存的配置还原生效配置（纯函数，便于单测）。
 * - 模型：只有命中「已停用模型表」的才迁移到该供应商默认模型；其余不在预设列表里的
 *   模型 ID 是用户手填的，原样保留
 * - 密钥：兼容旧格式（只有一个 apiKey 字段，归属保存时的 providerId）
 */
export function resolveConfig(saved: Stored, session: Stored): AiConfig {
  const config = defaultConfig();
  if (!saved) return config;

  const preset = getPreset(str(saved.providerId, config.providerId));
  const rememberKey = saved.rememberKey !== false;
  const localKeys = keyMap(saved.providerKeys);
  const sessionKeys = keyMap(session?.providerKeys);
  // 旧格式：密钥单独存为 apiKey / session.apiKey
  if (!localKeys[preset.id]) localKeys[preset.id] = str(saved.apiKey);
  if (!sessionKeys[preset.id]) sessionKeys[preset.id] = str(session?.apiKey);

  let model = str(saved.model) || preset.models[0] || '';
  if (isRetiredModel(preset.id, model)) model = preset.models[0] || '';

  const providerKeys = rememberKey ? localKeys : sessionKeys;
  return {
    providerId: preset.id,
    baseUrl: str(saved.baseUrl) || preset.baseUrl,
    apiKey: providerKeys[preset.id] ?? '',
    model,
    rememberKey,
    providerKeys,
  };
}

function loadConfig(): AiConfig {
  let localStorageRef: Storage | undefined;
  let sessionStorageRef: Storage | undefined;
  try {
    localStorageRef = typeof localStorage !== 'undefined' ? localStorage : undefined;
    sessionStorageRef = typeof sessionStorage !== 'undefined' ? sessionStorage : undefined;
  } catch {
    // 存储被禁用（如第三方 iframe 的 storage partition 拒绝访问）
  }
  return resolveConfig(
    readJson(localStorageRef, AI_CONFIG_KEY),
    readJson(sessionStorageRef, AI_CONFIG_SS_KEY)
  );
}

function persistConfig() {
  try {
    const base = {
      providerId: aiConfig.providerId,
      baseUrl: aiConfig.baseUrl,
      model: aiConfig.model,
      rememberKey: aiConfig.rememberKey,
    };
    if (aiConfig.rememberKey) {
      sessionStorage.removeItem(AI_CONFIG_SS_KEY);
      // apiKey 为当前服务商密钥的冗余字段，兼容只认该字段的旧版本
      localStorage.setItem(
        AI_CONFIG_KEY,
        JSON.stringify({ ...base, apiKey: aiConfig.apiKey, providerKeys: aiConfig.providerKeys })
      );
    } else {
      // 会话级：密钥仅入 sessionStorage，localStorage 不落盘任何密钥
      sessionStorage.setItem(
        AI_CONFIG_SS_KEY,
        JSON.stringify({ providerKeys: aiConfig.providerKeys })
      );
      localStorage.setItem(AI_CONFIG_KEY, JSON.stringify({ ...base, providerKeys: {} }));
    }
  } catch {
    // 存储不可用时忽略（内存态仍可用）
  }
}

export const aiConfig = reactive<AiConfig>(loadConfig());

watch(aiConfig, persistConfig, { deep: true });

/** 由配置弹窗保存。弹窗内的编辑都是草稿，「取消」不会走到这里，已生效配置不受影响 */
export function saveAiConfig(form: {
  providerId: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  rememberKey: boolean;
}): void {
  const apiKey = form.apiKey.trim();
  Object.assign(aiConfig, {
    providerId: form.providerId,
    baseUrl: form.baseUrl.trim(),
    apiKey,
    model: form.model.trim(),
    rememberKey: form.rememberKey,
    providerKeys: { ...aiConfig.providerKeys, [form.providerId]: apiKey },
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
  streaming: false,
  messages: [] as AiChatMessage[],
  /** 累计 token 用量（估算） */
  usage: { prompt: 0, completion: 0 } as AiUsage,
  /** 对话历史超出本地存储配额，无法继续保存（面板据此给出提示） */
  persistFailed: false,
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
  try {
    if (aiStore.messages.length === 0) {
      // 没有对话（从未发起，或刚被清空）：移除记录，不写回一条空的
      // （清空本身也会触发监听，没有这一步的话 300ms 后本地会重新出现一条空历史）
      localStorage.removeItem(AI_CHAT_KEY);
    } else {
      const messages = aiStore.messages.slice(-MAX_PERSISTED_MESSAGES).map(toPersistedMessage);
      localStorage.setItem(
        AI_CHAT_KEY,
        JSON.stringify({
          messages,
          usage: { prompt: aiStore.usage.prompt, completion: aiStore.usage.completion },
        })
      );
    }
    aiStore.persistFailed = false;
  } catch {
    // 配额超限等场景：标记出来由面板提示（内存态不受影响）
    aiStore.persistFailed = true;
  }
}

/** 离开页面前把防抖中的最后一次改动落盘 */
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', persistMessagesNow);
}

function restoreMessages() {
  const saved = readJson(
    typeof localStorage !== 'undefined' ? localStorage : undefined,
    AI_CHAT_KEY
  );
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
  try {
    localStorage.removeItem(AI_CHAT_KEY);
  } catch {
    // 存储不可用时忽略
  }
}
