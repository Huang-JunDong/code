import { Uri, editor } from 'monaco-editor';

export function getOrCreateModel(uri: Uri, lang: string | undefined, value: string) {
  const model = editor.getModel(uri);
  if (model) {
    // 确保语言正确设置
    if (lang && model.getLanguageId() !== lang) {
      editor.setModelLanguage(model, lang);
    }
    if (model.getValue() !== value) {
      model.setValue(value);
    }
    return model;
  }
  const created = editor.createModel(value, lang, uri);
  // 空文件（以及没有换行的文件）：Monaco 按操作系统给模型定默认换行，Windows 上是 CRLF。
  // 于是同一个组件在 Windows 上敲出来的换行是 CRLF、其它平台是 LF，导出的代码因平台而异。
  // 统一成 LF；内容里已有换行的文件保持它自己的换行风格
  if (!/[\r\n]/.test(value)) created.setEOL(editor.EndOfLineSequence.LF);
  return created;
}
