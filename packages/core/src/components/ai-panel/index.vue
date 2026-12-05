<script setup lang="ts">
import { ref, computed, nextTick, onUnmounted, watch } from 'vue';
import { aiStore, aiConfig, pushMessage, clearMessages } from '@/ai/store';
import { getPreset } from '@/ai/providers';
import { streamChat } from '@/ai/client';
import { buildSystemPrompt, applyGeneratedFiles } from '@/ai/apply';
import { parseAiReply } from '@/ai/parse';
import type { AiChatMessageParam } from '@/ai/client';
import ConfigModal from './config-modal.vue';

const emit = defineEmits<{ (e: 'close'): void }>();
function close() {
  aiStore.panelOpen = false;
}

const input = ref('');
const inputEl = ref<HTMLTextAreaElement>();
const messagesEl = ref<HTMLDivElement>();
let abortController: AbortController | null = null;

const canSend = computed(
  () => !aiStore.streaming && input.value.trim().length > 0 && aiConfig.baseUrl && aiConfig.model
);
const modelLabel = computed(() => `${aiConfig.model || '未配置模型'}`);

function scrollBottom() {
  nextTick(() => {
    const el = messagesEl.value;
    if (el) el.scrollTop = el.scrollHeight;
  });
}

async function send() {
  const question = input.value.trim();
  if (!question || aiStore.streaming) return;
  if (!aiConfig.apiKey) {
    aiStore.configOpen = true;
    return;
  }

  input.value = '';
  pushMessage({ role: 'user', content: question });
  scrollBottom();

  const assistant = pushMessage({ role: 'assistant', content: '' });
  aiStore.streaming = true;
  aiStore.aborted = false;
  aiStore.error = null;
  abortController = new AbortController();

  // 组装消息：系统提示 + 最近 10 条历史 + 本轮问题
  const history: AiChatMessageParam[] = aiStore.messages
    .filter((m) => m !== assistant && m.content)
    .slice(-11, -1)
    .map((m) => ({ role: m.role, content: m.content }));

  const params: AiChatMessageParam[] = [
    { role: 'system', content: buildSystemPrompt() },
    ...history,
    { role: 'user', content: question },
  ];

  try {
    const full = await streamChat({
      api: getPreset(aiConfig.providerId).api,
      baseUrl: aiConfig.baseUrl,
      apiKey: aiConfig.apiKey,
      model: aiConfig.model,
      messages: params,
      signal: abortController.signal,
      onDelta: (text) => {
        assistant.content += text;
        scrollBottom();
      },
    });

    assistant.content = full || assistant.content;
    // 解析代码块并写入项目（预览自动刷新 + 编辑器同步）
    const { blocks } = parseAiReply(assistant.content);
    if (blocks.length) {
      const { applied } = applyGeneratedFiles(blocks);
      assistant.appliedFiles = applied;
    }
    scrollBottom();
  } catch (error) {
    const err = error as Error;
    if (err.name === 'AbortError') {
      assistant.content += aiStore.aborted ? '\n\n（已中止）' : '';
    } else {
      aiStore.error = err.message || String(error);
      if (!assistant.content) assistant.content = `请求出错：${aiStore.error}`;
      scrollBottom();
    }
  } finally {
    aiStore.streaming = false;
    abortController = null;
  }
}

function stop() {
  aiStore.aborted = true;
  abortController?.abort();
}

function onInputKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    void send();
  }
}

// 面板关闭时清理错误态
watch(
  () => aiStore.panelOpen,
  (open) => {
    if (!open) aiStore.error = null;
  }
);
onUnmounted(() => {
  abortController?.abort();
});
</script>

<template>
  <aside class="codeplayer-ai-panel" :class="{ open: aiStore.panelOpen }">
    <div class="ai-panel-head">
      <span class="ai-panel-title">AI 助手</span>
      <span class="ai-panel-model" :title="aiConfig.baseUrl">{{ modelLabel }}</span>
      <button class="ai-panel-icon-btn" type="button" title="清空对话" @click="clearMessages()">
        清空
      </button>
      <button
        class="ai-panel-icon-btn"
        type="button"
        title="AI 服务配置"
        @click="aiStore.configOpen = true"
      >
        ⚙ 设置
      </button>
      <button class="ai-panel-icon-btn" type="button" title="收起" @click="close">✕</button>
    </div>

    <div ref="messagesEl" class="ai-panel-messages">
      <div v-if="aiStore.messages.length === 0" class="ai-panel-empty">
        输入需求描述，AI 将生成或修改项目文件并自动刷新预览。<br />
        例如：「做一个带计数器的按钮组件」「把主标题改成红色渐变」
      </div>
      <template v-for="(m, i) in aiStore.messages" :key="i">
        <div class="ai-msg" :class="m.role">
          <div class="ai-msg-bubble">{{ m.content }}</div>
          <div v-if="m.appliedFiles?.length" class="ai-msg-applied">
            已写入：{{ m.appliedFiles.join('、') }}
          </div>
        </div>
      </template>
      <div v-if="aiStore.streaming" class="ai-msg assistant streaming">
        <div class="ai-msg-bubble streaming-dot">▍</div>
      </div>
      <div v-if="aiStore.error" class="ai-panel-error">{{ aiStore.error }}</div>
    </div>

    <div class="ai-panel-input">
      <textarea
        ref="inputEl"
        v-model="input"
        rows="3"
        placeholder="描述你的需求，Enter 发送，Shift+Enter 换行"
        @keydown="onInputKeydown"
      />
      <div class="ai-panel-input-foot">
        <span class="ai-panel-hint">密钥仅存本地 · 由所配置的大模型服务直接响应</span>
        <button v-if="aiStore.streaming" class="ai-send-btn stop" type="button" @click="stop">
          停止
        </button>
        <button v-else class="ai-send-btn" type="button" :disabled="!canSend" @click="send">
          发送
        </button>
      </div>
    </div>

    <ConfigModal v-if="aiStore.configOpen" @close="aiStore.configOpen = false" />
  </aside>
