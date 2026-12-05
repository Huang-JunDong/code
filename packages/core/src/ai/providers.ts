// AI 服务商预设：全部为 OpenAI 兼容端点（Anthropic 单独适配）
// BYOK 模式：API Key 仅保存在用户本地浏览器（localStorage），不经任何中间服务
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
    models: ['gpt-4o-mini', 'gpt-4o'],
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    api: 'openai',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    note: '若浏览器直连受限，可将地址换为官方支持的中转网关',
  },
  {
    id: 'moonshot',
    label: 'Moonshot（Kimi）',
    baseUrl: 'https://api.moonshot.cn/v1',
    api: 'openai',
    models: ['moonshot-v1-8k', 'moonshot-v1-32k'],
  },
  {
    id: 'zhipu',
    label: '智谱 GLM',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    api: 'openai',
    models: ['glm-4-flash', 'glm-4-plus'],
  },
  {
    id: 'qwen',
    label: '通义千问',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    api: 'openai',
    models: ['qwen-plus', 'qwen-turbo'],
  },
  {
    id: 'anthropic',
    label: 'Anthropic（Claude）',
    baseUrl: 'https://api.anthropic.com/v1',
    api: 'anthropic',
    models: ['claude-sonnet-4-5', 'claude-3-5-haiku-latest'],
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
