// 产品表单、附件上传与 Excel 模板共用的口径，避免前后端出现两套限制。
export const MAX_REPORT_ATTACHMENTS = 20;
// 产品图片：选填，最多 5 张，展示在公开档案
export const MAX_PRODUCT_IMAGES = 5;
export const MAX_PRODUCT_IMAGE_BYTES = 5 * 1024 * 1024;


export const CATEGORY_OPTIONS = [
  { value: '便携式电池 / Portable battery', label: '便携式电池 / Portable battery' },
  { value: '工业电池 / Industrial battery', label: '工业电池 / Industrial battery' },
  { value: '电动汽车电池 / Electric vehicle battery', label: '电动汽车电池 / Electric vehicle battery' },
  { value: '轻型交通工具电池 / LMT battery', label: '轻型交通工具电池 / LMT battery' },
  { value: '起动照明点火电池 / SLI battery', label: '起动照明点火电池 / SLI battery' },
  { value: '固定式电池储能系统 / Stationary battery energy storage', label: '固定式电池储能系统 / Stationary battery energy storage' },
];

/**
 * 内置电池类别的值是「中文 / English」双语写法。整串交给机器翻译会把英文部分再翻一遍
 * （英文页显示成「Portable battery/Portable battery」），所以译文要拆开处理：
 * 英文直接取英文部分，其它语言只翻译中文部分，再拼回英文部分。原文不是内置类别时返回 null。
 */
export function splitCategoryOption(text) {
  const value = String(text ?? '').trim();
  const option = CATEGORY_OPTIONS.find((item) => item.value === value);
  if (!option) return null;
  const separator = value.indexOf(' / ');
  return { zh: value.slice(0, separator), en: value.slice(separator + 3) };
}

/**
 * 内置类别里预置示例产品用到的这一类：各语言译法沿用示例页的人工整理译文（shared/demoSeedTranslations.js）。
 * 改这里时必须与示例产品的类别保持一致。
 */
export const CURATED_CATEGORY = '便携式电池 / Portable battery';

/**
 * 电池行业常用化学体系预设：覆盖正极 / 负极活性材料与主流体系写法。
 * 用于化学体系字段的快速选择，用户仍可自由输入化学方程式（含下标、上标、箭头）。
 */
export const CHEMISTRY_PRESETS = [
  // 锂离子：正极体系
  'LCO LiCoO₂ / C',
  'LFP LiFePO₄ / C',
  'LMO LiMn₂O₄ / C',
  'LNMO LiNi₀.₅Mn₁.₅O₄ / C',
  'NCM (111) LiNi₀.₃₃Mn₀.₃₃Co₀.₃₄O₂ / C',
  'NCM (523) LiNi₀.₅Mn₀.₃Co₀.₂O₂ / C',
  'NCM (622) LiNi₀.₆Mn₀.₂Co₀.₂O₂ / C',
  'NCM (811) LiNi₀.₈Mn₀.₁Co₀.₁O₂ / C',
  'NCA LiNi₀.₈Co₀.₁₅Al₀.₀₅O₂ / C',
  'LTO Li₄Ti₅O₁₂ / C',
  'Li-rich xLi₂MnO₃·(1−x)LiMO₂ / C',
  // 锂离子：掺混正极体系
  'NCM + LMO Li(NiCoMn)O₂ + LiMn₂O₄ / C',
  'LMFP + LMO LiMnₓFe₁₋ₓPO₄ + LiMn₂O₄ / C',
  // 锂离子：负极 / 金属锂体系
  'Si-C LiNi₀.₈Mn₀.₁Co₀.₁O₂ / Si-C',
  'SiO LiCoO₂ / SiO',
  'Li-S S / Li',
  'Li-metal Li / C',
  // 固态电池
  'Li-solid Li₂S-P₂S₅ / Li',
  'Li-solid Li₇La₃Zr₂O₁₂ / Li',
  'Li-solid Li₁.₃Al₀.₃Ti₁.₇(PO₄)₃ / Li',
  'Li-solid PEO / Li',
  // 钠 / 钾 / 镁 / 锌等离子体系
  'Na-ion NaₓMO₂ / hard carbon',
  'Na-ion Na₃V₂(PO₄)₃ / hard carbon',
  'Na-ion Na₂Fe₂(SO₄)₃ / hard carbon',
  'K-ion KₓMO₂ / hard carbon',
  'Mg-ion Mg / Mo₆S₈',
  'Zn-ion Zn / MnO₂',
  'Zn-air Zn / O₂',
  'Al-air Al / O₂',
  // 传统水系与液流体系
  'Pb-acid PbO₂ / Pb',
  'NiMH NiOOH / LaNi₅',
  'NiCd NiOOH / Cd',
  'Flow V²⁺/V³⁺ / VO₂⁺/VO²⁺',
];

