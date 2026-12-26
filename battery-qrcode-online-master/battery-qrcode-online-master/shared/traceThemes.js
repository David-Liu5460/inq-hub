// 公开档案（产品追溯页）展示风格。主题按企业统一配置，作用于该企业全部已发布产品。
// 新增主题时：在这里登记 key，并在 client/src/styles.css 的 .theme-<key> 中定义配色与版式。

export const TRACE_THEMES = [
  { key: 'classic', label: '经典墨绿', labelEn: 'Classic green', description: '深绿主色、厚实卡片，稳重合规' },
  { key: 'minimal', label: '极简文档', labelEn: 'Minimal document', description: '暖白纸面、衬线标题，单栏阅读优先' },
  { key: 'tech', label: '科技深蓝', labelEn: 'Tech navy', description: '深蓝底、冷色高亮，数据面板质感' },
  { key: 'industrial', label: '工业中性', labelEn: 'Industrial neutral', description: '中性灰蓝、直角边框，严谨工业风' },
  { key: 'aurora', label: '极光流光', labelEn: 'Aurora glow', description: '紫青渐变光晕、毛玻璃卡片，标题渐变发光' },
  { key: 'ceramic', label: '陶瓷暖阳', labelEn: 'Ceramic warm', description: '珊瑚橙渐变、大圆角柔和阴影，亲和明亮' },
  { key: 'carbon', label: '碳晶黑金', labelEn: 'Carbon gold', description: '纯黑底 + 金线，衬线数字，高端克制' },
  { key: 'blueprint', label: '蓝图工程', labelEn: 'Blueprint', description: '靛蓝网格底纹、等宽数据，技术图纸感' },
  { key: 'plain', label: '紧凑卡片', labelEn: 'Compact cards', description: '460px 单列卡片流，24 种配色 × 3 种版式可组合，移动端信息密度最高（新建企业默认）' },
];

/** 新建企业的公开档案默认使用紧凑卡片；已保存过风格的企业不受影响。 */
export const DEFAULT_TRACE_THEME = 'plain';

/** 紧凑卡片主题的 24 种配色（按色相排列，默认鲜绿，明亮不压抑）。key 已被企业 theme_config 引用，只能追加不能改名。 */
export const PLAIN_ACCENTS = [
  { key: 'green', label: '鲜绿', labelEn: 'Vivid green', swatch: ['#17a85c', '#52d97e'] },
  { key: 'lime', label: '青柠', labelEn: 'Lime', swatch: ['#55900f', '#a3d84a'] },
  { key: 'forest', label: '松柏绿', labelEn: 'Forest', swatch: ['#1f6b4a', '#4f9f78'] },
  { key: 'teal', label: '青碧', labelEn: 'Teal', swatch: ['#0e8f86', '#3ecfbe'] },
  { key: 'cyan', label: '湖青', labelEn: 'Cyan', swatch: ['#0a8fa8', '#4fd0e4'] },
  { key: 'sky', label: '天蓝', labelEn: 'Sky blue', swatch: ['#1d86c9', '#5cc3f2'] },
  { key: 'brightblue', label: '湛蓝', labelEn: 'Bright blue', swatch: ['#1668e3', '#5b9cf8'] },
  { key: 'navy', label: '深海蓝', labelEn: 'Navy', swatch: ['#1f3f8f', '#4b6fcf'] },
  { key: 'steel', label: '钢青', labelEn: 'Steel', swatch: ['#3d6b80', '#78a3b8'] },
  { key: 'indigo', label: '靛蓝', labelEn: 'Indigo', swatch: ['#3a4cc8', '#7d8cf5'] },
  { key: 'violet', label: '紫罗兰', labelEn: 'Violet', swatch: ['#6d4fc4', '#a78bfa'] },
  { key: 'lavender', label: '薰衣草', labelEn: 'Lavender', swatch: ['#7a5fd0', '#c3b2f5'] },
  { key: 'plum', label: '绛紫', labelEn: 'Plum', swatch: ['#7b2d8e', '#c066cf'] },
  { key: 'magenta', label: '洋红', labelEn: 'Magenta', swatch: ['#c2189e', '#f06fd0'] },
  { key: 'rose', label: '玫红', labelEn: 'Rose', swatch: ['#c73a6e', '#f37fa8'] },
  { key: 'crimson', label: '绯红', labelEn: 'Crimson', swatch: ['#c02a35', '#ef6f6f'] },
  { key: 'wine', label: '酒红', labelEn: 'Wine', swatch: ['#7a1f3d', '#b85574'] },
  { key: 'coral', label: '珊瑚', labelEn: 'Coral', swatch: ['#e2543a', '#f7907a'] },
  { key: 'amber', label: '活力橙', labelEn: 'Amber', swatch: ['#d97a10', '#f7b955'] },
  { key: 'gold', label: '鎏金', labelEn: 'Gold', swatch: ['#b8860b', '#e8c25a'] },
  { key: 'linen', label: '亚麻', labelEn: 'Linen', swatch: ['#8a7a63', '#c2b39b'] },
  { key: 'mocha', label: '摩卡棕', labelEn: 'Mocha', swatch: ['#7d5226', '#b9854a'] },
  { key: 'graphite', label: '石墨', labelEn: 'Graphite', swatch: ['#3f4a57', '#7c8a99'] },
  { key: 'ink', label: '墨黑', labelEn: 'Ink', swatch: ['#1f2430', '#5a6275'] },
];

/** 紧凑卡片主题的版式。 */
export const PLAIN_STYLES = [
  { key: 'sheet', label: '圆角卡片', labelEn: 'Rounded cards', description: '默认：柔和阴影 + 大圆角' },
  { key: 'flat', label: '直角极简', labelEn: 'Flat minimal', description: '无阴影直角 + 细描边，打印友好' },
  { key: 'band', label: '通栏色带', labelEn: 'Full-bleed band', description: '标题卡通栏铺满，白底浅描边卡片' },
];

export const DEFAULT_PLAIN_ACCENT = 'green';
export const DEFAULT_PLAIN_STYLE = 'sheet';

const accentKeys = new Set(PLAIN_ACCENTS.map((item) => item.key));
const styleKeys = new Set(PLAIN_STYLES.map((item) => item.key));

/** 解析紧凑主题配置：非法/缺失的子项回退默认值。 */
export function normalizeThemeConfig(value) {
  const config = typeof value === 'string' ? safeJsonParse(value) : value;
  const accent = accentKeys.has(String(config?.accent || '').trim()) ? config.accent : DEFAULT_PLAIN_ACCENT;
  const style = styleKeys.has(String(config?.style || '').trim()) ? config.style : DEFAULT_PLAIN_STYLE;
  return { accent, style };
}

function safeJsonParse(text) {
  try { return JSON.parse(text); } catch { return null; }
}

const themeKeys = new Set(TRACE_THEMES.map((item) => item.key));

export function isTraceTheme(value) {
  return themeKeys.has(String(value || '').trim());
}

/** 非法或缺失的主题一律回退到默认主题。 */
export function normalizeTheme(value) {
  const key = String(value || '').trim();
  return themeKeys.has(key) ? key : DEFAULT_TRACE_THEME;
}
