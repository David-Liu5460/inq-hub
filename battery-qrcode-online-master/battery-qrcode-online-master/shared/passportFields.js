/**
 * 电池护照合规字段包（参照欧盟数据点指南 V4 的字段状态分类与四级可见性）。
 *
 * 四级可见性（ visibility ）：
 *   public       —— 公众扫码即可见（EU 电池护照强制公开的数据点）
 *   interested   —— 合法利益方（如回收商、研究者）经声明用途后可见
 *   notified     —— 公告机构 / 监管机构核查时可见
 *   restricted   —— 仅合法利益方按特定权限可见，不进入公开档案
 *
 * 字段状态（ status ）：
 *   mandatory    —— 强制公开的数据点
 *   conditional  —— 满足条件时才强制（按电池类别/容量触发）
 *   recommended  —— 推荐提供，非强制
 *
 * crossBorder（字段级出境标记）：
 *   true  —— 允许进入跨境传输（公开数据点），受 shared/dataTransfer.js 的授权规则约束
 *   false —— 仅境内/后台可见，任何授权都不能使其出境
 *
 * 重要：字段「可见性」只决定公开接口下发哪些字段，不改变 produce 主表结构；
 * 字段「状态」是合规提示，不是硬编码的合规结论，最终口径需按法规现行文本与产品类别核对。
 */

export const VISIBILITY = Object.freeze({
  PUBLIC: 'public',
  INTERESTED: 'interested',
  NOTIFIED: 'notified',
  RESTRICTED: 'restricted',
});

export const VISIBILITY_LEVELS = Object.freeze([VISIBILITY.PUBLIC, VISIBILITY.INTERESTED, VISIBILITY.NOTIFIED, VISIBILITY.RESTRICTED]);

export const FIELD_STATUS = Object.freeze({
  MANDATORY: 'mandatory',
  CONDITIONAL: 'conditional',
  RECOMMENDED: 'recommended',
});

/**
 * 字段包清单。key 对应 products 表/序列化后的产品字段名；
 * unit 为空表示文本或由值自带单位；source 记录口径来源，便于逐项核对法规原文。
 */
export const PASSPORT_FIELDS = Object.freeze([
  { key: 'productName', label: '产品名称', status: FIELD_STATUS.MANDATORY, visibility: VISIBILITY.PUBLIC, crossBorder: true, unit: '', source: 'DPP Identifiers' },
  { key: 'model', label: '型号', status: FIELD_STATUS.MANDATORY, visibility: VISIBILITY.PUBLIC, crossBorder: true, unit: '', source: 'DPP Identifiers' },
  { key: 'category', label: '电池类别', status: FIELD_STATUS.MANDATORY, visibility: VISIBILITY.PUBLIC, crossBorder: true, unit: '', source: 'DPP Identifiers' },
  { key: 'chemistry', label: '化学体系', status: FIELD_STATUS.MANDATORY, visibility: VISIBILITY.PUBLIC, crossBorder: true, unit: '', source: 'Battery chemistry' },
  { key: 'manufacturePlace', label: '制造地点', status: FIELD_STATUS.MANDATORY, visibility: VISIBILITY.PUBLIC, crossBorder: true, unit: '', source: 'Manufacturing' },
  { key: 'manufacturingDate', label: '制造日期', status: FIELD_STATUS.MANDATORY, visibility: VISIBILITY.PUBLIC, crossBorder: true, unit: '', source: 'Manufacturing' },
  { key: 'nominalVoltage', label: '标称电压', status: FIELD_STATUS.MANDATORY, visibility: VISIBILITY.PUBLIC, crossBorder: true, unit: 'V', source: 'Electrical specs' },
  { key: 'capacityMah', label: '额定容量', status: FIELD_STATUS.MANDATORY, visibility: VISIBILITY.PUBLIC, crossBorder: true, unit: 'mAh', source: 'Electrical specs' },
  { key: 'energyWh', label: '额定能量', status: FIELD_STATUS.MANDATORY, visibility: VISIBILITY.PUBLIC, crossBorder: true, unit: 'Wh', source: 'Electrical specs' },
  { key: 'weightG', label: '重量', status: FIELD_STATUS.MANDATORY, visibility: VISIBILITY.PUBLIC, crossBorder: true, unit: 'g', source: 'Physical specs' },
  { key: 'dimensions', label: '尺寸', status: FIELD_STATUS.MANDATORY, visibility: VISIBILITY.PUBLIC, crossBorder: true, unit: 'mm', source: 'Physical specs' },
  { key: 'cycleLife', label: '循环寿命', status: FIELD_STATUS.CONDITIONAL, visibility: VISIBILITY.PUBLIC, crossBorder: true, unit: '次', source: 'Performance / durability' },
  { key: 'hazardousSubstances', label: '有害物质', status: FIELD_STATUS.MANDATORY, visibility: VISIBILITY.PUBLIC, crossBorder: true, unit: '', source: 'Substances of concern' },
  { key: 'rawMaterials', label: '关键原材料', status: FIELD_STATUS.CONDITIONAL, visibility: VISIBILITY.PUBLIC, crossBorder: true, unit: '', source: 'Raw materials' },
  { key: 'recycledContent', label: '再生料比例', status: FIELD_STATUS.CONDITIONAL, visibility: VISIBILITY.PUBLIC, crossBorder: true, unit: '%', source: 'Recycled content' },
  { key: 'recycledMetals', label: '钴锂镍铅再生料比例', status: FIELD_STATUS.CONDITIONAL, visibility: VISIBILITY.PUBLIC, crossBorder: true, unit: '%', source: 'Recycled content (Art. 8)' },
  { key: 'carbonFootprintKgCo2e', label: '碳足迹', status: FIELD_STATUS.CONDITIONAL, visibility: VISIBILITY.PUBLIC, crossBorder: true, unit: 'kg CO₂e', source: 'Carbon footprint' },
  { key: 'carbonFootprintMethodology', label: '碳足迹核算方法学', status: FIELD_STATUS.CONDITIONAL, visibility: VISIBILITY.PUBLIC, crossBorder: true, unit: '', source: 'Carbon footprint' },
  { key: 'carbonFootprintDeclarationVersion', label: '碳足迹声明版本', status: FIELD_STATUS.RECOMMENDED, visibility: VISIBILITY.PUBLIC, crossBorder: true, unit: '', source: 'Carbon footprint' },
  { key: 'carbonFootprintDeclarationDate', label: '碳足迹声明日期', status: FIELD_STATUS.RECOMMENDED, visibility: VISIBILITY.PUBLIC, crossBorder: true, unit: '', source: 'Carbon footprint' },
  { key: 'certifications', label: '认证证书', status: FIELD_STATUS.RECOMMENDED, visibility: VISIBILITY.PUBLIC, crossBorder: true, unit: '', source: 'Compliance' },
  { key: 'wasteManagement', label: '废弃处置', status: FIELD_STATUS.MANDATORY, visibility: VISIBILITY.PUBLIC, crossBorder: true, unit: '', source: 'Waste management' },
  { key: 'productId', label: '产品唯一标识', status: FIELD_STATUS.MANDATORY, visibility: VISIBILITY.INTERESTED, crossBorder: false, unit: '', source: 'DPP Identifiers' },
  { key: 'batchNo', label: '生产批次', status: FIELD_STATUS.CONDITIONAL, visibility: VISIBILITY.INTERESTED, crossBorder: false, unit: '', source: 'Manufacturing' },
  { key: 'serialNo', label: '序列号', status: FIELD_STATUS.CONDITIONAL, visibility: VISIBILITY.INTERESTED, crossBorder: false, unit: '', source: 'Manufacturing' },
  { key: 'reportNo', label: '报告编号', status: FIELD_STATUS.RECOMMENDED, visibility: VISIBILITY.NOTIFIED, crossBorder: false, unit: '', source: 'Compliance' },
  { key: 'complianceStatement', label: '合规声明', status: FIELD_STATUS.RECOMMENDED, visibility: VISIBILITY.NOTIFIED, crossBorder: false, unit: '', source: 'Compliance' },
  { key: 'internalName', label: '内部命名', status: FIELD_STATUS.RECOMMENDED, visibility: VISIBILITY.RESTRICTED, crossBorder: false, unit: '', source: 'Internal only' },
  { key: 'notes', label: '内部备注', status: FIELD_STATUS.RECOMMENDED, visibility: VISIBILITY.RESTRICTED, crossBorder: false, unit: '', source: 'Internal only' },
]);

