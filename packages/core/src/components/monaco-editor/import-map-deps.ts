// import-map → npm 包版本提示映射（ATA 类型获取的版本来源）。
// 纯函数、无浏览器依赖，便于单元测试。
export function parseImportMapDependencies(mapCode: string | undefined): Record<string, string> {
  if (!mapCode) return {};

  try {
    const parsed = JSON.parse(mapCode) as { imports?: Record<string, unknown> };
    const imports = parsed?.imports;
    if (!imports) return {};

    const deps: Record<string, string> = {};
    for (const [, value] of Object.entries(imports)) {
      if (typeof value !== 'string') continue;
      // 形式一：URL 路径带版本 —— https://esm.sh/vue@3.5.26、
      // https://esm.sh/@scope/pkg@1.0.0/xxx、https://cdn.jsdmirror.com/npm/@a/b@2.0.0/+esm
      const match = value.match(/\/((?:@[\w.-]+\/)?[\w.-]+)@([^/?]+)/);
      if (match) {
        deps[match[1]] = match[2];
        continue;
      }
      // 形式二：esm.sh 无版本 URL（scoped 或普通）—— 版本交给 jsdelivr latest 兜底；
      // 但 query 的 deps= 列表中的包版本仍可提取（如 ?deps=vue@3.5.47,dayjs@1.11.0）
      if (
        /^https:\/\/(esm\.sh|cdn\.jsdmirror\.com|cdn\.jsdelivr\.net|fastly\.jsdelivr\.net)\//.test(
          value
        )
      ) {
        const depsParam = value.match(/[?&]deps=([^&]+)/);
        for (const pair of depsParam?.[1]?.split(',') ?? []) {
          const m = pair.match(/^((?:@[\w.-]+\/)?[\w.-]+)@([^/]+)$/);
          if (m) deps[m[1]] = m[2];
        }
      }
    }
    return deps;
  } catch {
    return {};
  }
}
