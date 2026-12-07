<script lang="ts" setup>
import { onMounted, ref, watch } from 'vue';
import tippy from 'tippy.js';
import type { Instance, Props } from 'tippy.js';
import { store, Theme } from '@/store';
import { TooltipText, CodeSizes, LocalThemeKey } from '@/constant';
import RightMenu, { activeClass } from '@/components/menus';

const settingDOM = ref();
let tippyDOM: Instance<Props> | undefined;

onMounted(() => {
  initSettingMenu();
  watch(
    () => store.theme,
    () => {
      if (tippyDOM) {
        tippyDOM.destroy();
      }
      tippyDOM = tippy(settingDOM.value, {
        content: TooltipText.Settings,
        placement: 'bottom',
        arrow: false,
        theme: store.theme === 'dark' ? '' : 'light',
      }) as unknown as Instance<Props>;
    },
    { immediate: true }
  );
});

const initSettingMenu = () => {
  new RightMenu(
    {
      el: settingDOM.value as HTMLElement,
      mode: 'click',
      theme: 'mac',
      minWidth: '100px',
    },
    () => [
      {
        type: 'li',
        text: `文件栏`,
        class: store.showFileBar ? activeClass : '',
        callback: () => (store.showFileBar = !store.showFileBar),
        arrow: true,
      },
      {
        type: 'li',
        text: `代码编辑器`,
        class: store.showCode ? activeClass : '',
        callback: () => (store.showCode = !store.showCode),
        arrow: true,
      },
      {
        type: 'li',
        text: `预览区`,
        class: store.showPreview ? activeClass : '',
        callback: () => (store.showPreview = !store.showPreview),
        arrow: true,
      },
      {
        type: 'li',
        text: '翻转布局',
        class: !store.reverse ? '' : activeClass,
        callback: () => (store.reverse = !store.reverse),
        arrow: true,
      },
      { type: 'hr' },
      {
        type: 'ul',
        text: '编辑器字号',
        children: CodeSizes.map((size) => ({
          type: 'li',
          text: `${size} px`,
          class: store.codeSize === size ? activeClass : '',
          callback: () => (store.codeSize = size),
          uniqueActive: true,
        })),
      },
      {
        type: 'ul',
        text: '主题',
        children: [
          { value: 'light', label: '浅色' },
          { value: 'dark', label: '深色' },
        ].map((item) => ({
          type: 'li',
          text: item.label,
          class: store.theme === item.value ? activeClass : '',
          callback: () => {
            store.theme = item.value as Theme;
            localStorage.setItem(LocalThemeKey, item.value);
          },
          uniqueActive: true,
        })),
      },
    ]
  );
};
</script>

<template>
  <div
    ref="settingDOM"
    class="toolbar-icon"
    role="button"
    aria-label="设置"
    aria-haspopup="menu"
    tabindex="0"
  >
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      stroke-width="1.7"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <path
        d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.24a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.24a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.24a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.24a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"
      />
      <circle cx="12" cy="12" r="3" />
    </svg>
  </div>
</template>
<style scoped lang="less">
@import './icon.less';
</style>

<style lang="less">
@import '@/style/index.less';
/**
 * 基础样式
 */
.codeplayer-right-menu-list {
  width: auto;
  z-index: 9999;
  position: fixed;
  display: block;
  box-sizing: border-box;
  user-select: none;
  li {
    display: block;
    list-style: none;
    cursor: default;
    // 文本溢出隐藏
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    position: relative;
    &.skeleton {
      &::before {
        content: '.';
        display: inline-block;
        width: 100%;
        border-radius: 3px;
        background-size: 400% auto;
        background-repeat: no-repeat;
        position: relative;
        color: transparent;
        animation: skeleton-animation 2s ease infinite;
      }
      &:hover {
        color: transparent;
        background-color: transparent;
      }
    }
    &.menu-hr {
      height: 0;
      border-bottom: 1px solid var(--codeplayer-border-color);
      &:hover {
        background-color: transparent !important;
      }
    }
    // 二级菜单箭头 / 激活对勾用 CSS 图形绘制（见 mac 主题），不再使用文本字形
  }
}

@keyframes skeleton-animation {
  0% {
    background-position: 100% 50%;
  }
  100% {
    background-position: 0 50%;
  }
}

/**
 * mac 主题：柔和悬停态 + CSS 图形箭头/对勾
 */
.codeplayer-theme-mac {
  color: var(--codeplayer-menu-color);
  font-size: 13px;
  margin: 0;
  padding: 6px;
  min-width: 200px;
  border-radius: 10px;
  border: 1px solid var(--codeplayer-border-color);
  background-color: var(--codeplayer-float-bgc);
  box-shadow: var(--codeplayer-menu-shadow);
  animation: cp-menu-in 0.14s ease;

  li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    height: 28px;
    padding: 0 10px;
    width: auto;
    min-width: 190px;
    border-radius: 6px;
    cursor: pointer;
    transition:
      background-color 0.12s ease,
      color 0.12s ease;

    p {
      margin: 0;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    &:hover {
      color: var(--codeplayer-main-color);
      background-color: var(--codeplayer-hover-bgc);
    }
    &:active {
      background-color: var(--codeplayer-active-bgc);
    }

    &.skeleton {
      padding: 0 10px;
    }
    &.menu-hr {
      height: 0;
      border-bottom: none;
      border-top: 1px solid var(--codeplayer-border-color);
      padding: 0;
      width: auto;
      min-width: 0;
      margin: 6px 4px;
      cursor: default;
      &:hover {
        background-color: transparent !important;
      }
    }
    &.menu-disabled {
      color: var(--codeplayer-tertiary-color);
      cursor: not-allowed;
      &:hover {
        color: var(--codeplayer-tertiary-color);
        background-color: transparent;
      }
    }
    // 二级菜单箭头：CSS 画的小箭头（朝右）
    &.menu-ul::after {
      content: '';
      width: 6px;
      height: 6px;
      flex-shrink: 0;
      border-top: 1.5px solid currentColor;
      border-right: 1.5px solid currentColor;
      transform: rotate(45deg);
      margin-left: auto;
    }
    // 激活态对勾：CSS 画的对勾
    &.arrow-active-item::after {
      content: '';
      width: 9px;
      height: 5px;
      flex-shrink: 0;
      border-left: 1.5px solid var(--codeplayer-brand);
      border-bottom: 1.5px solid var(--codeplayer-brand);
      transform: rotate(-45deg);
      margin-left: auto;
    }
  }
  .codeplayer-active-menu-item {
    color: var(--codeplayer-brand);
    &:hover {
      color: var(--codeplayer-brand);
    }
    &:active {
      background-color: var(--codeplayer-active-bgc);
    }
  }
  .codeplayer-not-active-menu-item {
    color: var(--codeplayer-menu-color);
  }
}

@keyframes cp-menu-in {
  from {
    opacity: 0;
    transform: translateY(-4px) scale(0.98);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

// 移动端菜单样式适配
@media screen and (max-width: 768px) {
  .codeplayer-theme-mac {
    font-size: 13px;
    padding: 5px;
    max-width: calc(100vw - 16px);
    li {
      width: auto;
      min-width: 120px;
      max-width: calc(100vw - 24px);
      height: 32px;
    }
  }
  .codeplayer-right-menu-list {
    max-width: calc(100vw - 16px);
  }
}
</style>
