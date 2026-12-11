// AI 文件变更 diff：Myers O(ND) 算法（比 O(n*m) LCS 快一个数量级，
// 当变更量 D 远小于文件行数 n+m 时优势显著——这是 AI 代码生成的典型场景）
export interface DiffLine {
  type: 'same' | 'add' | 'del';
  text: string;
}

export interface PendingFileChange {
  filename: string;
  /** 变更前内容；null 表示 AI 新建的文件 */
  oldCode: string | null;
  newCode: string;
  isNew: boolean;
  /** 审查状态 */
  state: 'pending' | 'accepted' | 'rejected';
  /** 是否展开 diff 详情 */
  expanded: boolean;
  /** 预计算的行级 diff 与统计 */
  lines: DiffLine[];
  added: number;
  removed: number;
}

export function diffStats(lines: DiffLine[]): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const l of lines) {
    if (l.type === 'add') added++;
    else if (l.type === 'del') removed++;
  }
  return { added, removed };
}

export function buildPendingChange(
  filename: string,
  oldCode: string | null,
  newCode: string
): PendingFileChange {
  const isNew = oldCode === null;
  const lines = diffLines(oldCode ?? '', newCode);
  const { added, removed } = diffStats(lines);
  return {
    filename,
    oldCode,
    newCode,
    isNew,
    state: 'pending',
    expanded: false,
    lines,
    added,
    removed,
  };
}

/** 编辑距离超过该值时不再逐行对齐，退化为整文件替换（内存保护，见 diffLines） */
const MAX_EDIT_DISTANCE = 1500;

/**
 * Myers O(ND) 贪心 diff 算法
 * 时间复杂度 O((n+m)·D)，D 为最小编辑距离；
 * 空间复杂度 O(D·(n+m))：每轮 D 保存一份 V 数组快照用于回溯
 * （因此用 MAX_EDIT_DISTANCE 限制 D，见下）。
 * AI 生成的代码变更通常 D << n+m，因此远快于 O(n·m) 的 LCS DP。
 */
export function diffLines(oldText: string, newText: string): DiffLine[] {
  const A = oldText === '' ? [] : oldText.split('\n');
  const B = newText === '' ? [] : newText.split('\n');
  const n = A.length;
  const m = B.length;

  // 快速路径：完全相同
  if (n === m && A.every((v, i) => v === B[i])) {
    return A.map((text) => ({ type: 'same' as const, text }));
  }
  // 快速路径：旧文本为空（全部新增）
  if (n === 0) return B.map((text) => ({ type: 'add' as const, text }));
  // 快速路径：新文本为空（全部删除）
  if (m === 0) return A.map((text) => ({ type: 'del' as const, text }));

  // Myers 核心追踪：记录每轮 D 的 V 数组快照用于回溯
  const max = n + m;
  const trace: Int32Array[] = [];
  const offset = max;
  const v = new Int32Array(2 * max + 1);

  for (let d = 0; d <= max; d++) {
    // 改动量过大（数千行整体重写）：每轮快照占 O(n+m) 外存，累计 O(D·(n+m))
    // （3000 行整体改写约 275MB，足以让移动端标签页崩溃）。
    // 这类场景逐行对齐已无审阅价值，退化为"整文件替换"的粗粒度 diff
    if (d > MAX_EDIT_DISTANCE) {
      return [
        ...A.map((text) => ({ type: 'del' as const, text })),
        ...B.map((text) => ({ type: 'add' as const, text })),
      ];
    }
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x: number;
      if (k === -d || (k !== d && v[k - 1 + offset] < v[k + 1 + offset])) {
        x = v[k + 1 + offset]; // 向下移动（删除）
      } else {
        x = v[k - 1 + offset] + 1; // 向右移动（新增）
      }
      let y = x - k;
      while (x < n && y < m && A[x] === B[y]) {
        x++;
        y++;
      }
      v[k + offset] = x;
      if (x >= n && y >= m) {
        // 找到最短编辑路径，回溯
        trace.push(v.slice());
        return backtrack(A, B, trace, d, offset);
      }
    }
  }

  // 不应到达此处（Myers 保证在 max 步内找到路径）
  return [];
}

/** 回溯 Myers 路径生成 DiffLine 列表 */
function backtrack(
  A: string[],
  B: string[],
  trace: Int32Array[],
  initialD: number,
  offset: number
): DiffLine[] {
  const out: DiffLine[] = [];
  let x = A.length;
  let y = B.length;

  for (let d = initialD; d >= 0; d--) {
    const v = trace[d];
    const k = x - y;
    let prevK: number;
    if (k === -d || (k !== d && v[k - 1 + offset] < v[k + 1 + offset])) {
      prevK = k + 1;
    } else {
      prevK = k - 1;
    }
    const prevX = v[prevK + offset];
    const prevY = prevX - prevK;

    // 沿对角线回退（相同行）
    while (x > prevX && y > prevY) {
      out.push({ type: 'same', text: A[x - 1] });
      x--;
      y--;
    }

    if (d > 0) {
      if (x === prevX) {
        // 从 prevK+1 走到 k：向右（新增）
        out.push({ type: 'add', text: B[prevY] });
      } else {
        // 从 prevK-1 走到 k：向下（删除）
        out.push({ type: 'del', text: A[prevX] });
      }
    }

    x = prevX;
    y = prevY;
  }

  out.reverse();
  return out;
}
