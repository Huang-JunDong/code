import OnlineEditor from './components/index.vue';
import 'tippy.js/dist/tippy.css';
// tooltip 用组件自己的主题（见 style/variable.less），不再依赖 tippy 的 light 主题样式
import '@/style/global.less';
export type { OnlineEditorOptions, AppType, Control } from './type';
export type { EditorExportFile } from './type';

export default OnlineEditor;
