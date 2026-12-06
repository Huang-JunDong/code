// parseImportMapDependencies：import-map → npm 包版本提示映射（ATA 类型获取的版本来源）
import { describe, expect, it } from 'vitest';
import { parseImportMapDependencies } from './import-map-deps';

describe('parseImportMapDependencies', () => {
  it('提取 URL 路径中的带版本包（esm.sh 普通包）', () => {
    const deps = parseImportMapDependencies('{"imports":{"vue":"https://esm.sh/vue@3.5.47"}}');
    expect(deps).toEqual({ vue: '3.5.47' });
  });

  it('提取 scoped 包路径版本（antd/icons/fastly +esm）', () => {
    const deps = parseImportMapDependencies(
      '{"imports":{"icons":"https://esm.sh/@ant-design/icons@6.3.4?external=react","colors":"https://fastly.jsdelivr.net/npm/@ant-design/colors@8.0.1/+esm"}}'
    );
    expect(deps).toEqual({
      '@ant-design/icons': '6.3.4',
      '@ant-design/colors': '8.0.1',
    });
  });

  it('query 中的 deps 列表逐包提取（?deps=a@1,b@2）', () => {
    const deps = parseImportMapDependencies(
      '{"imports":{"vue":"https://esm.sh/vue@3.5.47","arco":"https://esm.sh/@arco-design/web-vue?deps=vue@3.5.47,dayjs@1.11.0"}}'
    );
    expect(deps).toEqual({
      vue: '3.5.47',
      dayjs: '1.11.0',
    });
  });

  it('带 query 的路径版本不被 query 干扰（版本取路径）', () => {
    const deps = parseImportMapDependencies(
      '{"imports":{"antd":"https://esm.sh/antd@6.7.2?external=react,react-dom"}}'
    );
    expect(deps).toEqual({ antd: '6.7.2' });
  });

  it('无版本条目不产生错误版本提示', () => {
    const deps = parseImportMapDependencies(
      '{"imports":{"arco":"https://esm.sh/@arco-design/web-vue"}}'
    );
    expect(deps).toEqual({});
  });

  it('vue3 模板实际形态：arco 版本化 + query deps', () => {
    const deps = parseImportMapDependencies(
      '{"imports":{"vue":"https://esm.sh/vue@3.5.47","@arco-design/web-vue":"https://esm.sh/@arco-design/web-vue@2.59.0?deps=vue@3.5.47","@arco-design/web-vue/":"https://esm.sh/@arco-design/web-vue@2.59.0/"}}'
    );
    expect(deps).toEqual({
      vue: '3.5.47',
      '@arco-design/web-vue': '2.59.0',
    });
  });

  it('目录条目（结尾 /）正常提取版本', () => {
    const deps = parseImportMapDependencies(
      '{"imports":{"element-ui/":"https://esm.sh/element-ui@2.15.14/"}}'
    );
    expect(deps).toEqual({ 'element-ui': '2.15.14' });
  });

  it('坏 JSON 返回空对象不抛异常', () => {
    expect(parseImportMapDependencies('{ broken')).toEqual({});
  });

  it('缺失 import-map 返回空对象', () => {
    expect(parseImportMapDependencies(undefined)).toEqual({});
  });
});