/**
 * 电池行业常用化学式 / 化学方程式预设（有害物质、原材料、电解液组分等）。
 * 下标用 Unicode 字符（₀₁₂₃₄₅₆₇₈₉），上标电荷用 ᵃ⁺/⁻，保证公开页纯文本即可正确显示。
 */
export const CHEMICAL_FORMULA_PRESETS = [
  // 锂盐 / 钠盐 / 钾盐
  'LiPF₆', 'LiBF₄', 'LiFSI（双氟磺酰亚胺锂）', 'LiTFSI（双三氟甲磺酰亚胺锂）',
  'LiClO₄', 'LiAsF₆', 'Li₂CO₃', 'LiOH', 'LiPO₂F₂（二氟磷酸锂）', 'LiDFOB（二氟草酸硼酸锂）',
  'LiBOB（双草酸硼酸锂）', 'LiCF₃SO₃（三氟甲磺酸锂）', 'LiNO₃（硝酸锂）', 'Li₂SO₄', 'Li₂B₄O₇',
  'NaPF₆', 'NaFSI', 'NaTFSI', 'KPF₆', 'KFSI',
  // 碳酸酯 / 醚类溶剂
  'EC（碳酸乙烯酯 C₃H₄O₃）', 'DMC（碳酸二甲酯 C₃H₆O₃）', 'EMC（碳酸甲乙酯 C₄H₈O₃）',
  'DEC（碳酸二乙酯 C₅H₁₀O₃）', 'PC（碳酸丙烯酯 C₄H₆O₃）', 'FEC（氟代碳酸乙烯酯）',
  'VC（碳酸亚乙烯酯）', 'DOL（1,3-二氧戊环 C₃H₆O₂）', 'DME（乙二醇二甲醚 C₄H₁₀O₂）',
  'GBL（γ-丁内酯 C₄H₆O₂）', 'SL（环丁砜 C₄H₈O₂S）', 'AN（乙腈 CH₃CN）',
  // 功能添加剂
  'PS（1,3-丙烷磺内酯）', 'DTD（硫酸乙烯酯 C₂H₄O₄S）', 'MMDS（甲烷二磺酸亚甲酯）',
  'SN（琥珀腈）', 'Li₂CO₃（成膜添加剂）', 'H₂O（水分限量）',
  // 正极活性材料
  'LiCoO₂', 'LiFePO₄', 'LiMn₂O₄', 'LiNi₀.₈Co₀.₁Mn₀.₁O₂（NCM (811)）',
  'LiNi₀.₆Mn₀.₂Co₀.₂O₂（NCM (622)）', 'LiNi₀.₃₃Mn₀.₃₃Co₀.₃₄O₂（NCM (111)）',
  'LiNi₀.₈Co₀.₁₅Al₀.₀₅O₂（NCA）', 'LiNi₀.₅Mn₁.₅O₄（LNMO）', 'xLi₂MnO₃·(1−x)LiMO₂',
  'Li₂S-P₂S₅（硫化物固态电解质）', 'Li₇La₃Zr₂O₁₂（LLZO）', 'Li₁.₃Al₀.₃Ti₁.₇(PO₄)₃（LATP）',
  'Na₃V₂(PO₄)₃', 'Na₂Fe₂(SO₄)₃', 'NaₓMO₂', 'KₓMO₂', 'V₂O₅', 'Ag₂O', 'NiOOH', 'PbO₂',
  // 负极活性材料与碳材料
  'C₆（石墨）', 'SiO', 'Si', 'SnO₂', 'Nb₂O₅', 'MoS₂', 'Li₄Ti₅O₁₂', 'Mo₆S₈',
  'hard carbon（硬碳）', 'LaNi₅（储氢合金）', 'Zn', 'Mg', 'Cd', 'Pb',
  // 常见有害物质 / 重金属 / 气体
  'Hg', 'Cr⁶⁺', 'Ni', 'As', 'Sb₂O₃', 'Li', 'HF', 'H₂SO₄', 'H₃PO₄', 'NaOH', 'KOH',
  'Co', 'Mn', 'Cu', 'Fe', 'Al', 'Sb', 'Se', 'F⁻', 'Cl⁻', 'SO₂', 'CO', 'NO₂',
  'PF₅', 'POF₃', 'H₂S', 'CO₂', 'CH₄', 'C₂H₄', 'CdO', 'PbSO₄',
  // 粘结剂 / 导电剂 / 隔膜涂层
  'PVDF（聚偏氟乙烯 (C₂H₂F₂)ₙ）', 'SBR', 'CMC', 'PAA', 'NMP（N-甲基吡咯烷酮）',
  'SP（炭黑）', 'CNT（碳纳米管）', 'Graphene（石墨烯）', 'Al₂O₃（陶瓷涂层）', 'PP', 'PE',
  // 化学方程式写法示例（充放电 / 电解液分解）
  'LiCoO₂ ⇌ Li₁₋ₓCoO₂ + xLi⁺ + xe⁻',
  'LiFePO₄ ⇌ FePO₄ + Li⁺ + e⁻',
  '6C + xLi⁺ + xe⁻ ⇌ LiₓC₆',
  'LiNi₀.₈Co₀.₁Mn₀.₁O₂ ⇌ Li₁₋ₓNi₀.₈Co₀.₁Mn₀.₁O₂ + xLi⁺ + xe⁻',
  'Li₄Ti₅O₁₂ + 3Li⁺ + 3e⁻ ⇌ Li₇Ti₅O₁₂',
  'Si + xLi⁺ + xe⁻ ⇌ LiₓSi',
  'Na₃V₂(PO₄)₃ + 2Na⁺ + 2e⁻ ⇌ Na₅V₂(PO₄)₃',
  'PbO₂ + Pb + 2H₂SO₄ ⇌ 2PbSO₄ + 2H₂O',
  'NiOOH + MH ⇌ Ni(OH)₂ + M',
  'LiPF₆ + H₂O → LiF + POF₃ + 2HF',
];

