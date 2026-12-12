import { MenuPosition } from '../type';

/**
 * 获取元素在窗口中的几何属性（MouseEvent 直接携带坐标，无 width/height）
 * bottom = y + height = top + height
 * right = x + width = left + width
 */
export const computeRectPosition: (node: HTMLElement | MenuPosition) => {
  x: number;
  y: number;
  width: number;
  height: number;
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
} = (node) =>
  (node as HTMLElement).getBoundingClientRect?.() || {
    x: (node as MenuPosition).x,
    y: (node as MenuPosition).y,
  };
