<script setup lang="ts">
import { reactive, computed, ref, onMounted, onBeforeUnmount } from 'vue';
import { AI_PROVIDERS, getPreset } from '@/ai/providers';
import {
  aiConfig,
  aiStore,
  saveAiConfig,
  resolveProviderSettings,
  validateProviderSettings,
  type AiProviderSettings,
} from '@/ai/store';

const emit = defineEmits<{ (e: 'close'): void }>();

// 弹窗里是草稿，只有点「保存」才写入 aiConfig；「取消」/点遮罩/✕ 都不影响已保存的配置。
// 地址、模型、密钥都是每家服务商各一份草稿：来回切换服务商时各自填过的内容都还在，
// 可以一次把好几家都配好再保存
const draftSettings = reactive<Record<string, AiProviderSettings>>(
  JSON.parse(JSON.stringify(aiConfig.providers))
);
const draftKeys = reactive<Record<string, string>>({ ...aiConfig.providerKeys });
const form = reactive({
  // 从面板的服务商菜单进来的，直接定位到那一家
  providerId: getPreset(aiStore.configProviderId || aiConfig.providerId).id,
  rememberKey: aiConfig.rememberKey,
});

type Field = 'baseUrl' | 'model';
const errors = reactive({ baseUrl: '', model: '' });

const currentPreset = computed(() => getPreset(form.providerId));
/** 当前服务商的草稿（没填过就是两个空串） */
const currentDraft = computed(() => draftSettings[form.providerId] ?? { baseUrl: '', model: '' });
const apiKeyInput = computed(() => draftKeys[form.providerId] ?? '');
/** 留空时实际会用的值（预设值），显示在输入框的占位文字里 */
const effective = computed(() => resolveProviderSettings(form.providerId, currentDraft.value));
/** 有预设值可恢复、并且当前填了别的内容时，才显示「恢复默认」 */
const customized = computed(
  () =>
    (!!currentPreset.value.baseUrl || !!currentPreset.value.models.length) &&
    (!!currentDraft.value.baseUrl || !!currentDraft.value.model)
);

function setField(field: Field, event: Event) {
  draftSettings[form.providerId] = {
    ...currentDraft.value,
    [field]: (event.target as HTMLInputElement).value,
  };
  errors[field] = '';
}

function setApiKey(event: Event) {
  draftKeys[form.providerId] = (event.target as HTMLInputElement).value;
}

function resetToDefault() {
  delete draftSettings[form.providerId];
  errors.baseUrl = '';
  errors.model = '';
}

/**
 * 因为别家填错被带过去修改时，记住原本选中的那一家：改完再点保存，
 * 生效的仍是用户原本选的服务商，而不是被带去的那家
 */
let jumpedFrom = '';

/** 用户自己动了服务商下拉框：以用户现在的选择为准 */
function onProviderPick() {
  jumpedFrom = '';
}

function save() {
  const wanted = jumpedFrom || form.providerId;
  // 填过的服务商逐家校验：哪一家有问题就跳到哪一家并标出来
  for (const preset of AI_PROVIDERS) {
    const draft = draftSettings[preset.id];
    const isCurrent = preset.id === wanted;
    // 完全没填过的服务商不校验（否则没配过的"自定义"会永远拦着不让保存）
    if (!isCurrent && !draft?.baseUrl && !draft?.model) continue;
    const result = validateProviderSettings(preset.id, draft);
    if (result.baseUrl || result.model) {
      if (!isCurrent) jumpedFrom = wanted;
      form.providerId = preset.id;
      Object.assign(errors, result);
      return;
    }
  }
  jumpedFrom = '';
  errors.baseUrl = '';
  errors.model = '';
  saveAiConfig({
    providerId: wanted,
    rememberKey: form.rememberKey,
    providers: { ...draftSettings },
    providerKeys: { ...draftKeys },
  });
  emit('close');
}

// 键盘：Esc 等同取消；打开后焦点进入弹窗，关闭后回到原来的位置
let previouslyFocused: HTMLElement | null = null;
function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape') return;
  event.stopPropagation();
  emit('close');
}
onMounted(() => {
  previouslyFocused = document.activeElement as HTMLElement | null;
  document.addEventListener('keydown', onKeydown, true);
  // 优先把焦点交给还没填的第一项
  const target =
    (!effective.value.baseUrl && 'ai-cfg-base-url') ||
    (!apiKeyInput.value && 'ai-cfg-api-key') ||
    (!effective.value.model && 'ai-cfg-model') ||
    'ai-cfg-provider';
  (document.getElementById(target) as HTMLElement | null)?.focus?.();
});
onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKeydown, true);
  previouslyFocused?.focus?.();
});
</script>

