// 内置图标库：合规标志与安全回收符号使用法规统一标识（图片存放在七牛，见 shared/iconAssets.js）；
// 「信息板块」标题图标和「电池通用」符号是自绘线稿（sectionIconArt.jsx），没有官方图稿的用这类。
// 图标只在富文本里以图片形式插入，不再作为产品字段单独存储。

import { resolveSystemIcon, SYSTEM_ICON_ALIAS, SYSTEM_ICON_KEYS } from '../../../shared/iconAssets.js';

/** 可选择的图标分组（顺序即选择器里的展示顺序）。 */
export const ICON_GROUPS = [
  {
    key: 'info',
    label: '信息板块',
    items: [
      { key: 'factory', label: '制造商', art: 'factory' },
      { key: 'hazard', label: '有害物质', art: 'hazard' },
      { key: 'materials', label: '关键原材料', art: 'materials' },
      { key: 'extinguisher', label: '灭火剂（灭火器 ISO 7010 F001）' },
    ],
  },
  {
    key: 'compliance',
    label: '合规标志（黑白）',
    items: [
      { key: 'ce', label: 'CE 标志' },
      { key: 'ukca', label: 'UKCA 标志' },
      { key: 'rohs', label: 'RoHS 合规' },
      { key: 'cb', label: 'CB 体系' },
      { key: 'reach', label: 'REACH 合规' },
      { key: 'ul', label: 'UL 认证' },
      { key: 'un383', label: 'UN38.3 运输' },
      { key: 'iec62133', label: 'IEC 62133' },
      { key: 'kc', label: 'KC 认证' },
      { key: 'pse', label: 'PSE 认证' },
      // 以下没有官方统一图稿，用自绘的黑色实心图标代表
      { key: 'eu-battery', label: 'EU 2023/1542 欧盟电池法规', art: 'eu-battery' },
      { key: 'gb', label: 'GB 国标（GB 31241 等）', art: 'gb' },
      { key: 'msds', label: 'MSDS 化学品安全技术说明书', art: 'msds' },
    ],
  },
  {
    key: 'compliance-color',
    label: '认证标志（彩色）',
    items: [
      { key: 'ccc', label: 'CCC 中国强制性产品认证' },
      { key: 'cnas', label: 'CNAS 中国合格评定国家认可委员会' },
      { key: 'ma', label: 'MA 计量器具型式批准' },
      { key: 'ilac-mra', label: 'ILAC-MRA 国际实验室认可互认' },
      { key: 'cpc', label: 'CPC 儿童产品认证证书' },
      { key: 'iso', label: 'ISO 国际标准化组织' },
      { key: 'fcc', label: 'FCC 美国联邦通信委员会' },
      { key: 'ul-color', label: 'UL 认证（彩色）' },
      { key: 'ce-color', label: 'CE 标志（彩色）' },
      { key: 'cb-color', label: 'CB 体系（彩色）' },
      { key: 'reach-color', label: 'REACH 合规（彩色）' },
      { key: 'rohs-color', label: 'RoHS 合规（彩色）' },
      { key: 'weee-color', label: 'WEEE 废弃电气电子设备（彩色）' },
      { key: 'un383-color', label: 'UN38.3 运输（彩色）' },
      { key: 'saa', label: 'SAA 澳大利亚标准认证' },
      { key: 'gs', label: 'GS 德国安全认证' },
      { key: 'en71', label: 'EN71 欧盟玩具安全标准' },
      { key: 'sgs', label: 'SGS 通标标准技术服务' },
      { key: 'bluetooth', label: 'Bluetooth 蓝牙认证' },
    ],
  },
  {
    key: 'safety',
    label: '安全与回收',
    items: [
      { key: 'weee', label: '带叉带轮垃圾桶（单独收集）' },
      { key: 'contains-lead', label: '含铅（带叉垃圾桶 + Pb）' },
      { key: 'keep-out-of-reach', label: '儿童不可触及' },
      { key: 'separate-collection', label: '单独收集（电池）' },
      { key: 'separate-collection-bar', label: '单独收集（黑色指示条）' },
      { key: 'battery-collection', label: '电池回收箱' },
      { key: 'no-fire', label: '禁止明火（ISO 7010 P003）' },
      { key: 'recycle', label: '循环利用（莫比乌斯环）' },
      { key: 'warning', label: '警告（ISO 7010 W001）' },
      { key: 'caution', label: '注意（ISO 7000-0434B）' },
    ],
  },
  {
    key: 'battery',
    label: '电池通用（自绘）',
    items: [
      // 存放环境
      { key: 'keep-dry', label: '保持干燥 / 防潮', art: 'keep-dry' },
      { key: 'keep-cool', label: '放置在阴凉处', art: 'keep-cool' },
      { key: 'no-sun', label: '避免阳光直射', art: 'no-sun', forbidden: true },
      { key: 'no-water', label: '禁止浸水', art: 'no-water', forbidden: true },
      { key: 'this-way-up', label: '向上放置', art: 'this-way-up' },
      // 使用与拆装
      { key: 'no-disassemble', label: '禁止拆卸', art: 'no-disassemble', forbidden: true },
      { key: 'no-crush', label: '禁止挤压 / 刺穿', art: 'no-crush', forbidden: true },
      { key: 'no-drop', label: '禁止跌落 / 剧烈冲击', art: 'no-drop', forbidden: true },
      { key: 'no-charge', label: '禁止充电（不可充电电池）', art: 'no-charge', forbidden: true },
      { key: 'use-specified-charger', label: '使用指定充电器', art: 'use-specified-charger' },
      { key: 'no-short', label: '禁止短路', art: 'no-short', forbidden: true },
      { key: 'no-metal-contact', label: '禁止金属物接触端子', art: 'no-metal-contact', forbidden: true },
      { key: 'no-mix-metal', label: '禁止与金属物混放', art: 'no-mix-metal', forbidden: true },
      { key: 'observe-polarity', label: '注意正负极', art: 'observe-polarity' },
      { key: 'read-manual', label: '使用前阅读说明书', art: 'read-manual' },
      // 警示与回收
      { key: 'electrical', label: '电击危险', art: 'electrical' },
      { key: 'fire-heat-warning', label: '高温警告', art: 'fire-heat-warning' },
      { key: 'lead-free', label: '无铅 Pb-free', art: 'lead-free' },
      { key: 'battery-recycle', label: '废旧电池交回回收点', art: 'battery-recycle' },
    ],
  },
];

