// 公开档案（产品追溯页）可自定义展示顺序的模块清单。
// 企业级配置，作用于该企业全部已发布产品，不重新发布即实时生效；
// 两套主题（经典文档版式、紧凑卡片）共用这一套逻辑模块 key，各自保留内部版式与独有子块。

export const PUBLIC_SECTIONS = [
  { key: 'overview', label: '信息总览', labelEn: 'Overview' },
  { key: 'manufacturer', label: '制造商', labelEn: 'Manufacturer' },
  { key: 'identity', label: '电池识别', labelEn: 'Battery identification' },
  { key: 'specifications', label: '规格参数', labelEn: 'Specifications' },
  { key: 'materials', label: '材料与化学组成', labelEn: 'Materials & chemical composition' },
  { key: 'environment', label: '环境信息', labelEn: 'Environmental information' },
  { key: 'safety', label: '安全与合规', labelEn: 'Safety & compliance' },
  { key: 'reports', label: '检测报告与文件', labelEn: 'Test reports & documents' },
];

export const DEFAULT_SECTION_ORDER = PUBLIC_SECTIONS.map((item) => item.key);
const sectionKeys = new Set(DEFAULT_SECTION_ORDER);

/**
 * 规范化模块顺序：过滤非法 key、去重、按默认顺序补齐缺失模块。
 * 保证任何配置（空值、旧数据、手工改坏）都恰好包含全部模块且不重复，
 * 否则公开页可能漏渲染某个板块。
 */
export function normalizeSectionOrder(value) {
  const input = Array.isArray(value) ? value : [];
  const seen = new Set();
  const ordered = [];
  for (const raw of input) {
    const key = String(raw || '').trim();
    if (sectionKeys.has(key) && !seen.has(key)) {
      seen.add(key);
      ordered.push(key);
    }
  }
  for (const key of DEFAULT_SECTION_ORDER) {
    if (!seen.has(key)) ordered.push(key);
  }
  return ordered;
}
