<script setup lang="ts">
import { ref, computed, nextTick, onMounted, onUnmounted } from 'vue';
import {
  aiStore,
  aiConfig,
  pushMessage,
  clearMessages,
  activeSettings,
  switchAiProvider,
} from '@/ai/store';
import type { AiChatMessage } from '@/ai/store';
import { AI_PROVIDERS } from '@/ai/providers';
import { streamChat, describeAiError } from '@/ai/client';
import type { AiChatMessageParam } from '@/ai/client';
import {
  buildSystemPrompt,
  acceptChange,
  revertChanges,
  buildChangesFromBlocks,
  isStale,
} from '@/ai/apply';
import { parseAiReply, parseMessageSegments, isValidTargetFilename } from '@/ai/parse';
import type { MessageSegment } from '@/ai/parse';
import { buildHistory } from '@/ai/history';
import type { PendingFileChange } from '@/ai/diff';
import { aiSelection, clearAiSelection } from '@/ai/selection';
import { estimateTokens, formatTokens } from '@/ai/usage';
import { dialog } from '@/utils';
import { store } from '@/store';
import RightMenu, { activeClass } from '@/components/menus';
import ConfigModal from './config-modal.vue';

type CodeSegment = Extract<MessageSegment, { type: 'code' }>;
/** 渲染用代码段：reviewed 标记该代码块已由 diff 卡片代表，不再重复显示 */
type RenderSegment = MessageSegment & { reviewed?: boolean };

const input = ref('');
const inputEl = ref<HTMLTextAreaElement>();
const messagesEl = ref<HTMLDivElement>();
const copiedKey = ref('');
let copiedTimer: ReturnType<typeof setTimeout> | null = null;
let abortController: AbortController | null = null;
/** 本次请求是否由用户主动中止（点击停止 / 组件卸载） */
let stoppedByUser = false;

const suggestions = [
  '做一个支持拖拽排序的任务看板',
  '实现一个本地存储的待办清单（回车添加、点击完成）',
  '为当前页面添加深色模式切换',
];

const hasSelection = computed(() => aiSelection.text.length > 0);

/** 当前服务商实际生效的请求参数：地址、模型、密钥都是这一家自己保存的 */
const active = computed(() => activeSettings(aiConfig));
const canSend = computed(
  () =>
    !aiStore.streaming &&
    input.value.trim().length > 0 &&
    !!active.value.baseUrl &&
    !!active.value.model
);
// 预设名里的括号说明（如 "Anthropic（Claude）"）在顶栏的小胶囊里放不下，只留主体
const providerShortName = computed(() => active.value.preset.label.replace(/（.*?）/g, '').trim());
const modelLabel = computed(
  () => `${providerShortName.value} · ${active.value.model || '未配置模型'}`
);
const totalUsage = computed(() => formatTokens(aiStore.usage.prompt + aiStore.usage.completion));

// ---------- 消息渲染 ----------

/**
 * 拆分消息为文本段 / 代码段。
 * - 未闭合的代码围栏只在"这条消息确实还在生成"时才显示成生成中
 *   （被停止 / 出错后留下的半截代码块是普通代码块）
 * - 每个文件名第一次出现的代码块若已进入审查列表，则标记 reviewed：
 *   它由 diff 卡片代表，不再重复显示；同名后续代码块（被拒绝的重复块）照常显示
 */
/** 该条消息是否正在生成（只有最后一条、且处于流式状态的消息） */
function isGenerating(index: number): boolean {
  return aiStore.streaming && index === aiStore.messages.length - 1;
}

function segmentsOf(message: AiChatMessage, index: number): RenderSegment[] {
  const segments = parseMessageSegments(message.content, isGenerating(index)) as RenderSegment[];
  const seen = new Set<string>();
  for (const seg of segments) {
    if (seg.type !== 'code' || !seg.filename || seen.has(seg.filename)) continue;
    seen.add(seg.filename);
    seg.reviewed = !!message.changes?.some((c) => c.filename === seg.filename);
  }
  return segments;
}

/**
 * 带文件名却没有进入审查列表的代码块，给出原因：
 * 代码块不完整 / 同名重复 / 文件类型不受支持 / 与现有文件内容相同
 */
function unwrittenReason(message: AiChatMessage, seg: CodeSegment): string {
  if (seg.incomplete) {
    return `未写入 ${seg.filename}：代码块不完整（回答在此处被中止或中断）`;
  }
  const rejected = message.rejected?.find((r) => r.filename === seg.filename);
  if (rejected) return `未写入 ${seg.filename}：${rejected.reason}`;
  if (!isValidTargetFilename(seg.filename)) {
    return `未写入 ${seg.filename}：文件名不合法或文件类型不受支持`;
  }
  return `${seg.filename} 与当前文件内容相同，无需应用`;
}

function hasAccepted(message: AiChatMessage): boolean {
  return !!message.changes?.some((c) => c.state === 'accepted');
}

function scrollBottom() {
  nextTick(() => {
    const el = messagesEl.value;
    if (el) el.scrollTop = el.scrollHeight;
  });
}

/**
 * 消息区是否贴近底部。流式输出时只有原本就贴着底部才自动跟随——
 * 用户往上翻看早先的内容时，不能每个增量都把视图拽回底部
 */
function isNearBottom() {
  const el = messagesEl.value;
  if (!el) return true;
  return el.scrollHeight - el.scrollTop - el.clientHeight < 48;
}

function autosize() {
  const el = inputEl.value;
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight, 140) + 'px';
}

async function copyText(text: string, key: string) {
  let ok: boolean;
  try {
    await navigator.clipboard.writeText(text);
    ok = true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    ok = document.execCommand('copy');
    ta.remove();
  }
  if (!ok) return;
  copiedKey.value = key;
  if (copiedTimer) clearTimeout(copiedTimer);
  copiedTimer = setTimeout(() => (copiedKey.value = ''), 1500);
}

