// 选中代码上下文桥：Monaco 编辑器 → AI 面板（解释/优化/修复快捷操作的数据源）
import { reactive } from 'vue';

export const aiSelection = reactive({
  /** 所属文件名 */
  file: '',
  /** 选中的代码文本（空表示当前无选中） */
  text: '',
  /** 行号范围描述，如 12-18 */
  lines: '',
});

export function clearAiSelection() {
  aiSelection.file = '';
  aiSelection.text = '';
  aiSelection.lines = '';
}
