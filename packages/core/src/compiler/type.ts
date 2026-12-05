import { Hookable } from 'hookable';
import * as monaco from 'monaco-editor';

export type Hooks = Hookable<Record<string, any>, string>;

export type Plugin = (hooks: Hooks) => void;

export interface CompilerPluginParams {
  fileMap: Record<string, File>;
  result: { errors: Error[] };
  entry: string;
  /** 预览 iframe：文档以 srcdoc 形式写入（配合 sandbox 隔离） */
  iframe: HTMLIFrameElement;
}

export interface CompilerPluginResult {
  modules: Array<string>;
  styles: Array<string>;
  links: Array<string>;
  html: Array<string>;
  /** 额外注入预览文档 </head> 前的脚本内容（如 eruda 调试工具） */
  headScripts?: Array<string>;
}

export class File {
  filename: string;
  code: string;
  compiled = {
    js: '',
    css: '',
  };
  editorViewState: monaco.editor.ICodeEditorViewState | null;

  constructor(filename: string, code = '') {
    this.filename = filename;
    this.code = code;
    this.editorViewState = null;
  }
}
