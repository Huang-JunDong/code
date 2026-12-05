// AI 面板状态与配置：面板/消息为模块级响应式（与全局单例 store 设计一致）
// 配置持久化到 localStorage（BYOK：密钥仅存本地浏览器）
import { reactive, watch } from 'vue';
import { getPreset } from './providers';

const AI_CONFIG_KEY = 'codeplayer_ai_config_v1';

export interface AiConfig {
  providerId: string;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface AiChatMessage {
  role: 'user' | 'assistant';
  content: string;
  /** assistant 消息：已写入的文件列表 */
  appliedFiles?: string[];
}

function loadConfig(): AiConfig {
  const preset = getPreset('openai');
  const fallback: AiConfig = {
    providerId: preset.id,
    baseUrl: preset.baseUrl,
    apiKey: '',
    model: preset.models[0] ?? '',
  };
  try {
    const raw = localStorage.getItem(AI_CONFIG_KEY);
    if (!raw) return fallback;
    const saved = JSON.parse(raw) as Partial<AiConfig>;
    return {
      providerId: saved.providerId || fallback.providerId,
      baseUrl: saved.baseUrl || fallback.baseUrl,
      apiKey: saved.apiKey || '',
      model: saved.model || fallback.model,
    };
  } catch {
    return fallback;
  }
}

export const aiConfig = reactive<AiConfig>(loadConfig());

watch(
  aiConfig,
  (val) => {
    try {
      localStorage.setItem(AI_CONFIG_KEY, JSON.stringify(val));
    } catch {
      // 存储不可用时忽略（内存态仍可用）
    }
  },
  { deep: true }
);

export function applyProviderPreset(providerId: string) {
  const preset = getPreset(providerId);
  aiConfig.providerId = preset.id;
  aiConfig.baseUrl = preset.baseUrl;
  aiConfig.model = preset.models[0] ?? '';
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
});

export function pushMessage(msg: AiChatMessage): AiChatMessage {
  const m = reactive(msg);
  aiStore.messages.push(m);
  return m;
}

export function clearMessages() {
  aiStore.messages = [];
}