function clearSelection() {
  clearAiSelection();
}

// 选中代码快捷操作：以操作语义发送，自动附带选中上下文
function quickAction(word: string) {
  input.value = word;
  void send();
}

/** 回答里已完整闭合的文件块进入审查列表；被拒绝的块记录原因 */
function collectChanges(assistant: AiChatMessage) {
  const { blocks } = parseAiReply(assistant.content);
  if (!blocks.length) return;
  const { changes, rejected } = buildChangesFromBlocks(blocks);
  if (changes.length) assistant.changes = changes;
  if (rejected.length) assistant.rejected = rejected;
}

async function send() {
  const question = input.value.trim();
  if (!question || aiStore.streaming) return;
  // 点击发送与回车发送走同一道校验。此前回车不校验接口地址：地址为空时请求会
  // 以相对路径发到宿主网站自己的域名下（连同密钥和对话内容）
  if (!active.value.apiKey || !active.value.baseUrl || !active.value.model) {
    openConfig();
    return;
  }

  // 选中代码作为上下文前置
  let userContent = question;
  if (aiSelection.text) {
    userContent = `选中代码（${aiSelection.file}，第 ${aiSelection.lines} 行）：\n\`\`\`\n${aiSelection.text}\n\`\`\`\n\n需求：${question}`;
  }

  input.value = '';
  autosize();
  const userMessage = pushMessage({ role: 'user', content: userContent });
  scrollBottom();

  const assistant = pushMessage({ role: 'assistant', content: '' });
  aiStore.streaming = true;
  stoppedByUser = false;
  abortController = new AbortController();

  const params: AiChatMessageParam[] = [
    { role: 'system', content: buildSystemPrompt() },
    // 本轮的提问与回答占位已在 messages 里：从历史中排除，提问在末尾单独追加一次
    ...buildHistory(aiStore.messages, [userMessage, assistant]),
    { role: 'user', content: userContent },
  ];

  // token 用量估算（prompt）
  const promptText = params.map((m) => m.content).join('\n');
  aiStore.usage.prompt += estimateTokens(promptText);

  try {
    const { preset, baseUrl, apiKey, model } = active.value;
    const full = await streamChat({
      api: preset.api,
      baseUrl,
      apiKey,
      model,
      messages: params,
      signal: abortController.signal,
      onDelta: (text) => {
        const follow = isNearBottom();
        assistant.content += text;
        if (follow) scrollBottom();
      },
    });
    assistant.content = full || assistant.content;
    if (!assistant.content.trim()) {
      assistant.failed = true;
      assistant.error = '模型没有返回任何内容，请重试或更换模型';
    }
  } catch (error) {
    if (stoppedByUser) {
      assistant.aborted = true;
    } else {
      // 失败原因记在消息上（随消息展示，重新打开面板后仍可见），不写进回答内容
      assistant.failed = true;
      assistant.error = describeAiError(error);
    }
  } finally {
    // 不论成功、中止还是出错：已完整闭合的文件块都进入审查，
    // 被中止 / 中断的回答里已经生成完的文件仍然可以接受
    collectChanges(assistant);
    aiStore.usage.completion += estimateTokens(assistant.content);
    aiStore.streaming = false;
    abortController = null;
    scrollBottom();
  }
}

function stop() {
  stoppedByUser = true;
  abortController?.abort();
}

function onInputKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    void send();
  }
}

function onTextareaInput() {
  autosize();
}

function close() {
  aiStore.panelOpen = false;
}

function confirmClear() {
  if (!aiStore.messages.length) return;
  dialog({
    title: '清空对话',
    content: '将删除全部对话历史与 token 用量统计，此操作无法恢复。确定清空吗？',
    confirmText: '清空',
    confirm: () => {
      if (aiStore.streaming) stop();
      clearMessages();
    },
  });
}

// ---------- 变更审查操作 ----------

function applyChange(message: AiChatMessage, change: PendingFileChange) {
  if (!acceptChange(change, { force: true })) return;
  message.reverted = false;
  void nextTick(scrollBottom);
}

/** 过期变更（目标文件在 AI 回答后被改动过）需要用户确认覆盖 */
function confirmStale(message: AiChatMessage, stale: PendingFileChange[]) {
  const names = stale.map((c) => c.filename).join('、');
  dialog({
    title: '文件在 AI 回答后被改动过',
    content: `${names} 的当前内容与 AI 生成时不一样（你手动改过，或先接受了另一处变更）。${
      stale.length > 1 ? '全部接受' : '接受'
    }将用 AI 的版本覆盖当前内容，这些改动会丢失。`,
    confirmText: stale.length > 1 ? '覆盖并全部接受' : '覆盖并接受',
    cancelText: '取消',
    confirm: () => {
      for (const c of stale) applyChange(message, c);
      void nextTick(scrollBottom);
    },
  });
}

function acceptOne(message: AiChatMessage, change: PendingFileChange) {
  if (change.state !== 'pending') return;
  // 卡片上的 diff 已不是真实差异，接受会静默覆盖期间的其他改动
  if (isStale(change)) {
    confirmStale(message, [change]);
    return;
  }
  applyChange(message, change);
}

function rejectOne(change: PendingFileChange) {
  if (change.state === 'pending') change.state = 'rejected';
}

function acceptAll(message: AiChatMessage) {
  const pending = (message.changes ?? []).filter((c) => c.state === 'pending');
  const stale = pending.filter((c) => isStale(c));
  for (const c of pending) {
    // 多个过期文件合并成一次确认（dialog 是单例，逐个弹会互相顶掉）
    if (!isStale(c)) applyChange(message, c);
  }
  if (stale.length) confirmStale(message, stale);
  void nextTick(scrollBottom);
}

function rejectAll(changes: PendingFileChange[]) {
  for (const c of changes) {
    if (c.state === 'pending') c.state = 'rejected';
  }
}

