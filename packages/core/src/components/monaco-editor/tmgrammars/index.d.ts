declare module '*.tmLanguage.js' {
  // tmLanguage 数据模块（本地化的 TextMate 语法 JSON，含 scopeName/patterns/repository）
  const grammar: Record<string, any>;
  export default grammar;
}
