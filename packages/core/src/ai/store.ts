// AI 面板状态与配置：面板/消息为模块级响应式（与全局单例 store 设计一致）
// 配置持久化到 localStorage（BYOK：密钥仅存本地浏览器，支持会话级密钥选项）
// 对话历史持久化到 localStorage（刷新后恢复）
import { reactive, watch } from 'vue';
import { getPreset } from './providers';
import type { PendingFileChange } from './diff';

const AI_CONFIG_KEY = 'codeplayer_ai_config_v1';
const AI_CONFIG_SS_KEY = 'codeplayer_ai_config_ss_v1';
const AI_CHAT_KEY = 'codeplayer_ai_chat_v1';

export interface AiConfig {
  providerId: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  /** 记住密钥（默认 true 存 localStorage；关闭后密钥仅存会话级 sessionStorage） */
  rememberKey: boolean;
}

export interface AiChatMessage {
  role: 'user' | 'assistant';
  content: string;
  /** assistant 消息：已写入的文件列表 */
  appliedFiles?: string[];
  /** assistant 消息：待审查的文件变更（diff 审查模式） */
  changes?: PendingFileChange[];
  /** 已执行撤销 */
  reverted?: boolean;
}

function loadConfig(): AiConfig {
  const preset = getPreset('openai');
  const fallback: AiConfig = {
    providerId: preset.id,
    baseUrl: preset.baseUrl,
    apiKey: '',
    model: preset.models[0] ?? '',
    rememberKey: true,
  };
  try {
    const raw = localStorage.getItem(AI_CONFIG_KEY);
    if (!raw) return fallback;
    const saved = JSON.parse(raw) as Partial<AiConfig>;
    let apiKey = saved.apiKey || '';
    if (saved.rememberKey === false) {
      // 会话级密钥：从 sessionStorage 恢复（本会话内仍可用）
      try {
        apiKey = JSON.parse(sessionStorage.getItem(AI_CONFIG_SS_KEY) || 'null')?.apiKey || '';
      } catch {
        apiKey = '';
      }
    }
    const providerId = saved.providerId || fallback.providerId;
    const preset = getPreset(providerId);
    let model = saved.model || fallback.model;
    // 旧模型迁移：预设供应商的已下线模型（如 gpt-4o、deepseek-chat、
    // moonshot-v1-*、glm-4-plus、claude-3-5-*）自动迁移到该供应商当前默认，
    // 自定义供应商不做校验（保留用户自填模型）
    if (providerId !== 'custom' && preset.models.length && !preset.models.includes(model)) {
      model = preset.models[0];
    }
    return {
      providerId,
      baseUrl: saved.baseUrl || fallback.baseUrl,
      apiKey,
      model,
      rememberKey: saved.rememberKey !== false,
    };
  } catch {
    return fallback;
  }
}

function persistConfig() {
  try {
    if (aiConfig.rememberKey) {
      sessionStorage.removeItem(AI_CONFIG_SS_KEY);
      localStorage.setItem(AI_CONFIG_KEY, JSON.stringify({ ...aiConfig }));
    } else {
      // 会话级：密钥仅入 sessionStorage，localStorage 不落盘
      sessionStorage.setItem(AI_CONFIG_SS_KEY, JSON.stringify({ apiKey: aiConfig.apiKey }));
      localStorage.setItem(
        AI_CONFIG_KEY,
        JSON.stringify({
          providerId: aiConfig.providerId,
          baseUrl: aiConfig.baseUrl,
          model: aiConfig.model,
          rememberKey: false,
        })
      );
    }
  } catch {
    // 存储不可用时忽略（内存态仍可用）
  }
}

export const aiConfig = reactive<AiConfig>(loadConfig());

watch(aiConfig, persistConfig, { deep: true });

export function applyProviderPreset(providerId: string) {
  const preset = getPreset(providerId);
  aiConfig.providerId = preset.id;
  aiConfig.baseUrl = preset.baseUrl;
  aiConfig.model = preset.models[0] ?? '';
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
  /** 用户中断标记 */
  aborted: false,
  /** 最近一次请求的错误信息 */
  error: null as string | null,
  messages: [] as AiChatMessage[],
  /** 累计 token 用量（估算） */
  usage: { prompt: 0, completion: 0 } as AiUsage,
});

function persistMessages() {
  try {
    // 控制体积：仅保留最近 50 条
    const messages = aiStore.messages.slice(-50);
    localStorage.setItem(AI_CHAT_KEY, JSON.stringify({ messages, usage: aiStore.usage }));
  } catch {
    // 配额超限等场景忽略
  }
}

function restoreMessages() {
  try {
    const raw = localStorage.getItem(AI_CHAT_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw) as { messages?: AiChatMessage[]; usage?: AiUsage };
    if (Array.isArray(saved.messages) && saved.messages.length) {
      aiStore.messages = saved.messages;
    }
    if (saved.usage) {
      aiStore.usage = saved.usage;
    }
  } catch {
    // 忽略损坏的历史数据
  }
}

restoreMessages();

watch(
  () => [aiStore.messages, aiStore.usage],
  () => persistMessages(),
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
  localStorage.removeItem(AI_CHAT_KEY);
}
