// 浏览器 Worker 无 Node 的 process 全局。volar 依赖链（path-browserify 的
// path.resolve 相对路径分支、typescript 库的平台探测）会访问
// process.cwd()/platform/env —— 不垫片则语义 token/诊断静默失败并刷告警。
// 以显式调用的函数形式提供（入口模块的真实副作用），避免被
// "sideEffects" 声明整体树摇掉。

interface MinimalProcess {
  env: Record<string, string | undefined>;
  platform: string;
  arch: string;
  version: string;
  argv: string[];
  execArgv: string[];
  pid: number;
  cwd(): string;
  chdir(): void;
  exit(): never;
  browser: boolean;
  nextTick(fn: () => void): void;
}

export function installProcessShim(): void {
  const g = globalThis as typeof globalThis & { process?: MinimalProcess };
  if (typeof g.process !== 'undefined') return;
  g.process = {
    env: {},
    platform: 'browser',
    arch: 'browser',
    version: 'v22.0.0',
    argv: [],
    execArgv: [],
    pid: 0,
    cwd: () => '/',
    chdir: () => undefined,
    exit: () => undefined as never,
    browser: true,
    nextTick: (fn) => void Promise.resolve().then(fn),
  };
}
