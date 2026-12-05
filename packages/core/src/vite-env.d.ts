/// <reference types="vite/client" />

declare module '*.vue' {
  import { defineComponent } from 'vue';
  const Component: ReturnType<typeof defineComponent>;
  export default Component;
}

declare interface Window {
  __eruda: any;
}

// Monaco 0.58+ 的 worker 启动入口（未随包发布类型声明）
declare module 'monaco-editor/editor/editor.worker.start.js' {
  export function start<TClient extends object>(
    createClient: (ctx: import('monaco-editor').worker.IWorkerContext<any>) => TClient
  ): TClient;
}

// babel-preset-solid 无类型声明（导出 Babel 插件配置对象）
declare module 'babel-preset-solid' {
  const preset: any;
  export default preset;
}

// babel-plugin-jsx-dom-expressions（Solid JSX 转换插件，无类型声明）
declare module 'babel-plugin-jsx-dom-expressions' {
  const plugin: any;
  export default plugin;
}

// Babel standalone 类型声明
declare module '@babel/standalone' {
  export function transform(
    code: string,
    options?: {
      filename?: string;
      presets?: Array<string | [string, Record<string, any>]>;
      plugins?: Array<string | [string, Record<string, any>]>;
      [key: string]: any;
    }
  ): { code: string | null; map?: any; ast?: any };

  export function registerPreset(name: string, preset: any): void;
  export function registerPlugin(name: string, plugin: any): void;

  export const availablePresets: Record<string, any>;
  export const availablePlugins: Record<string, any>;
}