function undoChanges(message: AiChatMessage) {
  const applied = message.changes?.filter((c) => c.state === 'accepted') ?? [];
  if (!applied.length) return;
  const doUndo = () => {
    revertChanges(
      applied.map((c) => ({ filename: c.filename, code: c.oldCode })),
      message.changes
    );
    message.reverted = true;
    void nextTick(scrollBottom);
  };
  // 撤销是无条件的快照回滚。文件在这次写入之后又被改过（手动修改、后来又接受了别的变更、
  // 被重命名或删除）时直接回滚会把这些改动悄悄抹掉——先让用户确认
  const diverged = applied.filter((c) => (store.files[c.filename]?.code ?? null) !== c.newCode);
  if (!diverged.length) {
    doUndo();
    return;
  }
  const names = diverged.map((c) => c.filename).join('、');
  dialog({
    title: '撤销会覆盖之后的改动',
    content: `${names} 在这次 AI 写入之后又被改动过（手动修改、接受了后来的变更，或被重命名 / 删除）。撤销将把${
      diverged.length > 1 ? '这些文件' : '它'
    }恢复到 AI 写入之前的内容，之后的改动会丢失。`,
    confirmText: '仍要撤销',
    cancelText: '取消',
    confirm: doUndo,
  });
}

function toggleExpand(change: PendingFileChange) {
  change.expanded = !change.expanded;
}

// ---------- 服务商切换（面板顶部的服务商菜单） ----------

const pillDOM = ref<HTMLElement>();
let providerMenu: RightMenu | undefined;

/** 打开配置弹窗。providerId 指定定位到哪一家（空串 = 当前使用的这家） */
function openConfig(providerId = '') {
  aiStore.configProviderId = providerId;
  aiStore.configOpen = true;
}

function closeConfig() {
  aiStore.configOpen = false;
  aiStore.configProviderId = '';
}

/** 某一家服务商现在能不能直接用（接口地址、模型、密钥齐全） */
function isUsableProvider(providerId: string): boolean {
  const { baseUrl, model, apiKey } = activeSettings({ ...aiConfig, providerId });
  return !!baseUrl && !!model && !!apiKey;
}

/** 键盘（回车 / 空格）打开菜单：RightMenu 监听的是 click，按钮上的回车 / 空格自己派发一次 */
const openProviderMenu = () =>
  pillDOM.value?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

onMounted(() => {
  providerMenu = new RightMenu(
    { el: pillDOM.value as HTMLElement, mode: 'click', theme: 'mac', minWidth: '220px' },
    () => [
      // 每家服务商一项：右侧灰字是这家当前用的模型，没填密钥的标"未配置"。
      // 配好的点一下就切过去；没配好的切过去并直接打开配置
      ...AI_PROVIDERS.map((preset) => {
        const usable = isUsableProvider(preset.id);
        return {
          type: 'li' as const,
          text: preset.label,
          hint: usable ? activeSettings({ ...aiConfig, providerId: preset.id }).model : '未配置',
          class: preset.id === aiConfig.providerId ? activeClass : '',
          arrow: true,
          uniqueActive: true,
          close: true,
          callback: () => {
            switchAiProvider(preset.id);
            if (!usable) openConfig(preset.id);
          },
        };
      }),
      { type: 'hr' as const },
      {
        type: 'li' as const,
        text: '服务配置…',
        close: true,
        callback: () => openConfig(),
      },
    ]
  );
});

onUnmounted(() => {
  // 组件卸载时中止进行中的请求，按"用户中止"处理（不是请求失败）
  stoppedByUser = true;
  abortController?.abort();
  if (copiedTimer) clearTimeout(copiedTimer);
  // 菜单挂在 body 上，卸载时一并清掉
  providerMenu?.destroy();
});
</script>