/** 可见性等级排序：public 最开放，restricted 最严格。数字越小越公开。 */
const VISIBILITY_RANK = {
  [VISIBILITY.PUBLIC]: 0,
  [VISIBILITY.INTERESTED]: 1,
  [VISIBILITY.NOTIFIED]: 2,
  [VISIBILITY.RESTRICTED]: 3,
};

/**
 * 请求方特权等级是否足以看到某字段。
 * rank 数字越大特权越高（public 0 最低，restricted 3 最高）；
 * 字段的 visibility 表示查看它的最低特权，请求方特权 >= 该等级才可访问。
 */
export function canView(requesterVisibility, fieldVisibility) {
  const requesterRank = VISIBILITY_RANK[requesterVisibility];
  const fieldRank = VISIBILITY_RANK[fieldVisibility];
  if (requesterRank === undefined || fieldRank === undefined) return false;
  return requesterRank >= fieldRank;
}

/**
 * 按请求方可见性过滤产品对象，只保留其有权看到的字段。
 * 用于公开接口下发前的最后一道字段级门禁：即便产品对象里带了内部字段，也不会泄露。
 */
export function filterProductByVisibility(product, requesterVisibility = VISIBILITY.PUBLIC) {
  if (!product || typeof product !== 'object') return {};
  const result = {};
  for (const field of PASSPORT_FIELDS) {
    if (!canView(requesterVisibility, field.visibility)) continue;
    const value = product[field.key];
    if (value !== undefined && value !== null && value !== '') result[field.key] = value;
  }
  return result;
}

/** 合规字段覆盖率：按状态分类统计已填写的强制/条件字段数，用于提示而非硬性合规结论。 */
export function fieldCoverage(product, statusFilter = FIELD_STATUS.MANDATORY) {
  const fields = PASSPORT_FIELDS.filter((field) => field.status === statusFilter);
  const filled = fields.filter((field) => {
    const value = product?.[field.key];
    // 数组型字段（有害物质、原材料等）为空数组视为未填写
    if (Array.isArray(value)) return value.length > 0;
    return value !== undefined && value !== null && value !== '';
  }).length;
  return { total: fields.length, filled, missing: fields.length - filled };
}

/** 护照字段 key 集合，供核验范围、出境授权等下游模块校验输入。 */
export const PASSPORT_FIELD_KEYS = Object.freeze(PASSPORT_FIELDS.map((field) => field.key));
