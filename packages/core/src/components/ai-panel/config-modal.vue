<script setup lang="ts">
import { reactive, computed, watch } from 'vue';
import { AI_PROVIDERS, getPreset } from '@/ai/providers';
import { aiConfig, saveAiConfig } from '@/ai/store';

const emit = defineEmits<{ (e: 'close'): void }>();

// 弹窗内是草稿：只有点「保存」才写入 aiConfig；「取消」/点遮罩/✕ 都不影响已生效配置
const form = reactive({
  providerId: aiConfig.providerId,
  baseUrl: aiConfig.baseUrl,
  apiKey: aiConfig.apiKey,
  model: aiConfig.model,
  rememberKey: aiConfig.rememberKey,
});

// 弹窗打开期间各服务商输入过的密钥（未保存）：来回切换服务商时不必重复输入
const draftKeys = reactive<Record<string, string>>({ ...aiConfig.providerKeys });
watch(
  () => [form.providerId, form.apiKey] as const,
  ([id, key]) => {
    draftKeys[id] = key;
  }
);

const currentPreset = computed(() => getPreset(form.providerId));
const errors = reactive({ baseUrl: '', model: '' });

function onProviderChange(e: Event) {
  const preset = getPreset((e.target as HTMLSelectElement).value);
  form.providerId = preset.id;
  form.baseUrl = preset.baseUrl;
  form.model = preset.models[0] ?? '';
  // 密钥按服务商隔离：带出该服务商自己保存过的密钥，没有则留空。
  // 不沿用上一家的密钥——否则会把 A 家的密钥随请求发到 B 家的接口
  form.apiKey = draftKeys[preset.id] ?? '';
}

function validate(): boolean {
  errors.baseUrl = /^https?:\/\/\S+$/i.test(form.baseUrl.trim())
    ? ''
    : '接口地址需以 http:// 或 https:// 开头';
  errors.model = form.model.trim() ? '' : '请填写模型 ID';
  return !errors.baseUrl && !errors.model;
}

function save() {
  if (!validate()) return;
  saveAiConfig({ ...form });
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
            <option v-for="preset in AI_PROVIDERS" :key="preset.id" :value="preset.id">
              {{ preset.label }}
            </option>
          </select>
        </label>
        <label class="ai-field">
          <span>接口地址</span>
          <input
            v-model="form.baseUrl"
            type="text"
            spellcheck="false"
            placeholder="https://..."
            :aria-invalid="!!errors.baseUrl"
            @input="errors.baseUrl = ''"
          />
          <em v-if="errors.baseUrl" class="ai-field-error">{{ errors.baseUrl }}</em>
        </label>
        <label class="ai-field">
          <span>API Key</span>
          <input
            v-model="form.apiKey"
            type="password"
            placeholder="仅保存在本地浏览器"
            autocomplete="off"
          />
          <label class="ai-key-remember">
            <input v-model="form.rememberKey" type="checkbox" />
            记住密钥（关闭后仅当前标签页有效，刷新仍可用）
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
            :aria-invalid="!!errors.model"
            @input="errors.model = ''"
          />
          <datalist :id="'ai-models-' + form.providerId">
            <option v-for="m in currentPreset.models" :key="m" :value="m" />
          </datalist>
          <em v-if="errors.model" class="ai-field-error">{{ errors.model }}</em>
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
  max-height: calc(100vh - 32px);
  overflow: auto;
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
        &[aria-invalid='true'] {
          border-color: var(--codeplayer-error-border, #f53f3f);
        }
      }
      .ai-field-error {
        font-style: normal;
        color: var(--codeplayer-error-text, #cf1322);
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
