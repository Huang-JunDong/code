import { onBeforeUnmount, watch, type Ref } from 'vue';
import tippy from 'tippy.js';
import type { Instance, Props } from 'tippy.js';
import { store } from '@/store';

/** 组件自己的 tooltip 主题名（样式见 style/variable.less） */
export const tooltipTheme = () => `codeplayer-${store.theme}`;

/**
 * 给模板 ref 指向的元素挂 tooltip。
 * - 文案取自 getContent()；文案或主题变了就更新现有实例（不销毁重建，悬停中的气泡不会闪掉）
 * - 元素随 v-if 出现 / 消失时跟着创建 / 销毁，组件卸载时销毁。
 *   此前多数调用处卸载时不销毁实例：鼠标正悬停在按钮上时按钮被移除
 *   （如点"重命名"后该行切换成输入框），气泡不会收到 mouseleave，会一直停在页面上。
 */
export function useTooltip(reference: Ref<HTMLElement | undefined>, getContent: () => string) {
  let instance: Instance<Props> | undefined;

  const destroy = () => {
    instance?.destroy();
    instance = undefined;
  };

  watch(
    () => reference.value,
    (el) => {
      // 等 DOM 更新完再建：模板 ref 在渲染过程中被赋值
      if (!el) return destroy();
      destroy();
      instance = tippy(el, {
        content: getContent(),
        placement: 'bottom',
        arrow: false,
        theme: tooltipTheme(),
      }) as unknown as Instance<Props>;
    },
    { immediate: true, flush: 'post' }
  );

  watch([() => store.theme, getContent], ([, content]) => {
    instance?.setProps({ theme: tooltipTheme(), content });
  });

  onBeforeUnmount(destroy);
}
