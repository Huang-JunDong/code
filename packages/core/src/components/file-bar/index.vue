<script setup lang="ts">
import { ref, computed, nextTick } from 'vue';
import * as monaco from 'monaco-editor';
import { File } from '@/compiler';
import { rewriteImportsOnRename } from '@/compiler/rename';
import { store } from '@/store';
import { VALID_EXTENSIONS, hasInvalidFilenameChar, hasSupportedExtension } from '@/utils/filename';
import AddFile from './icons/add-file.vue';
import FileInput from './file-input.vue';
import FileList from './file-list.vue';

const rootDOM = ref<HTMLElement>();
const newFilename = ref('');
const originFilename = ref('');
const showNewFile = ref(false);

// 新建 / 重命名（回车提交）后把焦点交给本组件的编辑器，用户可以直接开始输入。
// 刚建出来的文件还没保存过视图状态，切换过去时编辑器不会聚焦——回车建完文件就敲字，按键会全丢。
// 只在回车提交时调用，失焦提交不抢焦点（用户可能正点向别的输入框）。
// 移动端不抢焦点（会弹出软键盘）；只认本组件容器里的编辑器，宿主页面自己也可能有 Monaco 实例
const focusEditorAfter = async () => {
  if (store.isMobile) return;
  await nextTick();
  const scope = rootDOM.value?.closest('.codeplayer-container');
  if (!scope) return;
  for (const editor of monaco.editor.getEditors()) {
    const node = editor.getDomNode();
    if (node && scope.contains(node)) {
      editor.focus();
      return;
    }
  }
};

// 切换文件
const changeActiveFile = (filename: string) => {
  store.activeFile = filename;
  // 移动端选择文件后自动关闭抽屉
  if (store.isMobile) {
    store.showMobileFileBar = false;
  }
};

// 处理(新增/更改)文件
const changeFile = (newFilename: string, oldFilename: string) => {
  if (!oldFilename) {
    // add a new file
    const file = new File(newFilename, '');
    store.files[newFilename] = file;
    changeActiveFile(newFilename);
    if (!store.entry) {
      store.entry = newFilename;
    }
  } else {
    // rename filename - 使用新文件名创建新的 File 实例
    const oldFile = store.files[oldFilename];
    const renamedFile = new File(newFilename, oldFile.code);
    // 复制 editorViewState 如果存在
    if (oldFile.editorViewState) {
      renamedFile.editorViewState = oldFile.editorViewState;
    }
    // 其它文件里指向旧名字的 import 一并改掉（要在改名前做：解析引用靠的是旧文件名）。
    // 此前不改，重命名 App.vue 后 main.ts 仍引用 ./App.vue，项目悄悄就坏了
    rewriteImportsOnRename(store.files, oldFilename, newFilename);
    // 新名字放在原位置（此前会被挪到列表末尾）
    const tempFiles: Record<string, InstanceType<typeof File>> = {};
    for (const key in store.files) {
      tempFiles[key === oldFilename ? newFilename : key] =
        key === oldFilename ? renamedFile : store.files[key];
    }
    store.files = tempFiles;
    changeActiveFile(newFilename);
    if (oldFilename === store.entry) {
      store.entry = newFilename;
    }
  }
};

// 结束本次文件名编辑（输入框收起、退出重命名态）
const closeFilenameEdit = () => {
  newFilename.value = '';
  originFilename.value = '';
  showNewFile.value = false;
};

// 提交文件名。返回 false 表示名字不合法、编辑要继续（输入框留着，红字提示已由 newFileError 显示）
const commitFilename = (): boolean => {
  const name = newFilename.value;
  // 文件名为空或未修改：不执行任何操作
  if (!name || name === originFilename.value) return true;
  if (validateFilenameError(name) !== null) return false;
  changeFile(name, originFilename.value);
  return true;
};

// 输入框失焦：合法就提交，否则当作放弃。
// 此前名字非法（重名 / 不支持的类型 / 非法字符）时也是走到这里，输入框悄悄收起、什么都不说，
// 用户不知道文件为什么没建成
const handleFilenameChange = () => {
  commitFilename();
  closeFilenameEdit();
};

// 点击重命名文件
const handleEditFilename = (_originFilename?: string) => {
  originFilename.value = _originFilename || '';
  newFilename.value = originFilename.value;
  showNewFile.value = true;
};

// 处理文件 key down
const handleFilenameKeyDown = ({ key }: KeyboardEvent) => {
  if (key === 'Escape') {
    closeFilenameEdit();
    return;
  }
  if (key === 'Enter') {
    const before = store.activeFile;
    // 回车时名字非法：输入框不收起，用户照着提示改完再回车
    if (!commitFilename()) return;
    closeFilenameEdit();
    // 只有真的新建 / 重命名了文件才把焦点交给编辑器
    if (store.activeFile !== before) void focusEditorAfter();
  }
};

// 文件名校验规则与 AI 写入共用（utils/filename.ts），两处标准必须一致
const validateFilenameError = (filename: string): string | null => {
  if (!filename || filename === originFilename.value) {
    return null;
  }
  if (store.files[filename]) {
    return `已存在同名文件 ${filename}`;
  }
  if (hasInvalidFilenameChar(filename)) {
    return '文件名包含非法字符（不允许路径分隔符、空格及特殊符号）';
  }
  if (!hasSupportedExtension(filename)) {
    return `不支持的文件类型，支持：${VALID_EXTENSIONS.join(' ')}`;
  }
  return null;
};

const newFileError = computed(() => {
  return validateFilenameError(newFilename.value);
});
</script>

<template>
  <div ref="rootDOM" :class="`codeplayer-files-container`">
    <div class="files-container">
      <div class="files-head">
        <div class="files-head-left">文件</div>
        <div class="files-head-right">
          <AddFile @click="() => handleEditFilename()" />
        </div>
      </div>
      <!-- 新增文件输入框: -->
      <FileInput
        v-model="newFilename"
        :show="showNewFile && !originFilename"
        :error="newFileError"
        @handle-blur="handleFilenameChange"
        @handle-key-down="handleFilenameKeyDown"
      />
      <FileList
        v-model:model-value="newFilename"
        :origin-filename="originFilename"
        :error="newFileError"
        @change-active-file="changeActiveFile"
        @handle-click-rename="handleEditFilename"
        @handle-filename-change="handleFilenameChange"
        @handle-filename-key-down="handleFilenameKeyDown"
      />
    </div>
  </div>
</template>

<style scoped lang="less">
.codeplayer-files-container {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  position: relative;
  height: 100%;
  font-family: @font-family;
  background-color: var(--codeplayer-filebar-bgc);
  .files-container {
    width: 100%;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    height: 100%;
    position: relative;

    .files-head {
      min-height: 36px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 8px 10px 4px 14px;
      color: var(--codeplayer-main-color);
      font-weight: 600;
      font-size: 12px;
      letter-spacing: 0.5px;
      user-select: none;
      .files-head-left {
        font-size: 12px;
        line-height: 20px;
      }
      .files-head-right {
        display: flex;
        align-items: center;
      }
    }
  }
}
</style>
