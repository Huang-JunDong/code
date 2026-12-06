// 为 vue2/svelte/solid 模板追加 env.d.ts（TS 资产声明）
const fs = require('fs');
const path = require('path');

const TPL_DIR = path.resolve(__dirname, '../src/templates');

const envDtsSvelte = [
  'const envDts = `',
  "declare module '*.svelte'",
  "declare module '*.css'",
  '`.trim();',
  '',
].join('\n');

const envDtsSolid = [
  'const envDts = `',
  "declare module '*.css'",
  '`.trim();',
  '',
].join('\n');

const envDtsVue2 = [
  'const envDts = `',
  "declare module '*.vue'",
  "declare module '*.css'",
  '`.trim();',
  '',
].join('\n');

function addEnv(file, exportName, envBlock) {
  let s = fs.readFileSync(file, 'utf8');
  if (s.includes("'env.d.ts': envDts")) {
    console.log(file, '已有 env.d.ts，跳过');
    return;
  }
  s = s.replace(`export const ${exportName} = {`, envBlock + `export const ${exportName} = {`);
  s = s.replace('  [MapFile]: importMap,', "  'env.d.ts': envDts,\n  [MapFile]: importMap,");
  fs.writeFileSync(file, s);
  console.log(file, '已添加 env.d.ts');
}

addEnv(path.join(TPL_DIR, 'vue2.ts'), 'Vue2Template', envDtsVue2);
addEnv(path.join(TPL_DIR, 'svelte.ts'), 'SvelteTemplate', envDtsSvelte);
addEnv(path.join(TPL_DIR, 'solid.ts'), 'SolidTemplate', envDtsSolid);
