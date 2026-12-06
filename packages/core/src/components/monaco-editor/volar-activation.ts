// 带销毁防护的 activateMarkers / activateAutoInsertion 本地实现。
// 上游 @volar/monaco 2.4.32 存在竞态：doValidation 在 `await withSyncedResources` 之后
// 才访问 model（getVersionId），期间文件切换销毁 model 会抛出未捕获的
// "Model is disposed!"；doAutoInsert 的 100ms 定时器在 model 销毁后仍会触发。
// 本文件以上游实现为基准逐行复制，仅在 await 恢复 / 定时器唤醒处追加 isDisposed 守卫，
// LSP→Monaco 转换直接复用上游同款 monaco-languageserver-types。
import { toMarkerData, toTextEdit, fromPosition } from 'monaco-languageserver-types';
import type * as monaco from 'monaco-editor';
import type { WorkerLanguageService } from '@volar/monaco/worker';

type EditorNamespace = typeof monaco.editor;
// 仅依赖实际使用的方法，结构化类型避免耦合 monaco 内部类型导出
type WorkerLike = {
  withSyncedResources(uris: monaco.Uri[]): Promise<WorkerLanguageService>;
  dispose(): void;
};

/** 与上游 markers.js 等价：hover 时的原始诊断详情 */
export const markers = new WeakMap<monaco.editor.IMarkerData, unknown>();

// ---- RPC 取消令牌（上游 getRequestId 的修正版）----
// 上游用 WeakMap（key=languageService 代理对象）计数；实测 withSyncedResources
// 每次返回新代理 → 计数器反复从 1 开始 → 并发请求共用同一 requestId，
// 先完成的请求在服务端 pendingRequests.delete(id) 后，其余同 id 请求被判定
// 已取消而返回空诊断。改为进程级唯一递增 id，杜绝冲突。
let globalRequestId = 0;
function getRequestId(
  token: monaco.CancellationToken,
  languageService: WorkerLanguageService
): number {
  const nextRequestId = ++globalRequestId;
  token.onCancellationRequested(() => languageService.cancelRequest(nextRequestId));
  return nextRequestId;
}

/** 模型变更即取消的 token（上游 createTokenForModelChange 的防护版） */
function createTokenForModelChange(model: monaco.editor.ITextModel) {
  // 入口即访问 getVersionId，调用方必须先做 isDisposed 校验
  const lastVersionId = model.getVersionId();
  const callbacks = new Set<monaco.IDisposable>();
  const token: monaco.CancellationToken = {
    get isCancellationRequested() {
      if (model.isDisposed()) return true;
      return model.getVersionId() !== lastVersionId;
    },
    onCancellationRequested(cb) {
      const disposable = model.onDidChangeContent(() => {
        cb(undefined);
        disposable.dispose();
        callbacks.delete(disposable);
      });
      callbacks.add(disposable);
      return {
        dispose() {
          disposable.dispose();
          callbacks.delete(disposable);
        },
      };
    },
  };
  return {
    token,
    dispose() {
      for (const disposable of callbacks) disposable.dispose();
      callbacks.clear();
    },
  };
}

