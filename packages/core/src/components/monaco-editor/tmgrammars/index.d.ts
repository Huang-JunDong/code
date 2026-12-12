declare module '*.tmLanguage.js' {
  // tmLanguage 数据模块（本地化的 TextMate 语法 JSON，含 scopeName/patterns/repository）
  const grammar: Record<string, any>;
  export default grammar;
}

declare module 'monaco-editor-textmate/dist/tm-to-monaco-token' {
  // 该包的入口只导出了 wireTmGrammars，scope → token 的映射函数只能按文件路径引用；
  // 类型与包内 dist/typings/tm-to-monaco-token.d.ts 一致
  export function TMToMonacoToken(editor: unknown, scopes: string[]): string;
}
