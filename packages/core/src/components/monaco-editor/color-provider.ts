import * as monaco from 'monaco-editor';

/**
 * 内嵌样式（vue/html 的 <style> 块）的客户端颜色解析 provider。
 * Volar 语言服务未提供 documentColor 能力，导致 .vue 文件样式块中的颜色
 * 不显示色块、无法点击取色；这里用轻量正则补齐 CSS 颜色解析。
 */

interface RGBA {
  red: number;
  green: number;
  blue: number;
  alpha: number;
}

interface ColorMatch {
  offset: number;
  length: number;
  color: RGBA;
}

const HEX_RE = /#([0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/g;
const RGB_RE =
  /rgba?\(\s*([\d.]+%?)\s*[, ]\s*([\d.]+%?)\s*[, ]\s*([\d.]+%?)\s*(?:[,/]\s*([\d.]+%?)\s*)?\)/gi;
const HSL_RE =
  /hsla?\(\s*([\d.]+)(?:deg)?\s*[, ]\s*([\d.]+)%\s*[, ]\s*([\d.]+)%\s*(?:[,/]\s*([\d.]+%?)\s*)?\)/gi;

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

function parseHexComponent(text: string): RGBA | null {
  let hex = text.slice(1);
  // #abc -> #aabbcc；#abcd -> #aabbccdd
  if (hex.length === 3 || hex.length === 4) {
    hex = hex
      .split('')
      .map((c) => c + c)
      .join('');
  }
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) : 255;
  if ([r, g, b, a].some((v) => Number.isNaN(v))) return null;
  return { red: r / 255, green: g / 255, blue: b / 255, alpha: a / 255 };
}

function parseComponent(value: string, scale255 = true): number {
  const v = parseFloat(value);
  if (Number.isNaN(v)) return 0;
  return clamp01(value.endsWith('%') ? v / 100 : scale255 ? v / 255 : v);
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hue = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - c / 2;
  let r: number;
  let g: number;
  let b: number;
  if (hue < 60) {
    [r, g, b] = [c, x, 0];
  } else if (hue < 120) {
    [r, g, b] = [x, c, 0];
  } else if (hue < 180) {
    [r, g, b] = [0, c, x];
  } else if (hue < 240) {
    [r, g, b] = [0, x, c];
  } else if (hue < 300) {
    [r, g, b] = [x, 0, c];
  } else {
    [r, g, b] = [c, 0, x];
  }
  return [r + m, g + m, b + m];
}

function collectColorMatches(text: string): ColorMatch[] {
  const matches: ColorMatch[] = [];

  for (const m of text.matchAll(HEX_RE)) {
    const color = parseHexComponent(m[0]);
    if (color) {
      matches.push({ offset: m.index!, length: m[0].length, color });
    }
  }

  for (const m of text.matchAll(RGB_RE)) {
    const color: RGBA = {
      red: parseComponent(m[1]),
      green: parseComponent(m[2]),
      blue: parseComponent(m[3]),
      alpha: m[4] !== undefined ? parseComponent(m[4], false) : 1,
    };
    matches.push({ offset: m.index!, length: m[0].length, color });
  }

  for (const m of text.matchAll(HSL_RE)) {
    const h = parseFloat(m[1]);
    const s = clamp01(parseFloat(m[2]) / 100);
    const l = clamp01(parseFloat(m[3]) / 100);
    if ([h, s, l].some((v) => Number.isNaN(v))) continue;
    const [r, g, b] = hslToRgb(h, s, l);
    const color: RGBA = {
      red: r,
      green: g,
      blue: b,
      alpha: m[4] !== undefined ? parseComponent(m[4], false) : 1,
    };
    matches.push({ offset: m.index!, length: m[0].length, color });
  }

  return matches;
}

/** 提取 <style> 块内部文本的偏移区间 */
function getStyleRanges(text: string): Array<{ start: number; end: number }> {
  const ranges: Array<{ start: number; end: number }> = [];
  const styleBlockRe = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
  for (const m of text.matchAll(styleBlockRe)) {
    // 内容起点按"匹配尾部往前数"来定：不能用 indexOf(内容)，
    // 内容很短又恰好出现在开标签属性里时（如 <style scoped="a">a</style>）会定位到属性里
    const start = m.index! + m[0].length - m[1].length - '</style>'.length;
    ranges.push({ start, end: start + m[1].length });
  }
  return ranges;
}

function createOffsetToPosition(text: string) {
  const lineStarts: number[] = [0];
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) lineStarts.push(i + 1);
  }
  return (offset: number): monaco.IPosition => {
    let low = 0;
    let high = lineStarts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (lineStarts[mid] <= offset) low = mid;
      else high = mid - 1;
    }
    return { lineNumber: low + 1, column: offset - lineStarts[low] + 1 };
  };
}

function toHexColor(color: RGBA): string {
  const to2 = (v: number) =>
    Math.round(clamp01(v) * 255)
      .toString(16)
      .padStart(2, '0');
  const r = to2(color.red);
  const g = to2(color.green);
  const b = to2(color.blue);
  if (color.alpha >= 1) return `#${r}${g}${b}`.toUpperCase();
  return `#${r}${g}${b}${to2(color.alpha)}`.toUpperCase();
}

export function registerEmbeddedStyleColorProvider(languageId: string): monaco.IDisposable {
  return monaco.languages.registerColorProvider(languageId, {
    provideDocumentColors(model) {
      const text = model.getValue();
      const styleRanges = getStyleRanges(text);
      if (!styleRanges.length) return [];

      const toPosition = createOffsetToPosition(text);
      const colors: monaco.languages.IColorInformation[] = [];

      for (const match of collectColorMatches(text)) {
        const inStyle = styleRanges.some(
          (r) => match.offset >= r.start && match.offset + match.length <= r.end
        );
        if (!inStyle) continue;
        const start = toPosition(match.offset);
        const end = toPosition(match.offset + match.length);
        colors.push({
          range: {
            startLineNumber: start.lineNumber,
            startColumn: start.column,
            endLineNumber: end.lineNumber,
            endColumn: end.column,
          },
          color: match.color,
        });
      }
      return colors;
    },

    provideColorPresentations(_model, colorInfo) {
      const hex = toHexColor(colorInfo.color);
      return [
        {
          label: hex,
          textEdit: {
            range: colorInfo.range,
            text: hex,
          },
        },
      ];
    },
  });
}