</template>

<style lang="less">
.codeplayer-ai-panel {
  position: fixed;
  top: 36px;
  right: -420px;
  width: 400px;
  bottom: 0;
  z-index: 1500;
  display: flex;
  flex-direction: column;
  background: var(--codeplayer-float-bgc, #fff);
  color: var(--codeplayer-main-color, #333);
  border-left: 1px solid var(--codeplayer-border-color, #ddd);
  box-shadow: -8px 0 24px rgba(0, 0, 0, 0.15);
  transition: right 0.25s ease;
  &.open {
    right: 0;
  }

  // 移动端：全宽抽屉，顶部避让工具栏与移动端 tabs，底部避让 iOS 主页指示条
  @media (max-width: 480px) {
    width: 100vw;
    right: -100vw;
    top: 76px;
    &.open {
      right: 0;
    }
    .ai-panel-input {
      padding-bottom: calc(8px + env(safe-area-inset-bottom, 0px));
    }
  }

  .ai-panel-head {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 10px;
    border-bottom: 1px solid var(--codeplayer-border-color, #ddd);
    .ai-panel-title {
      font-weight: 600;
      font-size: 13px;
    }
    .ai-panel-model {
      flex: 1;
      font-size: 11px;
      color: var(--codeplayer-text-secondary, #999);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .ai-panel-icon-btn {
      border: 1px solid var(--codeplayer-border-color, #ddd);
      border-radius: 4px;
      background: transparent;
      color: var(--codeplayer-text-secondary, #888);
      font-size: 11px;
      height: 22px;
      padding: 0 8px;
      cursor: pointer;
      &:hover {
        color: var(--codeplayer-brand, #1668dc);
        border-color: var(--codeplayer-brand, #1668dc);
      }
    }
  }

  .ai-panel-messages {
    flex: 1;
    overflow: auto;
    padding: 10px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    .ai-panel-empty {
      font-size: 12px;
      line-height: 20px;
      color: var(--codeplayer-text-secondary, #999);
      padding: 8px;
    }
    .ai-msg {
      max-width: 92%;
      &.user {
        align-self: flex-end;
        .ai-msg-bubble {
          background: var(--codeplayer-brand, #1668dc);
          color: #fff;
          border-radius: 8px 8px 2px 8px;
        }
      }
      &.assistant {
        align-self: flex-start;
        .ai-msg-bubble {
          background: var(--codeplayer-hover-bgc, rgba(127, 127, 127, 0.12));
          border-radius: 8px 8px 8px 2px;
          white-space: pre-wrap;
          word-break: break-word;
          max-height: 320px;
          overflow: auto;
        }
      }
      .ai-msg-bubble {
        padding: 8px 10px;
        font-size: 12px;
        line-height: 18px;
      }
      .ai-msg-applied {
        margin-top: 4px;
        font-size: 11px;
        color: var(--codeplayer-brand, #1668dc);
      }
    }
    .ai-msg-bubble.streaming-dot {
      animation: ai-blink 0.8s infinite;
      min-width: 14px;
    }
    .ai-panel-error {
      font-size: 12px;
      color: var(--codeplayer-error-text, #ffbbbb);
      background: var(--codeplayer-error-bgc, #2b1a1d);
      border: 1px solid var(--codeplayer-error-border, #f53f3f);
      border-radius: 4px;
      padding: 6px 8px;
      white-space: pre-wrap;
      word-break: break-all;
    }
  }

  .ai-panel-input {
    border-top: 1px solid var(--codeplayer-border-color, #ddd);
    padding: 8px;
    textarea {
      width: 100%;
      box-sizing: border-box;
      resize: none;
      border: 1px solid var(--codeplayer-border-color, #ccc);
      border-radius: 4px;
      background: transparent;
      color: inherit;
      font-size: 12px;
      line-height: 18px;
      padding: 6px 8px;
      outline: none;
      &:focus {
        border-color: var(--codeplayer-brand, #1668dc);
      }
    }
    .ai-panel-input-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-top: 6px;
      .ai-panel-hint {
        font-size: 10px;
        color: var(--codeplayer-text-secondary, #999);
      }
      .ai-send-btn {
        height: 26px;
        padding: 0 16px;
        border: none;
        border-radius: 4px;
        background: var(--codeplayer-brand, #1668dc);
        color: #fff;
        cursor: pointer;
        font-size: 12px;
        &:disabled {
          opacity: 0.4;
          cursor: not-allowed;
        }
        &.stop {
          background: var(--codeplayer-error-border, #f53f3f);
        }
      }
    }
  }
}
@keyframes ai-blink {
  50% {
    opacity: 0.2;
  }
}
</style>
