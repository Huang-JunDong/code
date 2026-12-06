// 带销毁防护的 activateMarkers / activateAutoInsertion 本地实现。
// 上游 @volar/monaco 2.4.32 存在竞态：doValidation 在 `await withSyncedResources` 之后
// 才访问 model（getVersionId），期间文件切换销毁 model 会抛出未捕获的
// "Model is disposed!"；doAutoInsert 的 100ms 定时器在 model 销毁后仍会触发。
// 此处复刻上游逻辑，并在每次 await 恢复 / 定时器唤醒时校验 isDisposed。
import type * as monaco from 'monaco-editor';
import type { WorkerLanguageService } from '@volar/monaco/worker';

type EditorNamespace = typeof monaco.editor;
// 仅依赖实际使用的方法，结构化类型避免耦合 monaco 内部类型导出
type WorkerLike = {
  withSyncedResources(uris: monaco.Uri[]): Promise<WorkerLanguageService>;
  dispose(): void;
};
type ProxiedService = WorkerLanguageService;
type LspPosition = { line: number; character: number };
type LspEdit = { range: { start: LspPosition; end: LspPosition }; newText: string };
type LspDiagnostic = {
  severity?: number;
  message: string;
  range: { start: LspPosition; end: LspPosition };
  tags?: number[];
  code?: string | number;
  source?: string;
};

// ---- RPC 取消令牌（上游 getRequestId 等价实现）----
// WorkerLanguageService 的 RPC 方法第一个参数是数字 requestId；
// 取消时通过代理服务调用 cancelRequest(requestId)，worker 端据其中止。
const requestIdMap = new WeakMap();
function getRequestId(token: monaco.CancellationToken, languageService: ProxiedService): number {
  const nextRequestId = (requestIdMap.get(languageService) ?? 0) + 1;
  requestIdMap.set(languageService, nextRequestId);
  token.onCancellationRequested(() => languageService.cancelRequest(nextRequestId));
  return nextRequestId;
}

/** LSP Diagnostic → monaco IMarkerData 的轻量转换（内联等价 monaco-languageserver-types） */
function toMarkerData(diagnostic: LspDiagnostic): monaco.editor.IMarkerData {
  // LSP 1=Error/2=Warning/3=Info/4=Hint → monaco 8/4/2/1
  const severityMap: Record<number, monaco.MarkerSeverity> = { 1: 8, 2: 4, 3: 2, 4: 1 };
  const start = diagnostic.range?.start;
  const end = diagnostic.range?.end ?? start;
  return {
    severity: severityMap[diagnostic.severity ?? 1] ?? 8,
    message: diagnostic.message,
    startLineNumber: (start?.line ?? 0) + 1,
    startColumn: (start?.character ?? 0) + 1,
    endLineNumber: (end?.line ?? 0) + 1,
    endColumn: (end?.character ?? 0) + 1,
    tags: diagnostic.tags ?? [],
    code: diagnostic.code !== undefined ? String(diagnostic.code) : undefined,
    source: diagnostic.source,
  };
}

function fromPosition(position: { lineNumber: number; column: number }): LspPosition {
  return { line: position.lineNumber - 1, character: position.column - 1 };
}

function toTextEdit(edit: LspEdit): monaco.editor.IIdentifiedSingleEditOperation {
  return {
    range: {
      startLineNumber: edit.range.start.line + 1,
      startColumn: edit.range.start.character + 1,
      endLineNumber: edit.range.end.line + 1,
      endColumn: edit.range.end.character + 1,
    },
    text: edit.newText,
    forceMoveMarkers: false,
  };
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
    if (!languages.includes(model.getLanguageId?.() ?? (model as any).getModeId?.())) {
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const changeSubscription = model.onDidChangeContent(() => {
      clearTimeout(timer);
      timer = setTimeout(() => void doValidation(model), 250);
    });
    const visibleSubscription = model.onDidChangeAttached(() => {
      if (model.isAttachedToEditor()) {
        doValidation(model);
      } else if (!model.isDisposed()) {
        try {
          editorApi.setModelMarkers(model, markersOwner, []);
        } catch {
          // 忽略销毁竞态
        }
      }
    });
    listener.set(model.uri.toString(), {
      dispose: () => {
        changeSubscription.dispose();
        visibleSubscription.dispose();
        clearTimeout(timer);
      },
    });
    void doValidation(model);
  }

  async function doValidation(model: monaco.editor.ITextModel) {
    if (model.isDisposed()) return;
    if (!model.isAttachedToEditor()) return;
    const languageService = await worker.withSyncedResources(getSyncUris());
    // await 之后 model 可能已被销毁（文件切换 / watchEffect 清理）
    if (model.isDisposed()) return;
    const token = createTokenForModelChange(model);
    try {
      const diagnostics = await languageService.getDiagnostics(
        getRequestId(token.token, languageService),
        model.uri
      );
      token.dispose();
      if (token.token.isCancellationRequested || model.isDisposed()) {
        return;
      }
      const result = (diagnostics ?? []).map(toMarkerData);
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
    if (!languages.includes(model.getLanguageId?.() ?? (model as any).getModeId?.())) {
      return;
    }
    listener.set(
      model,
      model.onDidChangeContent((e) => {
        if (model.isDisposed()) return;
        if (!model.isAttachedToEditor()) return;
        if (e.changes.length === 0 || e.isUndoing || e.isRedoing) return;
        const lastChange = e.changes[e.changes.length - 1];
        doAutoInsert(model, lastChange);
      })
    );
  }

  function doAutoInsert(
    model: monaco.editor.ITextModel,
    lastChange: monaco.editor.IModelContentChange
  ) {
    if (timeout) clearTimeout(timeout);
    const version = model.getVersionId();
    timeout = setTimeout(() => {
      void (async () => {
        // 定时器唤醒后 model 可能已被销毁
        if (model.isDisposed() || model.getVersionId() !== version) return;
        try {
          const languageService = await worker.withSyncedResources(getSyncUris());
          if (model.isDisposed() || model.getVersionId() !== version) return;
          const token = createTokenForModelChange(model);
          let edit: string | LspEdit | undefined | null;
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
          if (token.token.isCancellationRequested || model.isDisposed()) return;
          const codeEditor = editorApi.getEditors().find((e) => e.getModel() === model);
          if (codeEditor && edit && model.getVersionId() === version) {
            if (typeof edit === 'string') {
              // snippetController2 为 monaco 内部贡献 API，无公开类型
              (codeEditor as any).getContribution('snippetController2')?.insert(edit);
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