<template>
  <aside class="codeplayer-ai-panel" :class="{ open: aiStore.panelOpen }">
    <div class="ai-panel-head">
      <span class="ai-panel-brand">
        <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor">
          <path
            d="M12 2l1.8 5.4L19 9l-5.2 1.6L12 16l-1.8-5.4L5 9l5.2-1.6L12 2zm6.5 11l.9 2.6 2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9.9-2.6z"
          />
        </svg>
        AI 助手
      </span>
      <button
        ref="pillDOM"
        class="ai-model-pill"
        type="button"
        :title="`${active.preset.label} · ${active.model || '未配置模型'}\n${active.baseUrl}\n点击切换服务商`"
        aria-label="切换 AI 服务商"
        aria-haspopup="menu"
        @keydown.enter.prevent="openProviderMenu"
        @keydown.space.prevent="openProviderMenu"
      >
        <span class="ai-model-pill-text">{{ modelLabel }}</span>
        <span v-if="aiStore.usage.prompt + aiStore.usage.completion > 0" class="ai-usage-badge">
          ≈{{ totalUsage }} tok
        </span>
      </button>
      <span class="ai-head-space" />
      <button class="ai-head-btn" type="button" title="清空对话" @click="confirmClear">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
          <path
            d="M6 7h12l-1 13a1 1 0 0 1-1 .9H8a1 1 0 0 1-1-.9L6 7zm3-4h6l1 2H8l1-2zM5 5h14v2H5V5z"
          />
        </svg>
      </button>
      <button class="ai-head-btn" type="button" title="AI 服务配置" @click="openConfig()">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
          <path
            d="M12 15.5A3.5 3.5 0 1 1 12 8.5a3.5 3.5 0 0 1 0 7zm7.4-3.5c0-.5 0-1-.1-1.4l2.1-1.6-2-3.5-2.5 1a7.3 7.3 0 0 0-1.3-.8L15.2 3h-4l-.4 2.6c-.5.2-1 .5-1.4.8l-2.4-1-2 3.4 2 1.7a7.4 7.4 0 0 0 0 2.9l-2 1.7 2 3.4 2.5-1c.4.4.9.7 1.4.9l.4 2.6h4l.4-2.6c.5-.2 1-.5 1.4-.8l2.4 1 2-3.4-2.1-1.7c.1-.5.2-1 .2-1.4z"
          />
        </svg>
      </button>
      <button class="ai-head-btn" type="button" title="收起" @click="close">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
          <path
            d="M18.3 5.7 12 12l6.3 6.3-1.4 1.4L10.6 13.4 4.3 19.7 2.9 18.3 9.2 12 2.9 5.7l1.4-1.4 6.3 6.3 6.3-6.3 1.4 1.4z"
          />
        </svg>
      </button>
    </div>

    <div ref="messagesEl" class="ai-panel-messages">
      <div v-if="aiStore.messages.length === 0" class="ai-empty">
        <div class="ai-empty-icon">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor">
            <path
              d="M12 2l1.8 5.4L19 9l-5.2 1.6L12 16l-1.8-5.4L5 9l5.2-1.6L12 2zm6.5 11l.9 2.6 2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9.9-2.6z"
            />
          </svg>
        </div>
        <div class="ai-empty-title">AI 助手</div>
        <div class="ai-empty-desc">
          描述需求，AI 将生成或修改项目文件并自动刷新预览。<br />
          发送内容（含代码）将传输至所选模型服务商，请勿包含敏感信息。
        </div>
        <div class="ai-suggest-list">
          <button
            v-for="tip in suggestions"
            :key="tip"
            class="ai-suggest-chip"
            type="button"
            @click="
              input = tip;
              autosize();
            "
          >
            <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor">
              <path d="M12 2l1.8 5.4L19 9l-5.2 1.6L12 16l-1.8-5.4L5 9l5.2-1.6L12 2z" />
            </svg>
            {{ tip }}
          </button>
        </div>
      </div>

      <template v-for="(m, i) in aiStore.messages" :key="i">
        <div v-if="m.role === 'user'" class="ai-turn-user">
          <div class="ai-user-bubble">{{ m.content }}</div>
        </div>
        <div v-else class="ai-turn-assistant">
          <div class="ai-assistant-label">
            <span class="ai-avatar">
              <svg viewBox="0 0 24 24" width="11" height="11" fill="currentColor">
                <path d="M12 2l1.8 5.4L19 9l-5.2 1.6L12 16l-1.8-5.4L5 9l5.2-1.6L12 2z" />
              </svg>
            </span>
            <span>AI</span>
            <span v-if="m.failed" class="ai-state-tag failed">请求失败</span>
            <span v-else-if="m.aborted" class="ai-state-tag">已中止</span>
            <!-- 撤销只在"本次回答确有已接受变更"时出现；撤销后再次接受可再次撤销 -->
            <button
              v-if="hasAccepted(m)"
              class="ai-undo-btn"
              type="button"
              title="撤销本次 AI 写入的所有变更"
              @click="undoChanges(m)"
            >
              撤销
            </button>
            <span v-else-if="m.reverted" class="ai-reverted-tag">已撤销</span>
          </div>
          <div class="ai-assistant-body">
            <template v-for="(seg, si) in segmentsOf(m, i)" :key="si">
              <div v-if="seg.type === 'text' && seg.text.trim()" class="ai-seg-text">
                {{ seg.text }}
              </div>
              <template v-if="seg.type === 'code' && (seg.code || seg.filename) && !seg.reviewed">
                <div class="ai-code-block" :class="{ streaming: seg.streaming }">
                  <div class="ai-code-head">
                    <span class="ai-code-file">{{ seg.filename || seg.lang || '代码' }}</span>
                    <button
                      class="ai-code-copy"
                      type="button"
                      @click="copyText(seg.code, i + '-' + si)"
                    >
                      {{ copiedKey === i + '-' + si ? '已复制' : '复制' }}
                    </button>
                  </div>
                  <pre class="ai-code-pre"><code>{{ seg.code }}</code></pre>
                </div>
                <!-- 带文件名却没进入审查列表的代码块：说明原因，不静默丢弃（生成过程中不下结论） -->
                <div v-if="seg.filename && !isGenerating(i)" class="ai-unwritten-note">
                  {{ unwrittenReason(m, seg) }}
                </div>
              </template>
            </template>
            <!-- 失败原因跟随消息展示（重新打开面板后仍可见） -->
            <div v-if="m.error" class="ai-panel-error">{{ m.error }}</div>
          </div>

          <!-- 变更审查：diff 视图 + 逐文件接受/拒绝 -->
          <div v-if="m.changes?.length" class="ai-diff-list">
            <div v-for="c in m.changes" :key="c.filename" class="ai-diff-card" :class="c.state">
              <div
                class="ai-diff-head"
                role="button"
                tabindex="0"
                :aria-expanded="c.expanded"
                title="展开 / 收起差异"
                @click="toggleExpand(c)"
                @keydown.enter.prevent="toggleExpand(c)"
                @keydown.space.prevent="toggleExpand(c)"
              >
                <span class="ai-diff-file">{{ c.filename }}</span>
                <span class="ai-diff-badge" :class="c.isNew ? 'new' : 'mod'">
                  {{ c.isNew ? '新增' : '修改' }}
                </span>
                <!-- 过期：目标文件在 AI 回答后被改动过，卡片上的 diff 已不代表真实差异 -->
                <span
                  v-if="c.state === 'pending' && isStale(c)"
                  class="ai-diff-badge stale"
                  title="该文件在 AI 回答后被改动过，接受将覆盖当前内容"
                >
                  已过期
                </span>
                <span class="ai-diff-stats">
                  <span class="add">+{{ c.added }}</span>
                  <span class="del">−{{ c.removed }}</span>
                </span>
                <span class="ai-diff-space" />
                <template v-if="c.state === 'pending'">
                  <button class="ai-diff-btn accept" type="button" @click.stop="acceptOne(m, c)">
                    接受
                  </button>
                  <button class="ai-diff-btn reject" type="button" @click.stop="rejectOne(c)">
                    拒绝
                  </button>
                </template>
                <span v-else class="ai-diff-state" :class="c.state">
                  {{ c.state === 'accepted' ? '已接受' : '已拒绝' }}
                </span>
              </div>
              <div v-show="c.expanded" class="ai-diff-lines">
                <div v-for="(l, li) in c.lines" :key="li" class="ai-diff-line" :class="l.type">
                  <span class="ai-diff-sign">{{
                    l.type === 'add' ? '+' : l.type === 'del' ? '−' : ' '
                  }}</span>
                  <span class="ai-diff-text">{{ l.text || ' ' }}</span>
                </div>
              </div>
            </div>
            <div v-if="m.changes.some((c) => c.state === 'pending')" class="ai-diff-actions">
              <button class="ai-diff-all accept" type="button" @click="acceptAll(m)">
                全部接受
              </button>
              <button class="ai-diff-all reject" type="button" @click="rejectAll(m.changes)">
                全部拒绝
              </button>
            </div>
          </div>
        </div>
      </template>

      <div v-if="aiStore.streaming" class="ai-thinking">
        <span class="ai-thinking-dot" /><span class="ai-thinking-dot" /><span
          class="ai-thinking-dot"
        />
        <span class="ai-thinking-text">正在生成…</span>
      </div>
    </div>

    <div class="ai-panel-input">
      <!-- 选中代码上下文条 -->
      <div v-if="hasSelection" class="ai-context-bar">
        <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor">
          <path
            d="M8 3H6a3 3 0 0 0-3 3v2h2V6a1 1 0 0 1 1-1h2V3zm8 0h2a3 3 0 0 1 3 3v2h-2V6a1 1 0 0 0-1-1h-2V3zM5 16v2a1 1 0 0 0 1 1h2v2H6a3 3 0 0 1-3-3v-2h2zm14 2v-2h2v2a3 3 0 0 1-3 3h-2v-2h2a1 1 0 0 0 1-1z"
          />
        </svg>
        <span class="ai-context-text" :title="aiSelection.text">
          已选中 {{ aiSelection.file }}（{{ aiSelection.lines }} 行）
        </span>
        <span class="ai-context-actions">
          <button type="button" title="解释选中代码" @click="quickAction('逐行解释这段代码的作用')">
            解释
          </button>
          <button
            type="button"
            title="优化选中代码"
            @click="quickAction('优化这段代码的性能与可读性')"
          >
            优化
          </button>
          <button
            type="button"
            title="检查并修复选中代码"
            @click="quickAction('检查并修复这段代码中的问题')"
          >
            修复
          </button>
        </span>
        <button class="ai-context-close" type="button" title="清除选中" @click="clearSelection">
          ✕
        </button>
      </div>
      <!-- 对话历史存不进本地存储：明确告知，而不是静默停止保存 -->
      <div v-if="aiStore.persistFailed" class="ai-persist-warning">
        <template v-if="aiStore.persistBlocked">
          当前环境不允许使用本地存储（浏览器禁用了 Cookie，或页面被嵌在受限的 iframe
          里）：对话记录不会保存，刷新后需要重新配置模型与密钥
        </template>
        <template v-else>
          对话历史过大，已无法继续保存到本地（刷新页面后较早的记录会丢失），建议清空对话
        </template>
      </div>
      <div class="ai-input-box">
        <textarea
          ref="inputEl"
          v-model="input"
          rows="1"
          placeholder="描述你的需求，Enter 发送，Shift+Enter 换行"
          @keydown="onInputKeydown"
          @input="onTextareaInput"
        />
        <div class="ai-input-actions">
          <span
            class="ai-input-model"
            :title="`${active.preset.label} · ${active.model}\n${active.baseUrl}`"
            >{{ modelLabel }}</span
          >
          <button
            v-if="aiStore.streaming"
            class="ai-send-icon stop"
            type="button"
            title="停止生成"
            @click="stop"
          >
            <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor">
              <rect x="6" y="6" width="12" height="12" rx="2" />
            </svg>
          </button>
          <button
            v-else
            class="ai-send-icon"
            type="button"
            title="发送"
            :disabled="!canSend"
            @click="send"
          >
            <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
              <path d="M12 4l7 7-1.4 1.4L13 7.8V20h-2V7.8L6.4 12.4 5 11l7-7z" />
            </svg>
          </button>
        </div>
      </div>
      <div class="ai-panel-hint">
        发送内容（含代码）将传输至所选模型服务商 · 密钥与对话记录仅保存在本地浏览器
      </div>
    </div>

    <ConfigModal v-if="aiStore.configOpen" @close="closeConfig" />
  </aside>
