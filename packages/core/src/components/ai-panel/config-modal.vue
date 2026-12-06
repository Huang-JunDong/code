<script setup lang="ts">
import { reactive, computed } from 'vue';
import { getPreset } from '@/ai/providers';
import { aiConfig, applyProviderPreset } from '@/ai/store';
import type { AiProviderPreset } from '@/ai/providers';

const emit = defineEmits<{ (e: 'close'): void }>();

const form = reactive({
  providerId: aiConfig.providerId,
  baseUrl: aiConfig.baseUrl,
  apiKey: aiConfig.apiKey,
  model: aiConfig.model,
  rememberKey: aiConfig.rememberKey,
});

const currentPreset = computed<AiProviderPreset>(() => getPreset(form.providerId));

function onProviderChange(e: Event) {
  const id = (e.target as HTMLSelectElement).value;
  applyProviderPreset(id);
  form.providerId = aiConfig.providerId;
  form.baseUrl = aiConfig.baseUrl;
  form.model = aiConfig.model;
}

function save() {
  aiConfig.providerId = form.providerId;
  aiConfig.baseUrl = form.baseUrl.trim();
  aiConfig.apiKey = form.apiKey.trim();
  aiConfig.model = form.model.trim();
  aiConfig.rememberKey = form.rememberKey;
  emit('close');
}
</script>

<template>
  <div class="codeplayer-ai-config-mask" @click.self="emit('close')">
    <div class="codeplayer-ai-config">
      <div class="ai-config-head">
        <span>AI 服务配置</span>
        <button class="ai-config-close" type="button" @click="emit('close')">✕</button>
      </div>
      <div class="ai-config-body">
        <label class="ai-field">
          <span>服务商</span>
          <select :value="form.providerId" @change="onProviderChange">
            <option value="openai">OpenAI</option>
            <option value="deepseek">DeepSeek</option>
            <option value="moonshot">Moonshot（Kimi）</option>
            <option value="zhipu">智谱 GLM</option>
            <option value="qwen">通义千问</option>
            <option value="anthropic">Anthropic（Claude）</option>
            <option value="custom">自定义（OpenAI 兼容）</option>
          </select>
        </label>
        <label class="ai-field">
          <span>接口地址</span>
          <input v-model="form.baseUrl" type="text" spellcheck="false" placeholder="https://..." />
        </label>
        <label class="ai-field">
          <span>API Key</span>
          <input v-model="form.apiKey" type="password" placeholder="仅保存在本地浏览器" />
          <label class="ai-key-remember">
            <input v-model="form.rememberKey" type="checkbox" />
            记住密钥（关闭后仅本会话有效，刷新需重新输入）
          </label>
        </label>
        <label class="ai-field">
          <span>模型</span>
          <input
            v-model="form.model"
            type="text"
            spellcheck="false"
            :list="'ai-models-' + form.providerId"
            placeholder="模型 ID"
          />
          <datalist :id="'ai-models-' + form.providerId">
            <option v-for="m in currentPreset.models" :key="m" :value="m" />
          </datalist>
        </label>
        <p v-if="currentPreset.note" class="ai-field-note">{{ currentPreset.note }}</p>
        <p class="ai-field-note">
          密钥仅保存在本地浏览器，不会上传到任何第三方服务。
          对话与代码内容将直接发送至所选模型服务商，请勿包含敏感信息。
        </p>
      </div>
      <div class="ai-config-foot">
        <button class="ai-config-btn" type="button" @click="emit('close')">取消</button>
        <button class="ai-config-btn primary" type="button" @click="save">保存</button>
      </div>
    </div>
  </div>
</template>

<style lang="less">
.codeplayer-ai-config-mask {
  position: fixed;
  inset: 0;
  z-index: 3000;
  background: rgba(0, 0, 0, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
}
.codeplayer-ai-config {
  width: 420px;
  max-width: calc(100vw - 32px);
  background: var(--codeplayer-float-bgc, #fff);
  color: var(--codeplayer-main-color, #333);
  border: 1px solid var(--codeplayer-border-color, #ddd);
  border-radius: 8px;
  box-shadow: var(--codeplayer-menu-shadow, 0 8px 24px rgba(0, 0, 0, 0.2));
  .ai-config-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 14px;
    font-weight: 600;
    border-bottom: 1px solid var(--codeplayer-border-color, #ddd);
    .ai-config-close {
      border: none;
      background: transparent;
      color: inherit;
      cursor: pointer;
      font-size: 14px;
    }
  }
  .ai-config-body {
    padding: 14px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    .ai-field {
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: 12px;
      span {
        color: var(--codeplayer-text-secondary, #888);
      }
      input,
      select {
        height: 30px;
        padding: 0 8px;
        border: 1px solid var(--codeplayer-border-color, #ccc);
        border-radius: 4px;
        background: transparent;
        color: inherit;
        font-size: 12px;
        outline: none;
        &:focus {
          border-color: var(--codeplayer-brand, #1668dc);
        }
      }
    }
    .ai-key-remember {
      display: flex;
      align-items: center;
      gap: 5px;
      font-size: 11px;
      color: var(--codeplayer-text-secondary, #888);
      input {
        accent-color: var(--codeplayer-brand, #1668dc);
      }
    }
    .ai-field-note {
      margin: 0;
      font-size: 11px;
      line-height: 16px;
      color: var(--codeplayer-text-secondary, #999);
    }
  }
  .ai-config-foot {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    padding: 12px 14px;
    border-top: 1px solid var(--codeplayer-border-color, #ddd);
    .ai-config-btn {
      height: 28px;
      padding: 0 14px;
      border: 1px solid var(--codeplayer-border-color, #ccc);
      border-radius: 4px;
      background: transparent;
      color: inherit;
      cursor: pointer;
      font-size: 12px;
      &.primary {
        background: var(--codeplayer-brand, #1668dc);
        border-color: var(--codeplayer-brand, #1668dc);
        color: #fff;
      }
    }
  }
}
</style>
