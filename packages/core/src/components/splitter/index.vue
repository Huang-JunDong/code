<script setup lang="ts">
import { ref, watch, onMounted, onBeforeUnmount, nextTick, toRaw } from 'vue';
import { convertToNumber } from '@/utils';
import { store } from '@/store';

const props = withDefaults(
  defineProps<{
    min?: string;
    max?: string;
    initSplit?: string;
    showLeft?: boolean;
    showRight?: boolean;
    /** 视觉上把两个插槽左右（上下）对调。只调显示顺序，插槽里的组件不会被销毁重建 */
    reverse?: boolean;
    vertical?: boolean;
  }>(),
  {
    min: '0%',
    max: '100%',
    initSplit: '50%',
    showLeft: true,
    showRight: true,
    reverse: false,
    vertical: false,
  }
);

/**
 * 第一个插槽（left）占的宽度。
 * 写成百分比时随容器缩放；拖拽后变成像素值，不再随容器缩放（与常见分栏一致：用户拖过的大小保持不变）。
 */
const split = ref(props.initSplit);
const isDrag = ref(false);
const startPosition = ref(0);
const startSplit = ref(0);
const showMask = ref(false);
const leftDOM = ref<HTMLDivElement>();
const rightDOM = ref<HTMLDivElement>();
const splitterDOM = ref<HTMLDivElement>();
const draggerDOM = ref<HTMLDivElement>();
let observer: ResizeObserver | undefined;

// 获取 container 总宽(高)度
const getContainerLength = () => {
  const el = splitterDOM.value;
  if (!el) return 0;
  return props.vertical ? el.offsetHeight : el.offsetWidth;
};

// 计算 left 的宽(高)度（像素）
const computedSplitBound = () => {
  const total = getContainerLength();
  let min = convertToNumber(props.min, total);
  let max = convertToNumber(props.max, total);
  // 边界校验：确保 min <= max
  if (min > max) {
    [min, max] = [max, min];
  }
  const value = convertToNumber(split.value, total);
  // 右侧隐藏时左侧占满
  if (!props.showRight) return total;
  return Math.max(min, Math.min(value, max));
};

const changeStyle = () => {
  const left = leftDOM.value;
  const right = rightDOM.value;
  if (!left || !right) return;
  const bound = computedSplitBound();
  // 分隔线画在 left 面板朝着另一个面板的那条边上；两侧不同时显示时不需要
  const border =
    bound > 0 && props.showLeft && props.showRight
      ? '1px solid var(--codeplayer-border-color)'
      : 'none';
  if (props.vertical) {
    left.style.height = bound + 'px';
    left.style.width = '100%';
    left.style.borderBottom = props.reverse ? 'none' : border;
    left.style.borderTop = props.reverse ? border : 'none';
  } else {
    left.style.width = bound + 'px';
    left.style.height = '';
    left.style.borderRight = props.reverse ? 'none' : border;
    left.style.borderLeft = props.reverse ? border : 'none';
  }
  left.style.display = props.showLeft ? 'block' : 'none';
  right.style.display = props.showRight ? 'block' : 'none';
};

// 指针在分隔方向上的位置
const axisOf = (e: PointerEvent) => (props.vertical ? e.clientY : e.clientX);

const dragStart = (e: PointerEvent) => {
  const dragger = draggerDOM.value;
  if (!dragger) return;
  isDrag.value = true;
  startPosition.value = axisOf(e);
  startSplit.value = computedSplitBound();
  if (splitterDOM.value)
    splitterDOM.value.style.cursor = props.vertical ? 'row-resize' : 'col-resize';
  dragger.style.backgroundColor = 'var(--codeplayer-border-brand)';
  showMask.value = true;
  // 指针捕获：拖出分隔条、甚至拖到页面外，move / up 事件仍然送到分隔条上（预览 iframe 也抢不走鼠标）。
  // 此前是在外层监听 mousemove / mouseleave，鼠标一快、离开分栏区域拖拽就中断
  try {
    dragger.setPointerCapture(e.pointerId);
  } catch {
    /* 指针已失效等情况：退回到普通事件，不影响本次拖拽的其余逻辑 */
  }
};

const dragMove = (e: PointerEvent) => {
  if (!isDrag.value) return;
  const delta = axisOf(e) - startPosition.value;
  // 翻转时分隔条在 left 面板的另一侧：指针往那个方向走，面板变窄
  split.value = String(startSplit.value + (props.reverse ? -delta : delta));
};

const dragEnd = () => {
  if (!isDrag.value) return;
  isDrag.value = false;
  if (splitterDOM.value) splitterDOM.value.style.cursor = 'initial';
  if (draggerDOM.value) draggerDOM.value.style.backgroundColor = 'transparent';
  showMask.value = false;
  nextTick(() => {
    if (store.editor) {
      toRaw(store.editor).layout?.();
    }
  });
};

watch(
  () => [split.value, props.showRight, props.showLeft, props.reverse, props.vertical],
  () => {
    if (!leftDOM.value) {
      // 还没 mount
      return;
    }
    changeStyle();
  },
  { immediate: true, deep: true }
);

watch(
  () => props.initSplit,
  (val) => {
    split.value = val;
  },
  { immediate: true }
);

onMounted(() => {
  changeStyle();
  // 容器变大变小（窗口缩放、宿主布局变化、面板显隐）时重新应用。
  // 此前只在挂载和拖拽时计算一次：窗口从 1440 缩到 900，代码区仍是 637px，预览被挤到只剩 102px
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(() => changeStyle());
    observer.observe(splitterDOM.value as HTMLElement);
  }
});

onBeforeUnmount(() => {
  observer?.disconnect();
  observer = undefined;
});
</script>

<template>
  <div
    ref="splitterDOM"
    class="codeplayer-splitter"
    :class="{
      'code-player-splitter-vertical': props.vertical,
      'is-reversed': props.reverse,
    }"
  >
    <div ref="leftDOM" class="splitter-left">
      <slot name="left" />
      <div
        ref="draggerDOM"
        :class="`${props.vertical ? 'vertical-dragger' : 'dragger'}`"
        @pointerdown="dragStart"
        @pointermove="dragMove"
        @pointerup="dragEnd"
        @pointercancel="dragEnd"
        @lostpointercapture="dragEnd"
      />
      <div class="splitter-mask" :class="{ 'splitter-mask-hidden': !showMask }" />
    </div>
    <div ref="rightDOM" class="splitter-right">
      <slot name="right" />
      <div class="splitter-mask" :class="{ 'splitter-mask-hidden': !showMask }" />
    </div>
  </div>
</template>
