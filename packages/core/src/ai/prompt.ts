// 系统提示词构建（纯函数）：携带项目文件清单、import-map 与现有文件内容。
// 模型看不到现有代码就只能凭文件名猜着整份重写——"修改文件"会变成"替换文件"
export interface FileSource {
  [filename: string]: { code: string };
}

export interface PromptProject {
  files: FileSource;
  entry: string;
  activeFile: string;
}

/** 单个文件的注入上限与全部文件的总预算（字符）。超出部分省略并注明，避免大文件撑爆提示词 */
const MAX_FILE_CHARS = 6000;
const MAX_TOTAL_CHARS = 16000;
/** 剩余预算连文件开头这么多字符都放不下时整体省略，而不是塞一小段误导模型 */
const MIN_USEFUL_CHARS = 2000;
/** import-map.json 单独完整给出，不占文件内容预算 */
const IMPORT_MAP_FILE = 'import-map.json';

export function buildSystemPromptText(project: PromptProject): string {
  const names = Object.keys(project.files);
  // 顺序：当前打开的文件 → 入口 → 其余
  const priority = [project.activeFile, project.entry].filter(
    (name, index, list) => name && project.files[name] && list.indexOf(name) === index
  );
  const order = [...priority, ...names.filter((name) => !priority.includes(name))].filter(
    (name) => name !== IMPORT_MAP_FILE
  );

  const sections: string[] = [];
  let used = 0;
  let omitted = 0;
  for (const name of order) {
    const code = project.files[name].code;
    const remaining = MAX_TOTAL_CHARS - used;
    if (Math.min(code.length, MIN_USEFUL_CHARS) > remaining) {
      omitted++;
      continue;
    }
    const limit = Math.min(MAX_FILE_CHARS, remaining);
    const clipped = code.length > limit;
    const body = clipped ? code.slice(0, limit) : code;
    // 只看到文件的一部分时，模型若照常"输出完整文件"会把没看到的后半截丢掉。
    // 明确要求它对不完整文件只给修改片段，不带文件名 → 不进入"整体替换"的审查流程
    const note = clipped
      ? `（共 ${code.length} 字符，因过长仅提供前 ${body.length} 字符。你没有看到该文件的全部内容，不要输出它的完整内容，只给出需要修改的片段并说明位置）`
      : '';
    sections.push(`--- ${name}${note} ---\n${body}`);
    used += body.length;
  }

  const fileList = names
    .map((name) => {
      const marks = [
        name === project.entry ? '（入口）' : '',
        name === project.activeFile ? '（当前打开）' : '',
      ];
      return `- ${name}${marks.filter(Boolean).join('')}`;
    })
    .join('\n');
  const importMap = project.files[IMPORT_MAP_FILE]?.code ?? '';

  return [
    '你是一个运行在浏览器在线代码编辑器中的网页代码生成助手。当前项目文件：',
    fileList || '（空项目）',
    importMap ? `\n当前 import-map.json（依赖从 esm.sh CDN 加载）：\n${importMap}` : '',
    sections.length
      ? `\n现有文件的内容如下。修改已有文件时必须以这里的现有内容为基础，只做需求要求的改动，其余部分原样保留：\n\n${sections.join('\n\n')}`
      : '',
    omitted
      ? `\n（另有 ${omitted} 个文件因篇幅未列出。需要修改它们时，先请用户确认文件内容，不要凭空重写）`
      : '',
    '\n规则：',
    `1. 页面入口为 ${project.entry || names[0] || 'index.html'}，其中以 <script type="module"> 引入主脚本`,
    '2. 第三方依赖通过 import-map 映射（esm.sh），不得假设 npm 安装可用',
    '3. 需要修改或新增文件时，输出该文件的【完整内容】，并用带文件名的代码块标注，格式：```语言:文件名',
    '4. 只输出需要修改或新增的文件，不要输出未变更的文件',
    '5. 每个代码块前用一句话说明改动',
    '6. 代码内容本身含有三反引号（如模板字符串里写 Markdown）时，外层围栏用更长的反引号（如四个），避免代码块被提前截断',
    '7. 回答使用中文',
  ]
    .filter(Boolean)
    .join('\n');
}
