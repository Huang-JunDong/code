import { describe, it, expect } from 'vitest';
import { rewriteImportsOnRename } from './rename';
import { File } from './type';

const makeFiles = (codes: Record<string, string>): Record<string, File> =>
  Object.fromEntries(Object.entries(codes).map(([name, code]) => [name, new File(name, code)]));

describe('rewriteImportsOnRename 重命名文件时同步改引用', () => {
  it('各种引用写法都跟着改：静态 import、再导出、动态 import、入口 html 的 script src', () => {
    const files = makeFiles({
      'index.html': '<script type="module" src="/src/main.ts"></script>',
      'src/main.ts':
        "import App from './App.vue';\nexport { default as View } from './App.vue';\nconst lazy = () => import('./App.vue');",
      'src/App.vue': '<template><div/></template>',
      'src/Other.vue': '<script setup>\nimport Widget from "./App.vue";\n</script>',
      'src/unused.js': 'console.log("App.vue is mentioned here, not imported");',
    });
    const changed = rewriteImportsOnRename(files, 'src/App.vue', 'src/Home.vue');

    expect(changed.sort()).toEqual(['src/Other.vue', 'src/main.ts']);
    expect(files['src/main.ts'].code).toBe(
      "import App from './Home.vue';\nexport { default as View } from './Home.vue';\nconst lazy = () => import('./Home.vue');"
    );
    expect(files['src/Other.vue'].code).toContain('from "./Home.vue"');
    // 不含引用的文件原样不动（注释、字符串里的同名文本也不动）
    expect(files['src/unused.js'].code).toContain('App.vue');
    expect(files['index.html'].code).toContain('/src/main.ts');
  });

  it('入口 html 里指向被改名文件的引用也改', () => {
    const files = makeFiles({
      'index.html': '<script src="./main.js" type="module"></script>',
      'main.js': 'console.log(1);',
    });
    expect(rewriteImportsOnRename(files, 'main.js', 'app.js')).toEqual(['index.html']);
    expect(files['index.html'].code).toContain('<script src="./app.js" type="module"></script>');
  });

  it('省略扩展名的写法保持省略（扩展名变了也保持，只要仍能解析到同一个文件）', () => {
    const same = makeFiles({
      'main.ts': "import { helper } from './helper';",
      'helper.ts': 'export const helper = 1;',
    });
    rewriteImportsOnRename(same, 'helper.ts', 'util.ts');
    expect(same['main.ts'].code).toBe("import { helper } from './util';");

    const changed = makeFiles({
      'main.ts': "import { helper } from './helper';",
      'helper.js': 'export const helper = 1;',
    });
    rewriteImportsOnRename(changed, 'helper.js', 'util.ts');
    expect(changed['main.ts'].code).toBe("import { helper } from './util';");
  });

  it('省略扩展名会撞上另一个已存在的文件时，写全名消歧', () => {
    // 改成 util.ts 后，'./util' 会按扩展名顺序先解析到 util.js —— 必须写成 './util.ts'
    const files = makeFiles({
      'main.ts': "import { helper } from './helper';",
      'helper.js': 'export const helper = 1;',
      'util.js': 'export const other = 2;',
    });
    rewriteImportsOnRename(files, 'helper.js', 'util.ts');
    expect(files['main.ts'].code).toBe("import { helper } from './util.ts';");
  });

  it('npm 包名、远端地址、指向其它文件的引用一律不动', () => {
    const source = [
      "import { ref } from 'vue';",
      "import x from 'https://esm.sh/lodash@4';",
      "import a from './App2.vue';",
      "import App from './App.vue';",
    ].join('\n');
    const files = makeFiles({ 'main.ts': source, 'App.vue': '', 'App2.vue': '', 'App.ts': '' });
    rewriteImportsOnRename(files, 'App.vue', 'Home.vue');
    expect(files['main.ts'].code).toBe(
      [
        "import { ref } from 'vue';",
        "import x from 'https://esm.sh/lodash@4';",
        "import a from './App2.vue';",
        "import App from './Home.vue';",
      ].join('\n')
    );
  });

  it('样式与数据文件不处理；import-map.json 不处理', () => {
    const files = makeFiles({
      'a.css': '@import "./old.css";',
      'data.json': '{"file": "./old.json"}',
      'import-map.json': '{"imports": {"./old": "./old.js"}}',
      'old.css': '',
      'old.js': '',
    });
    expect(rewriteImportsOnRename(files, 'old.css', 'new.css')).toEqual([]);
    expect(rewriteImportsOnRename(files, 'old.js', 'new.js')).toEqual([]);
    expect(files['import-map.json'].code).toContain('./old.js');
  });
});