<template>
  <div class="codeplayer-ai-config-mask" @click.self="emit('close')">
    <div class="codeplayer-ai-config" role="dialog" aria-label="AI 服务配置">
      <div class="ai-config-head">
        <span>AI 服务配置</span>
        <button class="ai-config-close" type="button" aria-label="关闭" @click="emit('close')">
          ✕
        </button>
      </div>
      <div class="ai-config-body">
        <div class="ai-field">
          <label class="ai-field-label" for="ai-cfg-provider">服务商</label>
          <select id="ai-cfg-provider" v-model="form.providerId" @change="onProviderPick">
            <option v-for="preset in AI_PROVIDERS" :key="preset.id" :value="preset.id">
              {{ preset.label }}
            </option>
          </select>
          <p class="ai-field-note">每一家服务商的接口地址、模型和密钥各自保存，切换时互不影响。</p>
        </div>
        <div class="ai-field">
          <div class="ai-field-label">
            <label for="ai-cfg-base-url">接口地址</label>
            <button
              v-if="customized"
              class="ai-field-reset"
              type="button"
              title="地址和模型都改回这家服务商的默认值"
              @click="resetToDefault"
            >
              恢复默认
            </button>
          </div>
          <input
            id="ai-cfg-base-url"
            :value="currentDraft.baseUrl"
            type="text"
            spellcheck="false"
            autocomplete="off"
            :placeholder="
              currentPreset.baseUrl ? `留空使用默认：${currentPreset.baseUrl}` : 'https://…（必填）'
            "
            :title="effective.baseUrl"
            :aria-invalid="!!errors.baseUrl"
            @input="setField('baseUrl', $event)"
          />
          <em v-if="errors.baseUrl" class="ai-field-error">{{ errors.baseUrl }}</em>
        </div>
        <div class="ai-field">
          <div class="ai-field-label">
            <label for="ai-cfg-model">模型</label>
            <span v-if="currentDraft.model && currentPreset.models.length" class="ai-field-hint">
              默认 {{ currentPreset.models[0] }}
            </span>
          </div>
          <input
            id="ai-cfg-model"
            :value="currentDraft.model"
            type="text"
            spellcheck="false"
            autocomplete="off"
            :list="'ai-models-' + form.providerId"
            :placeholder="
              currentPreset.models.length
                ? `留空使用默认：${currentPreset.models[0]}`
                : '模型 ID（必填）'
            "
            :aria-invalid="!!errors.model"
            @input="setField('model', $event)"
          />
          <datalist :id="'ai-models-' + form.providerId">
            <option v-for="m in currentPreset.models" :key="m" :value="m" />
          </datalist>
          <em v-if="errors.model" class="ai-field-error">{{ errors.model }}</em>
        </div>
        <div class="ai-field">
          <label class="ai-field-label" for="ai-cfg-api-key">API Key</label>
          <input
            id="ai-cfg-api-key"
            :value="apiKeyInput"
            type="password"
            placeholder="仅保存在本地浏览器"
            autocomplete="off"
            @input="setApiKey"
          />
          <label class="ai-key-remember">
            <input v-model="form.rememberKey" type="checkbox" />
            记住密钥（关闭后仅当前标签页有效，刷新仍可用）
          </label>
        </div>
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
      .ai-field-label {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        min-height: 16px;
        color: var(--codeplayer-text-secondary, #888);
        label {
          cursor: pointer;
        }
        .ai-field-hint {
          font-size: 11px;
          color: var(--codeplayer-tertiary-color, #aaa);
        }
        .ai-field-reset {
          border: none;
          background: transparent;
          padding: 0;
          font-size: 11px;
          color: var(--codeplayer-brand, #1668dc);
          cursor: pointer;
          &:hover {
            text-decoration: underline;
          }
        }
      }
      // 只管文本框和下拉框：「记住密钥」的复选框在 .ai-key-remember 里，不能被套上输入框的边框和高度
      > input,
      > select {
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