/**
 * 化学式输入辅助：把普通数字按电池行业写法自动转成 Unicode 下标。
 * - 元素/基团后的数字转下标：LiFePO4 → LiFePO₄、Ca(OH)2 → Ca(OH)₂
 * - 系数保留普通数字：2LiFePO4 → 2LiFePO₄（开头的 2 是计量系数）
 * - 电荷写法转上标：Cr6+ → Cr⁶⁺、Fe3+ → Fe³⁺
 * - 已是下标/上标的字符保持不变，重复调用幂等
 */
const SUBSCRIPT_DIGITS = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉' };
const SUPERSCRIPT_DIGITS = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
const DIGIT_FROM_SUPERSCRIPT = Object.fromEntries(Object.entries(SUPERSCRIPT_DIGITS).map(([digit, char]) => [char, digit]));
const DIGIT_FROM_SUBSCRIPT = Object.fromEntries(Object.entries(SUBSCRIPT_DIGITS).map(([digit, char]) => [char, digit]));

export function toChemicalNotation(value) {
  if (value == null) return value;
  const source = String(value);
  let result = '';
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (!/[0-9]/.test(char)) { result += char; continue; }
    const previous = source[index - 1];
    const next = source[index + 1];
    const afterNext = source[index + 2];
    // 数字紧跟 +/- 且位于词尾或分隔符前，视为电荷（Fe3+、Cr6+）。
    if ((next === '+' || next === '-') && (!afterNext || /[\s()（）\]】\[【⇌→↔,，;；：:]/.test(afterNext))) {
      result += SUPERSCRIPT_DIGITS[char] + (next === '+' ? '⁺' : '⁻');
      index += 1;
    } else if (previous && /[A-Za-z)\]）₀-₉.]/.test(previous)) {
      result += SUBSCRIPT_DIGITS[char];
    } else {
      // 行首/空格/运算符后的数字是计量系数或条件数值，保持普通数字。
      result += char;
    }
  }
  return result;
}