/** 旧 key 的中文名称：映射到合规符号后，提示文字仍沿用旧叫法。 */
const LEGACY_LABELS = {
  'ce-box': 'CE 标志（方框）', 'ce-circle': 'CE 标志（圆形）', 'rohs-leaf': 'RoHS 合规（叶片）',
  'no-wheeled-bin': '带叉带轮垃圾桶', 'no-general-waste': '禁止随生活垃圾丢弃', 'no-waste-bin': '禁止丢入垃圾桶', 'no-bin-prohibited': '禁止丢入垃圾桶',
  'no-littering': '禁止乱扔垃圾', 'no-bin-open': '禁止投入垃圾桶', 'no-dumping': '禁止倾倒', 'heavy-metal': '含重金属',
  'recycle-resin': '循环标（树脂识别码）', 'recycle-arrows': '循环标（双箭头）', 'recycle-globe': '循环标（全球回收）', 'recycle-bin': '回收垃圾桶',
  'no-recycle-bin': '禁止投入回收桶', 'no-fire-double': '远离火源', 'no-open-flame': '禁止明火',
};

const index = new Map();
for (const group of ICON_GROUPS) {
  for (const item of group.items) index.set(item.key, { ...item, group: group.key });
}
// 旧 key 映射到新的合规符号：存量数据不改，渲染时自动显示对应的新图标
for (const [legacyKey, key] of Object.entries(SYSTEM_ICON_ALIAS)) {
  const target = index.get(key);
  if (target && !index.has(legacyKey)) index.set(legacyKey, { ...target, key: legacyKey, label: LEGACY_LABELS[legacyKey] || target.label });
}
// 兜底：合规符号清单里有而分组漏登记的 key 也要能渲染
for (const key of SYSTEM_ICON_KEYS) {
  if (!index.has(key)) index.set(key, { key, label: key, group: 'compliance' });
}

export function findIcon(key) {
  return index.get(String(key || '').trim()) || null;
}

/** 该图标是否使用七牛上的合规符号图片。 */
export const isSystemIcon = (key) => Boolean(resolveSystemIcon(key));
