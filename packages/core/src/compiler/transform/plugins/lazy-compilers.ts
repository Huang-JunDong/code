// 按需加载的编译器。
// sass（约 3.8MB）与 @babel/standalone（约 3.4MB）此前随入口一起加载：首屏多下载几 MB；
// sass 初始化时还会执行一段 new Function，带严格 CSP（script-src 没有 'unsafe-eval'）的页面
// 会在 import 阶段就被拦掉，整个组件挂掉。现在只在真的要编译对应文件时才加载。

/** 带缓存的加载器：失败不缓存，下次调用会重试（一次网络抖动不至于让该类文件永远编译不出） */
function lazy<T>(load: () => Promise<T>): () => Promise<T> {
  let promise: Promise<T> | undefined;
  return () =>
    (promise ??= load().catch((error) => {
      promise = undefined;
      throw error;
    }));
}

export const loadSass = lazy(() => import('sass'));
export const loadLess = lazy(() => import('less'));
export const loadBabel = lazy(() => import('@babel/standalone'));