export function activateMarkersSafe(
  worker: WorkerLike,
  languages: string[],
  markersOwner: string,
  getSyncUris: () => monaco.Uri[],
  editorApi: EditorNamespace
) {
  const disposables: monaco.IDisposable[] = [];
  const listener = new Map<string, monaco.IDisposable>();

  disposables.push(
    editorApi.onDidCreateModel((model) => hostingMarkers(model)),
    editorApi.onWillDisposeModel(stopHostingMarkers),
    editorApi.onDidChangeModelLanguage((event) => {
      stopHostingMarkers(event.model);
      hostingMarkers(event.model);
    }),
    {
      dispose: () => {
        for (const model of editorApi.getModels()) {
          stopHostingMarkers(model);
        }
      },
    }
  );
  for (const model of editorApi.getModels()) {
    hostingMarkers(model);
  }

  return { dispose: () => disposables.forEach((d) => d.dispose()) };

  function stopHostingMarkers(model: monaco.editor.ITextModel) {
    if (!model.isDisposed()) {
      try {
        editorApi.setModelMarkers(model, markersOwner, []);
      } catch {
        // model 处于销毁流程中时忽略
      }
    }
    const key = model.uri.toString();
    listener.get(key)?.dispose();
    listener.delete(key);
  }

  function hostingMarkers(model: monaco.editor.ITextModel) {
    if (
      !languages.includes(
        model.getLanguageId?.() ?? (model as never as { getModeId?: () => string }).getModeId?.()
      )
    ) {
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const changeSubscription = model.onDidChangeContent(() => {
      clearTimeout(timer);
      timer = setTimeout(() => doValidation(model), 250);
    });
    const visibleSubscription = model.onDidChangeAttached(() => {
      if (model.isAttachedToEditor()) {
        doValidation(model);
      } else {
        editorApi.setModelMarkers(model, markersOwner, []);
      }
    });
    let attachWaiter: monaco.IDisposable | undefined;
    listener.set(model.uri.toString(), {
      dispose: () => {
        changeSubscription.dispose();
        visibleSubscription.dispose();
        clearTimeout(timer);
        attachWaiter?.dispose();
      },
    });
    // 初始验证：reloadLanguageTools 注册时 editor 可能尚未 setModel（model 未 attach），
    // 直接 doValidation 会被 isAttachedToEditor 早退且 onDidChangeAttached 不再触发
    // （attach 发生在订阅前），导致初始诊断永久丢失。未 attach 时挂一次性等待。
    if (model.isAttachedToEditor()) {
      doValidation(model);
    } else {
      attachWaiter = model.onDidChangeAttached(() => {
        attachWaiter?.dispose();
        if (model.isAttachedToEditor() && listener.has(model.uri.toString())) {
          doValidation(model);
        }
      });
    }
  }

  async function doValidation(model: monaco.editor.ITextModel) {
    // TODO 诊断日志（定位后移除）
    console.log(
      '[dv] enter',
      model.uri.toString().slice(-20),
      'attached=' + model.isAttachedToEditor()
    );
    if (model.isDisposed()) {
      return;
    }
    if (!model.isAttachedToEditor()) {
      return;
    }
    const languageService = await worker.withSyncedResources(getSyncUris());
    // 防护：await 之后 model 可能已被销毁（文件切换 / watchEffect 清理）
    if (model.isDisposed()) {
      return;
    }
    const token = createTokenForModelChange(model);
    try {
      const diagnostics = await languageService.getDiagnostics(
        getRequestId(token.token, languageService),
        model.uri
      );
      token.dispose();
      // TODO 诊断日志（定位后移除）
      console.log(
        '[dv] result',
        model.uri.toString().slice(-20),
        'raw=',
        (diagnostics ?? []).length,
        'cancelled=' + token.token.isCancellationRequested
      );
      if (token.token.isCancellationRequested || model.isDisposed()) {
        return;
      }
      const result = (diagnostics ?? []).map((error: Parameters<typeof toMarkerData>[0]) => {
        const marker = toMarkerData(error);
        markers.set(marker, error);
        return marker;
      });
      try {
        editorApi.setModelMarkers(model, markersOwner, result);
      } catch {
        // 销毁竞态兜底
      }
    } catch (error) {
      token.dispose();
      if (!model.isDisposed()) throw error;
    }
  }
}

export function activateAutoInsertionSafe(
  worker: WorkerLike,
  languages: string[],
  getSyncUris: () => monaco.Uri[],
  editorApi: EditorNamespace
) {
  const disposables: monaco.IDisposable[] = [];
  const listener = new Map<monaco.editor.ITextModel, monaco.IDisposable>();
  let timeout: ReturnType<typeof setTimeout> | undefined;

  disposables.push(
    editorApi.onDidCreateModel((model) => hostingAutoInsertion(model)),
    editorApi.onWillDisposeModel(stopHostingAutoInsertion),
    editorApi.onDidChangeModelLanguage((event) => {
      stopHostingAutoInsertion(event.model);
      hostingAutoInsertion(event.model);
    }),
    {
      dispose: () => {
        for (const disposable of listener.values()) {
          disposable.dispose();
        }
        listener.clear();
        if (timeout) clearTimeout(timeout);
      },
    }
  );
  for (const model of editorApi.getModels()) {
    hostingAutoInsertion(model);
  }

  return { dispose: () => disposables.forEach((d) => d.dispose()) };

  function stopHostingAutoInsertion(model: monaco.editor.ITextModel) {
    listener.get(model)?.dispose();
    listener.delete(model);
  }

  function hostingAutoInsertion(model: monaco.editor.ITextModel) {
    if (
      !languages.includes(
        model.getLanguageId?.() ?? (model as never as { getModeId?: () => string }).getModeId?.()
      )
    ) {
      return;
    }
    listener.set(
      model,
      model.onDidChangeContent((e) => {
        if (model.isDisposed()) {
          return;
        }
        if (!model.isAttachedToEditor()) {
          return;
        }
        if (e.changes.length === 0 || e.isUndoing || e.isRedoing) {
          return;
        }
        const lastChange = e.changes[e.changes.length - 1];
        doAutoInsert(model, lastChange);
      })
    );
  }

  function doAutoInsert(
    model: monaco.editor.ITextModel,
    lastChange: monaco.editor.IModelContentChange
  ) {
    if (timeout) {
      clearTimeout(timeout);
      timeout = undefined;
    }
    const version = model.getVersionId();
    timeout = setTimeout(() => {
      void (async () => {
        // 防护：定时器唤醒后 model 可能已被销毁
        if (model.isDisposed() || model.getVersionId() !== version) {
          return;
        }
        try {
          const languageService = await worker.withSyncedResources(getSyncUris());
          if (model.isDisposed() || model.getVersionId() !== version) {
            return;
          }
          const token = createTokenForModelChange(model);
          let edit:
            | string
            | {
                newText: string;
                range: {
                  start: { line: number; character: number };
                  end: { line: number; character: number };
                };
              }
            | undefined
            | null;
          try {
            edit = await languageService.getAutoInsertSnippet(
              getRequestId(token.token, languageService),
              model.uri,
              fromPosition({
                lineNumber: lastChange.range.startLineNumber,
                column: lastChange.range.startColumn + lastChange.text.length,
              }),
              {
                text: lastChange.text,
                rangeOffset: lastChange.rangeOffset,
                rangeLength: lastChange.rangeLength,
              }
            );
          } finally {
            token.dispose();
          }
          if (token.token.isCancellationRequested || model.isDisposed()) {
            return;
          }
          const codeEditor = editorApi.getEditors().find((e) => e.getModel() === model);
          if (codeEditor && edit && model.getVersionId() === version) {
            if (typeof edit === 'string') {
              (
                codeEditor as never as {
                  getContribution: (id: string) => { insert?: (t: string) => void };
                }
              ).getContribution('snippetController2');
            } else {
              model.pushEditOperations([], [toTextEdit(edit)], () => []);
            }
          }
        } catch {
          // 自动插入是尽力而为能力，静默失败（含销毁竞态）
        }
      })();
      timeout = undefined;
    }, 100);
  }
}