/** 预设匹配用的归一化 key：下标/上标与电荷还原为普通写法，并忽略括号空格，输入 NCM811 可命中 NCM (811)。 */
export function chemicalSearchKey(value) {
  return String(value ?? '')
    .replace(/[₀-₉⁰¹²³⁴⁵⁶⁷⁸⁹]/g, (char) => DIGIT_FROM_SUBSCRIPT[char] || DIGIT_FROM_SUPERSCRIPT[char] || char)
    .replace(/[⁺⁻₋]/g, (char) => (char === '⁺' ? '+' : '-'))
    .replace(/[\s()（）]/g, '')
    .toLowerCase();
}

// 附件类型只区分「检测报告」与「证书」两种，具体名称写在展示名称里
export const ATTACHMENT_TYPES = [
  { value: 'report', label: '检测报告' },
  { value: 'certificate', label: '证书' },
];

export const ATTACHMENT_TYPE_VALUES = new Set(ATTACHMENT_TYPES.map((item) => item.value));

export const ATTACHMENT_TYPE_LABELS = Object.fromEntries(ATTACHMENT_TYPES.map((item) => [item.value, item.label]));

/**
 * 符合性声明（DOC）文件：产品表单里有单独的上传入口，可上传图片或 PDF，
 * 公开页在「合规声明」里平铺展示。不进检测报告 / 证书的清单与类型选项，数量单独计算。
 */
export const DOC_REPORT_TYPE = 'doc';
/** 每个产品的符合性声明（DOC）文件上限：1~2 份即可（声明函 + 可能的附件页）。 */
export const MAX_DOC_ATTACHMENTS = 2;
export const isDocAttachment = (item) => Boolean(item) && (item.reportType === DOC_REPORT_TYPE || item.report_type === DOC_REPORT_TYPE);

/**
 * 标准证书报告清单：出口电池常见的 16 项，供用户在产品附件里核对是否齐全。
 * 非强制上传，也不限制只能传这些——清单外的报告和证书 standardType 为空。
 */
export const STANDARD_CERTIFICATES = [
  { value: 'ec62133-cert', name: 'EC 62133 电池证书', nameEn: 'EC 62133 Battery Certificate', reportType: 'certificate' },
  { value: 'iec62133-report', name: 'IEC 62133 测试报告', nameEn: 'IEC 62133 Test Report', reportType: 'report' },
  { value: 'un383-summary', name: 'UN38.3 试验概要', nameEn: 'UN38.3 Test Summary', reportType: 'report' },
  { value: 'un383-report', name: 'UN38.3 测试报告', nameEn: 'UN38.3 Test Report', reportType: 'report' },
  { value: 'msds', name: 'MSDS 报告', nameEn: 'MSDS Report', reportType: 'report' },
  { value: 'rohs-report', name: 'RoHS 测试报告', nameEn: 'RoHS Test Report', reportType: 'report' },
  { value: 'rohs-cert', name: 'RoHS 证书', nameEn: 'RoHS Certificate', reportType: 'certificate' },
  { value: 'reach-svhc', name: 'REACH (SVHC) 报告', nameEn: 'REACH (SVHC) Report', reportType: 'report' },
  { value: 'reach-annex17', name: 'REACH Annex XVII', nameEn: 'REACH Annex XVII Report', reportType: 'report' },
  { value: 'drop-test', name: '跌落测试报告', nameEn: 'Drop Test Report', reportType: 'report' },
  { value: 'stacking-test', name: '堆码测试报告', nameEn: 'Stacking Test Report', reportType: 'report' },
  { value: 'sea-transport', name: '海运测试报告', nameEn: 'Maritime Transport Test Report', reportType: 'report' },
  { value: 'air-transport', name: '空运测试报告', nameEn: 'Air Transport Test Report', reportType: 'report' },
  { value: 'battery-directive', name: '电池指令测试报告', nameEn: 'Battery Directive Test Report', reportType: 'report' },
  { value: 'eu-2023-1542', name: '(EU) 2023/1542 报告', nameEn: '(EU) 2023/1542 Report', reportType: 'report' },
  { value: 'datasheet', name: '产品规格书', nameEn: 'Product Datasheet', reportType: 'report' },
];
const STANDARD_CERTIFICATE_VALUES = new Set(STANDARD_CERTIFICATES.map((item) => item.value));
/** 校验清单项标识：非法值或清单外附件返回 null。 */
export const cleanStandardCertificate = (value) => (STANDARD_CERTIFICATE_VALUES.has(value) ? value : null);
/** 清单项下拉选项（编辑附件时指定 / 更换所属清单项）。 */
export const STANDARD_CERTIFICATE_OPTIONS = STANDARD_CERTIFICATES.map((item) => ({ value: item.value, label: item.name }));

