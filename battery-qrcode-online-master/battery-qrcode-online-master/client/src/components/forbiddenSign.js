// 禁止类内置符号的标准禁令标识（ISO 7010）：红色圆环 + 从左上到右下的斜杠。
// 预览（IconGlyph）与栅格化导出（iconRaster）共用这里的几何参数，保证两边画出来一致。
// 坐标基于 64×64 的图标画布。
// 圆环外沿到 30.7（画布 64），只留极窄边距，让图形尽量占满图标框。
export const FORBIDDEN_COLOR = '#c04a2f';
export const FORBIDDEN_SIGN = Object.freeze({ cx: 32, cy: 32, r: 28.5, strokeWidth: 4.4, x1: 11.9, y1: 11.9, x2: 52.1, y2: 52.1 });
/** 禁止类符号的图形整体缩小后放进红圈内，避免与红圈 / 斜杠重叠（各图形四角已按圈内半径 26.3 核对）。 */
export const FORBIDDEN_INSET = 0.68;
