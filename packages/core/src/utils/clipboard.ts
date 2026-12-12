/**
 * 写剪贴板：优先用异步剪贴板 API；不可用时（非安全上下文 http、权限被拒、旧浏览器）
 * 降级为 execCommand。两种方式都失败才抛错，由调用方提示。
 */
export async function copyText(text: string): Promise<void> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return;
    }
  } catch {
    /* 落到下面的降级方案 */
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '0';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  // 降级方案靠选中文本框再执行复制，会把焦点抢走；结束后还回去（否则编辑器失焦、手机键盘收起）
  const active = document.activeElement as HTMLElement | null;
  const ok = (() => {
    try {
      textarea.select();
      return document.execCommand('copy');
    } finally {
      textarea.remove();
      if (active && typeof active.focus === 'function' && active !== document.body) active.focus();
    }
  })();
  if (!ok) throw new Error('clipboard is not available');
}
