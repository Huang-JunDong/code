let dialogRef: HTMLDivElement | null = null;

const CLOSE_ICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M12 10.586l4.95-4.95 1.414 1.414-4.95 4.95 4.95 4.95-1.414 1.414-4.95-4.95-4.95 4.95-1.414-1.414 4.95-4.95-4.95-4.95L7.05 5.636z"/></svg>';

// 通过 DOM API 构建对话框（title / content 为用户可控文本，禁用 innerHTML 拼接以防 XSS）
export const dialog = (options: {
  title?: string;
  content?: string;
  confirmText?: string;
  cancelText?: string;
  cancel?: () => void;
  confirm?: () => void;
}) => {
  if (dialogRef) {
    dialogRef.remove();
    dialogRef = null;
  }
  dialogRef = document.createElement('div');
  dialogRef.className = 'codeplayer-dialog-mask';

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

  dialogRef.appendChild(dialogEl);
  document.body.append(dialogRef);

  const close = () => {
    dialogRef?.remove();
    dialogRef = null;
  };
  closeEl.onclick = () => {
    close();
    options.cancel?.();
  };
  cancelButton.onclick = () => {
    close();
    options.cancel?.();
  };
  confirmButton.onclick = () => {
    close();
    options.confirm?.();
  };
};
