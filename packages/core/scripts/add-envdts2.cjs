// ts/javascript 模板补 env.d.ts（layui CSS 副作用导入声明）
const fs = require('fs');
const path = require('path');
const TPL = path.resolve(__dirname, '../src/templates');

for (const [f, name] of [
  ['typescript.ts', 'TsTemplate'],
  ['javascript.ts', 'JsTemplate'],
]) {
  const file = path.join(TPL, f);
  let s = fs.readFileSync(file, 'utf8');
  if (s.includes("'env.d.ts': envDts")) {
    console.log(f, '已有');
    continue;
  }
  const block = [
    'const envDts = `',
    "declare module '*.css'",
    '`.trim();',
    '',
  ].join('\n');
  s = s.replace(`export const ${name} = {`, block + `export const ${name} = {`);
  s = s.replace('  [MapFile]: importMap,', "  'env.d.ts': envDts,\n  [MapFile]: importMap,");
  fs.writeFileSync(file, s);
  console.log(f, '已添加');
}
