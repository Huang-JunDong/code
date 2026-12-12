let messageRef: HTMLDivElement | null = null;
let messageTimer: ReturnType<typeof setTimeout> | undefined;

export const message = (
  text: string,
  options?: { duration?: number; type?: 'info' | 'success' | 'danger' }
) => {
  removeMessage();
  const el = document.createElement('div');
  el.innerText = text;
  el.classList.add('codeplayer-message');
  el.classList.add('codeplayer-message-' + (options?.type || 'info'));
  document.body.append(el);
  messageRef = el;
  // 定时器只管自己这一条提示。此前新提示会沿用旧提示的定时器：3 秒内连出两条时，
  // 后一条刚出现就被前一条的定时器收走，一闪而过
  messageTimer = setTimeout(removeMessage, options?.duration || 3000);
};

/** 移除当前提示条（组件卸载时调用，避免留在宿主页面上） */
export const removeMessage = () => {
  if (messageTimer !== undefined) {
    clearTimeout(messageTimer);
    messageTimer = undefined;
  }
  messageRef?.remove();
  messageRef = null;
};
