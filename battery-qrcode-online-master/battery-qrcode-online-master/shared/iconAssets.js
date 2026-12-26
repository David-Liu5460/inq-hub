// 内置合规符号（系统级图标）：图片存放在七牛 CDN，前端页面、标签设计器、富文本统一引用。
// 图标来源：按法规统一标识的截图裁剪（生成脚本 scripts/system-icons/build.mjs，源文件 shared/system-icons/）。
// 黑白符号（-color 后缀以外的认证 / 安全符号）由截图矢量化，黑色图案、透明底；
// 彩色认证标志保留原色、白底转透明，同一标志黑白 / 彩色两套并存（如 ce 与 ce-color）。
// 改动图标图案时：重新生成并上传到新版本目录，再改 SYSTEM_ICON_VERSION，避免 CDN 缓存旧图。

const SYSTEM_ICON_CDN = 'https://cdn.topfar-battery.com';
const SYSTEM_ICON_VERSION = 'v2';
const SYSTEM_ICON_PREFIX = `${SYSTEM_ICON_CDN}/battery-qrcode/system-icons/${SYSTEM_ICON_VERSION}`;

/** 全部内置合规符号 key；文件名即 key.png。 */
export const SYSTEM_ICON_KEYS = Object.freeze([
  // 认证标志（黑白）
  'ce', 'ukca', 'rohs', 'cb', 'reach', 'ul', 'un383', 'iec62133', 'kc', 'pse',
  // 安全、回收与警示（黑白）
  'weee', 'contains-lead', 'keep-out-of-reach', 'separate-collection', 'separate-collection-bar', 'battery-collection',
  'no-fire', 'recycle', 'warning', 'caution', 'extinguisher',
  // 认证标志（彩色）
  'ilac-mra', 'cnas', 'ma', 'iso', 'fcc', 'ccc', 'saa', 'sgs', 'cpc', 'bluetooth', 'gs', 'en71',
  'ce-color', 'cb-color', 'reach-color', 'ul-color', 'un383-color', 'rohs-color', 'weee-color',
]);

/**
 * 旧版自绘图标 key → 现在的合规符号。存量产品里引用的旧 key 不需要逐条修改，
 * 渲染时自动显示对应的新图标。
 */
export const SYSTEM_ICON_ALIAS = Object.freeze({
  'ce-box': 'ce', 'ce-circle': 'ce', 'rohs-leaf': 'rohs',
  'no-wheeled-bin': 'weee', 'no-general-waste': 'weee', 'no-waste-bin': 'weee', 'no-bin-prohibited': 'weee',
  'no-littering': 'weee', 'no-bin-open': 'weee', 'no-dumping': 'weee', 'heavy-metal': 'weee',
  'recycle-resin': 'recycle', 'recycle-arrows': 'recycle', 'recycle-globe': 'recycle', 'recycle-bin': 'recycle', 'no-recycle-bin': 'recycle',
  'no-fire-double': 'no-fire', 'no-open-flame': 'no-fire',
});

const iconSet = new Set(SYSTEM_ICON_KEYS);

/** 图标 key 对应的内置合规符号 key；不是合规符号时返回空字符串。 */
export function resolveSystemIcon(key) {
  const name = String(key || '').trim();
  if (iconSet.has(name)) return name;
  const alias = SYSTEM_ICON_ALIAS[name];
  return iconSet.has(alias) ? alias : '';
}

/** 内置合规符号的 CDN 地址。 */
export function systemIconUrl(key) {
  const name = resolveSystemIcon(key);
  return name ? `${SYSTEM_ICON_PREFIX}/${name}.png` : '';
}
