let dialogRef: HTMLDivElement | null = null;
let dialogKeydown: ((e: KeyboardEvent) => void) | null = null;

const CLOSE_ICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M12 10.586l4.95-4.95 1.414 1.414-4.95 4.95 4.95 4.95-1.414 1.414-4.95-4.95-4.95 4.95-1.414-1.414 4.95-4.95-4.95-4.95L7.05 5.636z"/></svg>';

/**
 * 关闭当前打开的对话框（不触发任何回调）。
 * 对话框挂在 body 上，组件卸载时要调用，否则会留在宿主页面上。
 */
export const closeDialog = () => {
  const mask = dialogRef;
  if (!mask) return;
  dialogRef = null;
  mask.remove();
  if (dialogKeydown) {
    document.removeEventListener('keydown', dialogKeydown);
    dialogKeydown = null;
  }
};

// 通过 DOM API 构建对话框（title / content 为用户可控文本，禁用 innerHTML 拼接以防 XSS）
export const dialog = (options: {
  title?: string;
  content?: string;
  confirmText?: string;
  cancelText?: string;
  cancel?: () => void;
  confirm?: () => void;
}) => {
  closeDialog();
  // 关闭后把焦点还给它来时所在的元素
  const previouslyFocused = document.activeElement as HTMLElement | null;

  const mask = document.createElement('div');
  mask.className = 'codeplayer-dialog-mask';
  dialogRef = mask;

  const dialogEl = document.createElement('div');
  dialogEl.className = 'codeplayer-dialog';

  const titleEl = document.createElement('h4');
  titleEl.className = 'codeplayer-dialog-title';
  titleEl.textContent = options.title ?? '';
  dialogEl.appendChild(titleEl);

  const closeEl = document.createElement('div');
  closeEl.className = 'codeplayer-dialog-close';
  closeEl.innerHTML = CLOSE_ICON_SVG;
  dialogEl.appendChild(closeEl);

  const contentEl = document.createElement('p');
  contentEl.className = 'codeplayer-dialog-content';
  contentEl.textContent = options.content ?? '';
  dialogEl.appendChild(contentEl);

  const buttonsEl = document.createElement('div');
  buttonsEl.className = 'codeplayer-dialog-buttons';
  const cancelButton = document.createElement('button');
  cancelButton.className = 'codeplayer-dialog-button-cancel';
  cancelButton.textContent = options.cancelText || '取消';
  const confirmButton = document.createElement('button');
  confirmButton.className = 'codeplayer-dialog-button-confirm';
  confirmButton.textContent = options.confirmText || '确认';
  buttonsEl.appendChild(cancelButton);
  buttonsEl.appendChild(confirmButton);
  dialogEl.appendChild(buttonsEl);

  mask.appendChild(dialogEl);
  document.body.append(mask);

  const close = () => {
    // 已被更新的对话框替换、或已被组件卸载清掉
    if (dialogRef !== mask) return;
    closeDialog();
    if (previouslyFocused?.isConnected) previouslyFocused.focus();
  };
  const cancel = () => {
    close();
    options.cancel?.();
  };
  // Esc = 取消
  dialogKeydown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') cancel();
  };
  document.addEventListener('keydown', dialogKeydown);

  closeEl.onclick = cancel;
  cancelButton.onclick = cancel;
  confirmButton.onclick = () => {
    close();
    options.confirm?.();
  };
  // 焦点移进对话框：键盘用户可直接操作。删除类操作默认落在"取消"上，避免回车误确认
  cancelButton.focus();
};
