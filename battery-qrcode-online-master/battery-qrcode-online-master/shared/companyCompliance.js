import { sectionHasContent } from './sectionContent.js';

/**
 * 企业级「安全与合规」统一配置。
 * 产品默认引用企业配置（全企业共用一份内容、只翻译一次、改一次全部产品生效）；
 * 需要产品专属内容时，在产品表单里对单个板块点「单独配置」才改为产品自己的内容。
 */
export const COMPLIANCE_FIELDS = Object.freeze([
  'safetyWarnings', 'wasteManagement', 'environmentalImpact', 'carbonFootprintNote', 'complianceStatement',
]);

export const COMPLIANCE_FIELD_LABELS = Object.freeze({
  safetyWarnings: '安全警告',
  wasteManagement: '废旧电池预防与管理',
  environmentalImpact: '有害物质的环境与健康影响',
  carbonFootprintNote: '碳足迹核算说明',
  complianceStatement: '符合性声明',
});

const complianceFieldSet = new Set(COMPLIANCE_FIELDS);

/** 产品引用企业配置的板块列表：接受数组或其 JSON 文本，只保留合法板块并按固定顺序返回。 */
export function parseInheritedFields(value) {
  let list = value;
  if (typeof list === 'string') {
    try { list = JSON.parse(list); } catch { return []; }
  }
  if (!Array.isArray(list)) return [];
  return COMPLIANCE_FIELDS.filter((field) => list.includes(field));
}

/** 新建产品的默认值：全部板块引用企业统一配置。 */
export const defaultInheritedFields = () => [...COMPLIANCE_FIELDS];

/**
 * 系统默认文案（不是企业自己填的）：新建产品时自动带出的默认值，以及更早一版示例模板的富文本
 * （后来成了很多产品的默认内容）。存量产品里内容仍是这些默认文案的板块，升级时按「未自定义」处理，
 * 改为默认引用企业配置。
 */
export const LEGACY_SYSTEM_DEFAULT_TEXT = Object.freeze({
  safetyWarnings: '远离高温、火源与阳光直射。不得拆卸、挤压、刺穿、短路或焚烧电池。如电池鼓胀、漏液、损坏或异常发热，请立即停止使用。',
  // 第二种是早期版本（标点不同）
  wasteManagement: [
    '不得将废旧电池与生活垃圾混合处置。请按照当地法规，通过指定收集点或授权回收设施单独回收。长期存放时保持约 50% 电量，置于阴凉干燥处。处置前使用绝缘胶带覆盖裸露端子，避免短路、挤压、刺穿和高温。',
    '不得将废旧电池与生活垃圾混合处置。请按照当地法规，通过指定收集点或授权回收设施单独回收。长期存放时保持约 50% 电量，置于阴凉干燥处；处置前使用绝缘胶带覆盖裸露端子，避免短路、挤压、刺穿和高温。',
    // 更早一版示例模板的「废旧电池预防与管理」富文本
    '基于欧盟电池法规（EU 2023/1542）1. 防止电池的早期浪费只使用原装的配套充电器充电；避免过度充电、过热和极端寒冷。将电池从未使用的设备中取出，存放在阴凉干燥的地方，远离金属物品。选择经认证的耐用电池，以减少频繁更换。2. 废旧电池处理规则印有交叉式轮式垃圾桶标志的电池不得扔进生活垃圾桶。免费退回旧电池:当地电子商店、超市、社区回收容器或官方废物站。无需购买新产品进行配送。3. 安全提示用绝缘胶带密封肿胀或漏液的电池端子。切勿手动拆卸电池，以避免泄漏和火灾风险。4. 环保提醒适当回收利用锂、钴等原材料，防止重金属污染土壤和水源。正确的电池分类是您的环保责任。',
  ],
  environmentalImpact: '电池中的化学物质在不当处理时可能对人体健康与环境造成风险。正确收集和回收有助于防止环境污染、降低安全风险，并回收有价值的材料。',
  complianceStatement: '特此声明，本产品符合欧盟电池法规 Regulation (EU) 2023/1542 及其他适用法规与协调标准的要求。',
});

const plainText = (value) => String(value ?? '').replace(/<[^>]*>/g, '').replace(/&(?:nbsp|#160);/gi, ' ').replace(/\s+/g, '');

/**
 * 板块内容是否仍是系统默认文案（不是企业自己填的）：逐项 / 自由编排两种历史形态都算。
 * 只比较文字，企业在默认文案里插入过图片的也算默认（文字没改）。碳足迹核算说明没有默认值，恒为 false。
 * @param {object|string|null} raw 板块负载
 */
export function isLegacySystemDefaultSection(field, raw) {
  const expected = LEGACY_SYSTEM_DEFAULT_TEXT[field];
  if (!expected || raw == null || raw === '') return false;
  let section = raw;
  if (typeof section === 'string') {
    try { section = JSON.parse(section); } catch { return false; }
  }
  if (!section || typeof section !== 'object') return false;
  // 逐项模式只看条目（备用富文本是同一内容的副本，不能重复计入）；自由编排看正文与轮播文案
  const items = section.items || [];
  const texts = items.length ? items.map((item) => (typeof item === 'string' ? item : item?.text)) : [section.html, ...(section.texts || [])];
  const plain = texts.map(plainText).join('');
  return [expected].flat().some((text) => plain === plainText(text));
}

/** 去掉引用企业配置的板块后的可翻译字段：这些板块由企业配置统一翻译，不在每个产品里重复翻译。 */
export function omitInheritedFields(source, inheritedFields) {
  const result = { ...(source || {}) };
  for (const field of parseInheritedFields(inheritedFields)) delete result[field];
  return result;
}

/**
 * 公开页取值：把产品里引用企业配置的板块，内容和各语言译文换成企业配置的。
 * 企业配置里该板块没有内容时保留产品自己的内容（兜底），此时公开页表现与未引用一致。
 * 不修改入参，返回新对象。
 * @param {object} product 已序列化的产品（含 translations 与 inheritedFields）
 * @param {object|null} compliance 已序列化的企业配置（含 translations）
 */
export function applyCompanyCompliance(product, compliance) {
  const inherited = parseInheritedFields(product?.inheritedFields);
  if (!inherited.length || !compliance) return product;
  const next = { ...product };
  let translations = { ...(product.translations || {}) };
  for (const field of inherited) {
    if (!sectionHasContent(compliance[field])) continue;
    next[field] = compliance[field];
    translations = Object.fromEntries(Object.entries(translations).map(([language, fields]) => {
      const entries = { ...(fields || {}) };
      const translated = compliance.translations?.[language]?.[field];
      // 企业配置里没有该语言译文时清掉产品自己的旧译文，让公开页按「英文 → 中文」正常回退
      if (sectionHasContent(translated)) entries[field] = translated; else delete entries[field];
      return [language, entries];
    }));
  }
  next.translations = translations;
  return next;
}
