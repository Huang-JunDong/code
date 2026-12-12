import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import pluginVue from 'eslint-plugin-vue';
import prettierRecommended from 'eslint-plugin-prettier/recommended';

export default tseslint.config(
  {
    // tmgrammars 是第三方 TextMate 语法文件（原样引入，不做格式化与规则检查）；
    // 不过滤的话 lint 会被它们的既有写法卡住，--fix 还会把上万个文件行重排一遍
    ignores: [
      'dist/**',
      'types/**',
      'node_modules/**',
      'src/assets/**',
      'src/components/monaco-editor/tmgrammars/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...pluginVue.configs['flat/recommended'],
  {
    files: ['**/*.vue'],
    languageOptions: {
      parserOptions: {
        parser: tseslint.parser,
      },
    },
  },
  prettierRecommended,
  {
    rules: {
      'vue/multi-word-component-names': 'off',
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      'no-debugger': 'warn',
      // 允许使用 any
      '@typescript-eslint/no-explicit-any': 'off',
      // 允许使用 @ts-ignore
      '@typescript-eslint/ban-ts-comment': 'off',
      // 允许非空断言
      '@typescript-eslint/no-non-null-assertion': 'off',
      // 关闭未使用的变量检查（由 typescript 处理）
      '@typescript-eslint/no-unused-vars': 'off',
    },
  },
  {
    // TS/Vue 文件中未定义全局由 typescript 检查，关闭 no-undef 避免浏览器全局误报
    files: ['**/*.ts', '**/*.vue'],
    rules: {
      'no-undef': 'off',
    },
  }
);
