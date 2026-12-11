// AI 服务商预设：全部为 OpenAI 兼容端点（Anthropic 单独适配）
// BYOK 模式：API Key 仅保存在用户本地浏览器（localStorage），不经任何中间服务
// 模型列表对照 2026-12 各官方 API 文档更新（OpenAI/DeepSeek/Kimi/智谱/通义/Anthropic）
export type AiApiKind = 'openai' | 'anthropic';

export interface AiProviderPreset {
  id: string;
  label: string;
  baseUrl: string;
  api: AiApiKind;
  models: string[];
  /** 该服务商浏览器直连的说明（CORS 等限制） */
  note?: string;
}

export const AI_PROVIDERS: AiProviderPreset[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    api: 'openai',
    models: ['gpt-5', 'gpt-5.1', 'gpt-4.1-mini'],
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    api: 'openai',
    // deepseek-chat/reasoner 别名已于 2026-07 停用，改用 V4 命名
    models: ['deepseek-v4-pro', 'deepseek-flash'],
    note: '若浏览器直连受限，可将地址换为官方支持的中转网关',
  },
  {
    id: 'moonshot',
    label: 'Moonshot（Kimi）',
    baseUrl: 'https://api.moonshot.cn/v1',
    api: 'openai',
    models: ['kimi-latest', 'kimi-k2-0905-preview', 'kimi-k2-turbo-preview'],
  },
  {
    id: 'zhipu',
    label: '智谱 GLM',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    api: 'openai',
    models: ['glm-4.6', 'glm-4.5-air', 'glm-4.5-flash'],
    // 2026-12 浏览器实测：该接口对跨域预检（OPTIONS）不返回 Access-Control-Allow-Origin，
    // 页面内直接 fetch 会被浏览器拦截（Failed to fetch），只能经中转网关访问
    note: '官方接口不允许浏览器直接跨域访问，需将接口地址换为支持跨域的中转网关',
  },
  {
    id: 'qwen',
    label: '通义千问',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    api: 'openai',
    models: ['qwen3.7-max', 'qwen3.6-plus', 'qwen3-coder-plus'],
  },
  {
    id: 'anthropic',
    label: 'Anthropic（Claude）',
    baseUrl: 'https://api.anthropic.com/v1',
    api: 'anthropic',
    models: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-4-5'],
    note: '浏览器直连需专用响应头（已自动处理）；Key 需在控制台允许浏览器访问',
  },
  {
    id: 'custom',
    label: '自定义（OpenAI 兼容）',
    baseUrl: '',
    api: 'openai',
    models: [],
    note: '可填写任意 OpenAI 兼容端点（中转站 / 自建网关 / 本地服务）',
  },
];

export function getPreset(id: string): AiProviderPreset {
  return AI_PROVIDERS.find((p) => p.id === id) ?? AI_PROVIDERS[AI_PROVIDERS.length - 1];
}

/**
 * 各供应商已确认停用的旧模型 ID（历史配置自动迁移用）。
 * 只有命中这张表的才会被替换成该供应商的默认模型；其余不在预设列表里的模型 ID
 * 视为用户手填（如新发布的模型、微调模型），必须原样保留。
 */
const RETIRED_MODEL_RE: Record<string, RegExp> = {
  openai: /^gpt-4o$/,
  deepseek: /^deepseek-(chat|reasoner)$/,
  moonshot: /^moonshot-v1-.*/,
  zhipu: /^glm-4-plus$/,
  anthropic: /^claude-3-5-.*/,
};

export function isRetiredModel(providerId: string, model: string): boolean {
  return RETIRED_MODEL_RE[providerId]?.test(model) ?? false;
}