/**
 * 附件展示名称默认值：留空取文件名；批量上传时逐份取各自文件名（单份可用自定义名称覆盖）。
 */
export function resolveAttachmentDisplayName(customName, fileName, isBatch) {
  const custom = String(customName || '').trim();
  if (!custom) return fileName;
  if (isBatch) return fileName;
  return custom;
}

/**
 * 公开页附件展示名称：英文环境优先英文名，其次回退中文展示名。
 */
export function resolveAttachmentTitle(item, language) {
  const source = item || {};
  const name = language === 'en' ? (source.displayNameEn || source.displayName) : source.displayName;
  return String(name || '').trim();
}

/**
 * 产品表单字段中文名：用于多人编辑冲突提示与修订历史，避免直接展示英文字段名。
 */
export const PRODUCT_FIELD_LABELS = {
  productName: '产品名称', productNameEn: '产品名称（英文）', model: '产品型号', batchNo: '生产批次',
  customerOrderNo: '客户单号', serialNo: '序列号', category: '电池类别', productType: '产品类型',
  chemistry: '化学体系', manufacturingDate: '生产日期', manufacturePlace: '生产地点', version: '版本号',
  weightG: '重量', nominalVoltage: '标称电压', capacityMah: '额定容量', energyWh: '额定能量',
  dimensions: '尺寸', inpNo: '法规编号', reportNo: '检测报告号', cycleLife: '循环寿命',
  chargeCurrent: '充电电流', dischargeCurrent: '放电电流', maxChargeCurrent: '最大充电电流',
  maxDischargeCurrent: '最大放电电流', chargeCutoffVoltage: '充电截止电压', dischargeCutoffVoltage: '放电截止电压',
  chargeTemp: '充电温度', dischargeTemp: '放电温度',
  storageTemp: '储存温度', thicknessExpansion: '厚度膨胀', customSpecifications: '自定义规格',
  carbonFootprintKgCo2e: '碳足迹', carbonFootprintNote: '碳足迹说明', hazardousSubstances: '有害物质（除镉铅汞外）',
  otherHazardousSubstances: '有害物质（除铅镉汞以外）',
  extinguishingAgents: '适用灭火剂', rawMaterials: '原材料', recycledContent: '再生料占比',
  certifications: '认证', safetyWarnings: '安全警示', wasteManagement: '废弃物管理',
  environmentalImpact: '环境信息', complianceStatement: '符合性声明', notes: '备注',
  overview: '信息总览', translations: '多语言内容', images: '产品图片', sectionIcons: '板块图标',
  inheritedFields: '安全与合规引用方式',
  brandMode: '品牌显示', brandCustom: '自定义品牌',
};

/**
 * 产品级品牌显示方式：公开页「制造商」信息里的品牌一项。
 * company = 沿用企业资料里的品牌（默认）；custom = 本产品自定义品牌（下游客户想露出自己的品牌）；hidden = 不显示品牌。
 */
export const BRAND_MODES = [
  { value: 'company', label: '使用企业品牌' },
  { value: 'custom', label: '自定义品牌' },
  { value: 'hidden', label: '不显示品牌' },
];
export const BRAND_MODE_VALUES = BRAND_MODES.map((item) => item.value);
/** 品牌显示方式的默认值：未设置（历史数据）时按沿用企业品牌处理。 */
export const DEFAULT_BRAND_MODE = 'company';
/** 自定义品牌名称最大长度。 */
export const MAX_BRAND_CUSTOM_LENGTH = 60;