</template>

<style lang="less">
.codeplayer-ai-panel {
  position: fixed;
  top: 40px;
  right: -420px;
  width: 400px;
  bottom: 0;
  z-index: 1500;
  display: flex;
  flex-direction: column;
  background: var(--codeplayer-float-bgc, #fff);
  color: var(--codeplayer-main-color, #333);
  border-left: 1px solid var(--codeplayer-border-color, #ddd);
  box-shadow: -12px 0 32px rgba(0, 0, 0, 0.18);
  transition: right 0.28s cubic-bezier(0.2, 0.8, 0.3, 1);
  &.open {
    right: 0;
  }

  // 移动端：全宽抽屉，顶部避让工具栏(36px)与移动端 tabs(40px)，底部避让主页指示条
  @media (max-width: @breakpoint-mobile) {
    width: 100vw;
    right: -100vw;
    top: 80px;
    z-index: 1600; // 高于移动端文件抽屉(1000)
    &.open {
      right: 0;
    }
    .ai-panel-head {
      padding: 10px 12px calc(10px + env(safe-area-inset-top, 0px));
    }
    .ai-panel-input {
      padding-bottom: calc(10px + env(safe-area-inset-bottom, 0px));
    }
    // 触屏目标 ≥44px
    .ai-head-btn {
      width: 34px;
      height: 34px;
    }
    .ai-model-pill {
      max-width: 170px;
    }
    .ai-send-icon {
      width: 34px;
      height: 34px;
    }
    .ai-panel-hint {
      display: none; // 小屏隐藏提示节省空间
    }
    // diff 行小屏水平滚动
    .ai-diff-lines {
      overflow-x: auto;
    }
    .ai-diff-line {
      white-space: pre;
    }
    // 建议 chips 触屏目标增大
    .ai-suggest-chip {
      padding: 11px 12px;
    }
    // 对话气泡最大宽度限制
    .ai-turn-user .ai-user-bubble {
      max-width: 92%;
    }
  }

  .ai-panel-head {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 10px 12px;
    border-bottom: 1px solid var(--codeplayer-border-color, #ddd);
    .ai-panel-brand {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-weight: 600;
      font-size: 13px;
      // 顶栏放不下时省略的是服务商胶囊，标题不换行、不收缩
      flex: none;
      white-space: nowrap;
      svg {
        color: var(--codeplayer-brand, #1668dc);
      }
    }
    .ai-model-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      border: none;
      border-radius: 999px;
      background: var(--codeplayer-hover-bgc);
      color: var(--codeplayer-text-secondary, #999);
      font-size: 11px;
      height: 20px;
      padding: 0 10px;
      cursor: pointer;
      // 「服务商 · 模型」放不下时省略，完整内容在 title 里；窄屏时允许收缩，不把顶栏撑出屏幕
      max-width: 200px;
      min-width: 0;
      white-space: nowrap;
      .ai-model-pill-text {
        overflow: hidden;
        text-overflow: ellipsis;
      }
      transition:
        color var(--codeplayer-transition),
        background-color var(--codeplayer-transition);
      &:hover {
        color: var(--codeplayer-brand, #1668dc);
      }
      .ai-usage-badge {
        flex: none;
        font-size: 10px;
        opacity: 0.85;
      }
    }
    .ai-head-space {
      flex: 1;
    }
    .ai-head-btn {
      flex: none;
      border: none;
      background: transparent;
      color: var(--codeplayer-text-secondary, #999);
      width: 24px;
      height: 24px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border-radius: var(--codeplayer-radius-sm);
      cursor: pointer;
      transition:
        background-color var(--codeplayer-transition),
        color var(--codeplayer-transition);
      &:hover {
        background-color: var(--codeplayer-hover-bgc);
        color: var(--codeplayer-main-color, #333);
      }
    }
  }

  .ai-panel-messages {
    flex: 1;
    overflow: auto;
    padding: 14px 12px;
    display: flex;
    flex-direction: column;
    gap: 16px;
    scrollbar-width: thin;
    &::-webkit-scrollbar {
      width: 6px;
    }
    &::-webkit-scrollbar-thumb {
      border-radius: 999px;
      background: var(--codeplayer-border-color, #ccc);
    }

    .ai-empty {
      padding: 22px 10px;
      text-align: center;
      .ai-empty-icon {
        width: 44px;
        height: 44px;
        margin: 0 auto 10px;
        border-radius: 12px;
        display: flex;
        align-items: center;
        justify-content: center;
        color: var(--codeplayer-brand, #1668dc);
        background: var(--codeplayer-hover-bgc, rgba(127, 127, 127, 0.1));
      }
      .ai-empty-title {
        font-size: 14px;
        font-weight: 600;
        margin-bottom: 5px;
      }
      .ai-empty-desc {
        font-size: 12px;
        line-height: 18px;
        color: var(--codeplayer-text-secondary, #999);
        margin-bottom: 16px;
      }
      .ai-suggest-list {
        display: flex;
        flex-direction: column;
        gap: 8px;
        .ai-suggest-chip {
          display: flex;
          align-items: center;
          gap: 7px;
          text-align: left;
          padding: 9px 11px;
          font-size: 12px;
          line-height: 16px;
          border: 1px solid var(--codeplayer-border-color, #ddd);
          border-radius: var(--codeplayer-radius-md);
          background: transparent;
          color: inherit;
          cursor: pointer;
          svg {
            color: var(--codeplayer-brand, #1668dc);
            flex: none;
          }
          transition:
            border-color var(--codeplayer-transition),
            background-color var(--codeplayer-transition);
          &:hover {
            border-color: var(--codeplayer-brand, #1668dc);
            background-color: var(--codeplayer-hover-bgc, rgba(127, 127, 127, 0.08));
          }
        }
      }
    }

    .ai-turn-user {
      display: flex;
      justify-content: flex-end;
      .ai-user-bubble {
        max-width: 88%;
        padding: 8px 12px;
        font-size: 12.5px;
        line-height: 18px;
        border-radius: 12px 12px 3px 12px;
        background: var(--codeplayer-active-bgc, rgba(127, 127, 127, 0.15));
        white-space: pre-wrap;
        word-break: break-word;
      }
    }

    .ai-turn-assistant {
      .ai-assistant-label {
        display: flex;
        align-items: center;
        gap: 6px;
        margin-bottom: 6px;
        font-size: 11px;
        color: var(--codeplayer-text-secondary, #999);
        .ai-avatar {
          width: 18px;
          height: 18px;
          border-radius: 6px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          color: #fff;
          background: linear-gradient(135deg, var(--codeplayer-brand, #1668dc), #7c3aed);
        }
        // 消息状态标记：请求失败 / 已中止
        .ai-state-tag {
          padding: 1px 6px;
          border-radius: 999px;
          font-size: 10px;
          line-height: 14px;
          color: var(--codeplayer-text-secondary, #999);
          background: var(--codeplayer-hover-bgc, rgba(127, 127, 127, 0.12));
          &.failed {
            color: var(--codeplayer-error-text, #cf1322);
            background: var(--codeplayer-error-bgc, #fff1f0);
          }
        }
        .ai-undo-btn {
          margin-left: auto;
          border: 1px solid var(--codeplayer-border-color, #ddd);
          border-radius: var(--codeplayer-radius-sm);
          background: transparent;
          color: var(--codeplayer-text-secondary, #999);
          font-size: 11px;
          height: 20px;
          padding: 0 8px;
          cursor: pointer;
          transition:
            color var(--codeplayer-transition),
            border-color var(--codeplayer-transition);
          &:hover {
            color: var(--codeplayer-error-border, #f53f3f);
            border-color: var(--codeplayer-error-border, #f53f3f);
          }
        }
        .ai-reverted-tag {
          margin-left: auto;
          font-size: 11px;
          color: var(--codeplayer-text-secondary, #999);
        }
      }
      .ai-assistant-body {
        display: flex;
        flex-direction: column;
        gap: 8px;
        .ai-seg-text {
          font-size: 12.5px;
          line-height: 19px;
          white-space: pre-wrap;
          word-break: break-word;
        }
        // 带文件名但未进入审查的代码块下方的原因说明
        .ai-unwritten-note {
          font-size: 11px;
          line-height: 16px;
          color: var(--codeplayer-text-secondary, #999);
        }
      }
    }

    .ai-code-block {
      border: 1px solid var(--codeplayer-border-color, #ddd);
      border-radius: var(--codeplayer-radius-md);
      overflow: hidden;
      &.streaming {
        border-style: dashed;
      }
      .ai-code-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 5px 10px;
        background: var(--codeplayer-hover-bgc, rgba(127, 127, 127, 0.08));
        font-size: 11px;
        color: var(--codeplayer-text-secondary, #999);
        .ai-code-file {
          font-family: Consolas, Monaco, 'Courier New', monospace;
        }
        .ai-code-copy {
          border: none;
          background: transparent;
          color: var(--codeplayer-text-secondary, #999);
          cursor: pointer;
          font-size: 11px;
          padding: 1px 4px;
          border-radius: 3px;
          transition: color var(--codeplayer-transition);
          &:hover {
            color: var(--codeplayer-brand, #1668dc);
          }
        }
      }
      .ai-code-pre {
        margin: 0;
        padding: 9px 11px;
        overflow: auto;
        max-height: 240px;
        background: var(--codeplayer-hover-bgc, rgba(127, 127, 127, 0.06));
        font-family: Consolas, Monaco, 'Courier New', monospace;
        font-size: 11.5px;
        line-height: 17px;
        white-space: pre;
        code {
          font-family: inherit;
        }
      }
    }

    // ---------- 变更审查 diff ----------
    .ai-diff-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
      .ai-diff-card {
        border: 1px solid var(--codeplayer-border-color, #ddd);
        border-radius: var(--codeplayer-radius-md);
        overflow: hidden;
        &.accepted {
          border-color: var(--codeplayer-success, #52c41a);
        }
        &.rejected {
          opacity: 0.55;
        }
        .ai-diff-head {
          display: flex;
          align-items: center;
          gap: 6px;
          padding: 6px 9px;
          background: var(--codeplayer-hover-bgc, rgba(127, 127, 127, 0.08));
          cursor: pointer;
          user-select: none;
          // 键盘也能展开 / 收起（回车、空格）
          &:focus-visible {
            outline: 2px solid var(--codeplayer-brand, #1668dc);
            outline-offset: -2px;
          }
          .ai-diff-file {
            font-size: 11.5px;
            font-family: Consolas, Monaco, 'Courier New', monospace;
          }
          .ai-diff-badge {
            font-size: 10px;
            padding: 0 6px;
            height: 16px;
            line-height: 16px;
            border-radius: 999px;
            &.new {
              color: var(--codeplayer-success, #52c41a);
              background: var(--codeplayer-hover-bgc);
            }
            &.mod {
              color: var(--codeplayer-brand, #1668dc);
              background: var(--codeplayer-hover-bgc);
            }
            // 过期：目标文件在 AI 回答后被改动过
            &.stale {
              color: var(--codeplayer-error-text, #cf1322);
              background: var(--codeplayer-error-bgc, #fff1f0);
              border: 1px solid var(--codeplayer-error-border, #ffa39e);
            }
          }
          .ai-diff-stats {
            font-size: 11px;
            font-family: Consolas, Monaco, monospace;
            .add {
              color: var(--codeplayer-success, #52c41a);
            }
            .del {
              color: var(--codeplayer-error-border, #f53f3f);
            }
          }
          .ai-diff-space {
            flex: 1;
          }
          .ai-diff-btn {
            border: 1px solid var(--codeplayer-border-color, #ccc);
            border-radius: var(--codeplayer-radius-sm);
            background: transparent;
            color: inherit;
            font-size: 11px;
            height: 20px;
            padding: 0 8px;
            cursor: pointer;
            transition:
              background-color var(--codeplayer-transition),
              color var(--codeplayer-transition),
              border-color var(--codeplayer-transition);
          }
          .ai-diff-btn.accept,
          .ai-diff-all.accept {
            &:hover {
              background: var(--codeplayer-success, #52c41a);
              border-color: var(--codeplayer-success, #52c41a);
              color: #fff;
            }
          }
          .ai-diff-btn.reject,
          .ai-diff-all.reject {
            &:hover {
              background: var(--codeplayer-error-border, #f53f3f);
              border-color: var(--codeplayer-error-border, #f53f3f);
              color: #fff;
            }
          }
          .ai-diff-state {
            font-size: 11px;
            &.accepted {
              color: var(--codeplayer-success, #52c41a);
            }
          }
        }
        .ai-diff-lines {
          max-height: 220px;
          overflow: auto;
          background: var(--codeplayer-hover-bgc, rgba(127, 127, 127, 0.05));
          font-family: Consolas, Monaco, 'Courier New', monospace;
          font-size: 11px;
          line-height: 16px;
          .ai-diff-line {
            display: flex;
            padding: 0 8px;
            white-space: pre;
            .ai-diff-sign {
              width: 12px;
              flex: none;
              user-select: none;
            }
            .ai-diff-text {
              overflow: hidden;
              text-overflow: ellipsis;
            }
            &.add {
              background: rgba(82, 196, 26, 0.12);
              .ai-diff-sign {
                color: var(--codeplayer-success, #52c41a);
              }
            }
            &.del {
              background: rgba(245, 63, 63, 0.12);
              .ai-diff-sign {
                color: var(--codeplayer-error-border, #f53f3f);
              }
            }
          }
        }
      }
      .ai-diff-actions {
        display: flex;
        gap: 8px;
        justify-content: flex-end;
        .ai-diff-all {
          border: 1px solid var(--codeplayer-border-color, #ccc);
          border-radius: var(--codeplayer-radius-sm);
          background: transparent;
          color: inherit;
          font-size: 11px;
          height: 22px;
          padding: 0 10px;
          cursor: pointer;
        }
      }
    }

    .ai-thinking {
      display: flex;
      align-items: center;
      gap: 5px;
      font-size: 12px;
      color: var(--codeplayer-text-secondary, #999);
      .ai-thinking-dot {
        width: 5px;
        height: 5px;
        border-radius: 50%;
        background: var(--codeplayer-text-secondary, #999);
        animation: cp-think 1.1s infinite ease-in-out;
        &:nth-child(2) {
          animation-delay: 0.15s;
        }
        &:nth-child(3) {
          animation-delay: 0.3s;
        }
      }
    }
    @keyframes cp-think {
      0%,
      80%,
      100% {
        opacity: 0.25;
        transform: translateY(0);
      }
      40% {
        opacity: 1;
        transform: translateY(-2px);
      }
    }

    .ai-panel-error {
      font-size: 12px;
      color: var(--codeplayer-error-text, #cf1322);
      background: var(--codeplayer-error-bgc, #fff1f0);
      border: 1px solid var(--codeplayer-error-border, #ffa39e);
      border-radius: var(--codeplayer-radius-md);
      padding: 7px 9px;
      white-space: pre-wrap;
      word-break: break-all;
    }
  }

  // ---------- 选中代码上下文条 ----------
  .ai-context-bar {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-bottom: 8px;
    padding: 5px 8px;
    border: 1px dashed var(--codeplayer-brand, #1668dc);
    border-radius: var(--codeplayer-radius-md);
    background: var(--codeplayer-hover-bgc, rgba(22, 104, 220, 0.06));
    font-size: 11px;
    svg {
      color: var(--codeplayer-brand, #1668dc);
      flex: none;
    }
    .ai-context-text {
      flex: 1;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--codeplayer-main-color, #333);
    }
    .ai-context-actions {
      display: flex;
      gap: 4px;
      button {
        border: 1px solid var(--codeplayer-border-color, #ccc);
        border-radius: var(--codeplayer-radius-sm);
        background: transparent;
        color: var(--codeplayer-text-secondary, #888);
        font-size: 11px;
        height: 20px;
        padding: 0 7px;
        cursor: pointer;
        transition:
          background-color var(--codeplayer-transition),
          color var(--codeplayer-transition),
          border-color var(--codeplayer-transition);
        &:hover {
          color: var(--codeplayer-brand, #1668dc);
          border-color: var(--codeplayer-brand, #1668dc);
        }
      }
    }
    .ai-context-close {
      border: none;
      background: transparent;
      color: var(--codeplayer-text-secondary, #999);
      cursor: pointer;
      font-size: 11px;
      padding: 2px;
    }
  }

  // ---------- 输入区 ----------
  .ai-panel-input {
    border-top: 1px solid var(--codeplayer-border-color, #ddd);
    padding: 10px;
    .ai-persist-warning {
      margin-bottom: 8px;
      font-size: 11px;
      line-height: 16px;
      padding: 6px 8px;
      border-radius: var(--codeplayer-radius-md);
      color: var(--codeplayer-error-text, #cf1322);
      background: var(--codeplayer-error-bgc, #fff1f0);
      border: 1px solid var(--codeplayer-error-border, #ffa39e);
    }
    .ai-input-box {
      border: 1px solid var(--codeplayer-border-color, #ccc);
      border-radius: var(--codeplayer-radius-lg);
      transition:
        border-color var(--codeplayer-transition),
        box-shadow var(--codeplayer-transition);
      &:focus-within {
        border-color: var(--codeplayer-brand, #1668dc);
        box-shadow: 0 0 0 3px var(--codeplayer-hover-bgc, rgba(22, 104, 220, 0.1));
      }
      textarea {
        display: block;
        width: 100%;
        box-sizing: border-box;
        resize: none;
        border: none;
        outline: none;
        background: transparent;
        color: inherit;
        font-size: 12.5px;
        line-height: 18px;
        padding: 10px 12px 4px;
        min-height: 38px;
        &::placeholder {
          color: var(--codeplayer-text-secondary, #999);
        }
      }
      .ai-input-actions {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 8px;
        padding: 4px 8px 6px;
        .ai-input-model {
          font-size: 10.5px;
          color: var(--codeplayer-text-secondary, #999);
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          max-width: 220px;
        }
        .ai-send-icon {
          width: 28px;
          height: 28px;
          border: none;
          border-radius: 8px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          background: var(--codeplayer-brand, #1668dc);
          color: #fff;
          cursor: pointer;
          transition:
            background-color var(--codeplayer-transition),
            opacity var(--codeplayer-transition);
          &:hover:not(:disabled) {
            background: var(--codeplayer-brand-hover, #1668dc);
          }
          &:disabled {
            opacity: 0.35;
            cursor: not-allowed;
          }
          &.stop {
            background: var(--codeplayer-error-border, #f53f3f);
          }
        }
      }
    }
    .ai-panel-hint {
      margin-top: 6px;
      font-size: 10.5px;
      color: var(--codeplayer-text-secondary, #999);
      text-align: center;
    }
  }
}
</style>
