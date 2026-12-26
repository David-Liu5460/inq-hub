// 标签排版的共享模型：前后端共用，不依赖浏览器环境。
// 画布坐标统一用 px（96dpi），打印尺寸用 mm：px = mm × 96 / 25.4。

import { resolveProductField } from './localizedProduct.js';

export const PX_PER_MM = 96 / 25.4;
export const toPx = (mm) => Math.round(Number(mm) * PX_PER_MM * 100) / 100;

export const LIMITS = { minMm: 10, maxMm: 300, maxElements: 200, maxTemplates: 30, maxSrcLength: 600000, maxSerials: 5000, pdfPagesPerFile: 1000 };

/**
 * 印得出来的最小尺寸：再小热转印就扫不出、看不清，编辑器里拖不小，保存时也会兜底放大。
 * 二维码本体不小于 9mm；合规符号图形本身不小于 6mm（按符号宽高比反算最小框，如 CE 约 9mm 宽）。
 * 文字没有下限：字号由用户自己决定，只要大于 0。
 */
export const MIN_QR_MM = 9;
export const MIN_SYMBOL_MM = 6;

/**
 * 元素宽高的下限（px）；没有下限返回 null。
 * @returns {{width:number,height:number}|null}
 */
export function minSizeOf(element) {
  if (!element) return null;
  if (element.type === 'qrcode') return { width: toPx(MIN_QR_MM), height: toPx(MIN_QR_MM) };
  // symbol 是内置合规符号的标识；上传的图片不受限
  if (element.type === 'image' && element.symbol && element.width > 0 && element.height > 0) {
    const ratio = element.width / element.height;
    return ratio >= 1
      ? { width: toPx(MIN_SYMBOL_MM * ratio), height: toPx(MIN_SYMBOL_MM) }
      : { width: toPx(MIN_SYMBOL_MM), height: toPx(MIN_SYMBOL_MM / ratio) };
  }
  return null;
}

/** 宽高不小于下限；用于保存前兜底与表单最小值。 */
export function clampToMin(element) {
  const min = minSizeOf(element);
  if (!min) return element;
  return { ...element, width: Math.max(element.width, min.width), height: Math.max(element.height, min.height) };
}

export const SIZE_PRESETS = [
  { label: '60 × 35 mm', width: 60, height: 35 },
  { label: '60 × 45 mm', width: 60, height: 45 },
  { label: '50 × 30 mm', width: 50, height: 30 },
  { label: '40 × 30 mm', width: 40, height: 30 },
  { label: '70 × 50 mm', width: 70, height: 50 },
  { label: '100 × 70 mm', width: 100, height: 70 },
  { label: '50 × 50 mm', width: 50, height: 50 },
  { label: '100 × 100 mm', width: 100, height: 100 },
  { label: 'A6 105 × 148 mm', width: 105, height: 148 },
];

/**
 * 标签只支持中文和英文：排版页、标签管理、公开档案里的标签都只有这两种语言。
 * 标签的语言只认 'en'，其余（含没传、其它语言代码）一律按中文处理。
 */
export const LABEL_LANGUAGES = Object.freeze(['zh', 'en']);
export const labelLanguageOf = (value) => (String(value ?? '').trim().toLowerCase() === 'en' ? 'en' : 'zh');

/**
 * 标签里的说明文字（如「灭火剂」「Extinguishing agent」）：写进版式后随标签的语言显示，
 * 这样一张版式切换语言时整张标签都跟着变。
 * 占位符写成 {文字:名称}，名称取 CAPTION_IDS 里的中文，与对应的取值占位符同名（{文字:产品型号} 对 {产品型号}）。
 */
// 名称与对应的取值占位符同名（如 {文字:产品型号} → {产品型号}），在界面上选的时候前后对得上
export const CAPTION_IDS = ['产品标题', '电池类别', '产品型号', '额定参数', '序列号', '重量', '约', '灭火剂', '关键原材料', '有害物质', '进口商', '地址', '网址', '邮箱'];
const CAPTION_TABLE = {
  zh: ['可充电锂离子电池', '电池类别', '产品型号', '额定参数', '序列号', '重量', '约', '灭火剂', '关键原材料', '有害物质', '进口商', '地址', '网址', '邮箱'],
  en: ['Rechargeable Li-ion Battery', 'Battery category', 'Model', 'Rating', 'SN', 'Weight', 'Approx.', 'Extinguishing agent', 'Critical raw materials', 'Hazardous substances', 'Importer', 'Address', 'Website', 'Email'],
};
/** 某种语言下的全部说明文字：{ 名称: 文字 }。 */
export const CAPTIONS = Object.fromEntries(Object.keys(CAPTION_TABLE).map((code) => [code, Object.fromEntries(CAPTION_IDS.map((id, index) => [id, CAPTION_TABLE[code][index]]))]));
/** 某条说明文字在某种语言下的写法；标签语言以外的取值按中文。 */
export const captionText = (id, language = 'zh') => CAPTIONS[labelLanguageOf(language)][id] || id;

/**
 * 文字与二维码内容里可用的占位符，按 group 分组展示；{SN} 在按流水号批量导出时逐个替换。
 * 企业类字段取当前企业的公开资料（与扫码公开档案「制造商」一致），产品类字段取产品档案。
 */
export const PLACEHOLDERS = [
  { key: '{产品型号}', group: '产品信息', desc: '产品档案里的型号', sample: 'LFP-51.2V 100Ah' },
  { key: '{产品名称}', group: '产品信息', desc: '产品档案里的产品名称', sample: 'Lithium Iron Phosphate Battery' },
  { key: '{产品英文名称}', group: '产品信息', desc: '产品档案里的英文名称', sample: 'Lithium Iron Phosphate Battery' },
  { key: '{批次号}', group: '产品信息', desc: '产品档案里的批次号', sample: 'B20261116' },
  { key: '{客户单号}', group: '产品信息', desc: '产品档案里的客户单号', sample: 'PO-2026-1108' },
  { key: '{制造日期}', group: '产品信息', desc: '产品档案里的制造日期', sample: '2026-11-16' },
  { key: '{制造产地}', group: '产品信息', desc: '产品档案里的制造地点', sample: 'Made in China' },
  { key: '{化学体系}', group: '产品信息', desc: '产品档案里的化学体系', sample: 'LiFePO4' },
  { key: '{标称电压}', group: '产品信息', desc: '产品档案里的标称电压', sample: '51.2V' },
  { key: '{额定容量}', group: '产品信息', desc: '产品档案里的额定容量', sample: '3200mAh' },
  { key: '{额定能量}', group: '产品信息', desc: '产品档案里的额定能量', sample: '11.52Wh' },
  { key: '{重量}', group: '产品信息', desc: '产品档案里的重量', sample: '48g' },
  { key: '{电池类别}', group: '产品信息', desc: '产品档案里的电池类别', sample: '便携式电池 / Portable battery' },
  { key: '{关键原材料}', group: '产品信息', desc: '产品档案里的关键原材料，多项用「、」连接', sample: '钴酸锂、石墨' },
  { key: '{认证与标准}', group: '产品信息', desc: '产品档案里符合的认证与标准，多项用「、」连接', sample: 'CE、RoHS、UN38.3' },
  { key: '{灭火剂}', group: '产品信息', desc: '产品档案里的灭火剂，多项用「、」连接', sample: 'Water-based' },
  { key: '{有害物质}', group: '产品信息', desc: '产品档案里的有害物质，多项用「、」连接', sample: 'Lithium hexafluorophosphate' },
  { key: '{序列号}', group: '产品信息', desc: '产品档案里的序列号', sample: 'SN-2026-0001' },
  { key: '{SN}', group: '产品信息', desc: '批量导出时替换为每个流水号', sample: 'SN000001' },
  { key: '{企业名称}', group: '企业信息', desc: '企业资料里的企业名称；用非中文语言打印时取英文名称', sample: '示例新能源有限公司' },
  { key: '{企业英文名称}', group: '企业信息', desc: '企业资料里的英文名称', sample: 'Example New Energy Co., Ltd.' },
  { key: '{品牌}', group: '企业信息', desc: '品牌：按产品的品牌设置，未单独设置时取企业品牌', sample: 'EXAMPLE' },
  { key: '{企业地址}', group: '企业信息', desc: '企业资料里的地址；用非中文语言打印时取英文地址', sample: '深圳市南山区示例路 1 号' },
  { key: '{英文地址}', group: '企业信息', desc: '企业资料里的英文地址', sample: 'No.1 Example Road, Nanshan, Shenzhen' },
  { key: '{邮编}', group: '企业信息', desc: '企业资料里的邮编', sample: '518000' },
  { key: '{联系人}', group: '联系方式', desc: '企业资料里的联系人；用非中文语言打印时取英文联系人', sample: '张工' },
  { key: '{英文联系人}', group: '联系方式', desc: '企业资料里的联系人（英文）', sample: 'Mr. Zhang' },
  { key: '{联系电话}', group: '联系方式', desc: '企业资料里的电话', sample: '400-000-0000' },
  { key: '{邮箱}', group: '联系方式', desc: '企业资料里的邮箱', sample: 'service@example.com' },
  { key: '{网址}', group: '联系方式', desc: '企业资料里的网址', sample: 'www.example.com' },
  // 说明文字：随标签的语言显示（见 CAPTIONS），让同一张版式在每种语言下都是该语言的说明
  { key: '{文字:产品标题}', group: '说明文字（随标签语言）', desc: '说明文字「产品标题」，随标签语言显示：可充电锂离子电池 / Rechargeable Li-ion Battery', sample: '可充电锂离子电池' },
  { key: '{文字:电池类别}', group: '说明文字（随标签语言）', desc: '说明文字「电池类别」，随标签语言显示：电池类别 / Battery category', sample: '电池类别' },
  { key: '{文字:产品型号}', group: '说明文字（随标签语言）', desc: '说明文字「产品型号」，随标签语言显示：产品型号 / Model', sample: '产品型号' },
  { key: '{文字:额定参数}', group: '说明文字（随标签语言）', desc: '说明文字「额定参数」，随标签语言显示：额定参数 / Rating', sample: '额定参数' },
  { key: '{文字:序列号}', group: '说明文字（随标签语言）', desc: '说明文字「序列号」，随标签语言显示：序列号 / SN', sample: '序列号' },
  { key: '{文字:重量}', group: '说明文字（随标签语言）', desc: '说明文字「重量」，随标签语言显示：重量 / Weight', sample: '重量' },
  { key: '{文字:约}', group: '说明文字（随标签语言）', desc: '说明文字「约」，随标签语言显示：约 / Approx.', sample: '约' },
  { key: '{文字:灭火剂}', group: '说明文字（随标签语言）', desc: '说明文字「灭火剂」，随标签语言显示：灭火剂 / Extinguishing agent', sample: '灭火剂' },
  { key: '{文字:关键原材料}', group: '说明文字（随标签语言）', desc: '说明文字「关键原材料」，随标签语言显示：关键原材料 / Critical raw materials', sample: '关键原材料' },
  { key: '{文字:有害物质}', group: '说明文字（随标签语言）', desc: '说明文字「有害物质」，随标签语言显示：有害物质 / Hazardous substances', sample: '有害物质' },
  { key: '{文字:进口商}', group: '说明文字（随标签语言）', desc: '说明文字「进口商」，随标签语言显示：进口商 / Importer', sample: '进口商' },
  { key: '{文字:地址}', group: '说明文字（随标签语言）', desc: '说明文字「地址」，随标签语言显示：地址 / Address', sample: '地址' },
  { key: '{文字:网址}', group: '说明文字（随标签语言）', desc: '说明文字「网址」，随标签语言显示：网址 / Website', sample: '网址' },
  { key: '{文字:邮箱}', group: '说明文字（随标签语言）', desc: '说明文字「邮箱」，随标签语言显示：邮箱 / Email', sample: '邮箱' },
];
export const PLACEHOLDER_GROUPS = [...new Set(PLACEHOLDERS.map((item) => item.group))];
const PLACEHOLDER_PATTERN = new RegExp(`\\{(${PLACEHOLDERS.map((item) => item.key.slice(1, -1)).join('|')})\\}`, 'g');

/** 占位符在界面上的叫法：操作员不需要认识 {SN} 这种写法，选「流水号」即可；说明文字只显示名称。 */
const placeholderName = (key) => (key === '{SN}' ? '流水号' : key.startsWith('{文字:') ? key.slice(4, -1) : key.slice(1, -1));
export const PLACEHOLDER_NAMES = Object.fromEntries(PLACEHOLDERS.map((item) => [item.key, placeholderName(item.key)]));

/** 把文字里的占位符换成中文名，仅用于界面展示（如图层摘要）：「SN: {SN}」→「SN:〔流水号〕」。 */
export const friendlyText = (text) => String(text ?? '').replace(PLACEHOLDER_PATTERN, (match) => `〔${PLACEHOLDER_NAMES[match] || match}〕`);

/**
 * 二维码「编码内容」下拉的选项。值即语义：追溯链接按维度取当前产品的二维码，其余为单个产品信息字段。
 * 二维码内容不在下表里的（多个字段组合、固定文字）在界面上归为「自定义内容」。
 */
export const QR_CONTENT_OPTIONS = [
  { value: 'trace:model', label: '产品追溯链接（型号）', group: '产品追溯链接' },
  { value: 'trace:batch', label: '产品追溯链接（批次）', group: '产品追溯链接' },
  { value: 'trace:order', label: '产品追溯链接（客户单号）', group: '产品追溯链接' },
  { value: 'text:{SN}', label: '流水号', group: '产品信息' },
  { value: 'text:{产品型号}', label: '产品型号', group: '产品信息' },
  { value: 'text:{产品名称}', label: '产品名称', group: '产品信息' },
  { value: 'text:{批次号}', label: '批次号', group: '产品信息' },
  { value: 'text:{客户单号}', label: '客户单号', group: '产品信息' },
];
export const QR_CUSTOM = 'custom';
const QR_SINGLE_TEXT = QR_CONTENT_OPTIONS.filter((item) => item.value.startsWith('text:')).map((item) => item.value.slice(5));

/** 二维码元素当前对应的下拉选项。 */
export function qrOptionOf(element) {
  if (element.qrMode === 'trace') return `trace:${element.traceType || 'model'}`;
  return QR_SINGLE_TEXT.includes(element.qrText) ? `text:${element.qrText}` : QR_CUSTOM;
}

/** 选择下拉选项后，二维码元素应改成的字段。 */
export function qrPatchOf(value) {
  if (value === QR_CUSTOM) return { qrMode: 'text', qrText: '' };
  const [mode, ...rest] = String(value).split(':');
  const field = rest.join(':');
  return mode === 'trace' ? { qrMode: 'trace', traceType: field } : { qrMode: 'text', qrText: field };
}

const asText = (value) => String(value ?? '').trim();

/** 列表类字段（原材料、认证与标准）转成文字：逐项取名称，去掉空项；中文用顿号连接，其它语言用逗号。 */
const joinNames = (list, language = 'zh') => (Array.isArray(list) ? list : [])
  .map((item) => asText(typeof item === 'string' ? item : item?.name))
  .filter(Boolean)
  .join(language && language !== 'zh' ? ', ' : '、');

/**
 * 企业资料 → 企业类占位符取值。company 的字段与公开档案的企业资料一致：
 * { name, nameEn, brand, address, addressEn, postalCode, contactPerson, contactPersonEn, phone, email, website }
 * language 为非中文时，企业名称、地址、联系人优先用英文资料，与公开档案「制造商」的展示一致；没填英文时仍用中文。
 */
export function companyValues(company = null, language = 'zh') {
  const pick = (english, chinese) => asText(language && language !== 'zh' && english ? english : chinese);
  return {
    '{企业名称}': pick(company?.nameEn, company?.name),
    '{企业英文名称}': asText(company?.nameEn),
    '{品牌}': asText(company?.brand),
    '{企业地址}': pick(company?.addressEn, company?.address),
    '{英文地址}': asText(company?.addressEn),
    '{邮编}': asText(company?.postalCode),
    '{联系人}': pick(company?.contactPersonEn, company?.contactPerson),
    '{英文联系人}': asText(company?.contactPersonEn),
    '{联系电话}': asText(company?.phone),
    '{邮箱}': asText(company?.email),
    '{网址}': asText(company?.website),
  };
}

/**
 * 公开档案「信息总览」要不要显示标签、用哪个版式。公开页、产品列表预览、管理员预览、编辑页预览共用这一条规则：
 * - 公开页看 labelOverview：服务端已校验产品选了版式、版式属于本企业且未删除；版式内容另由公开接口按追溯码下发；
 * - 后台预览看版式 id：优先用表单里正在选的版式（编辑页里不用先保存就能看到），没有表单值时用服务端下发的已保存的版式
 *   （产品列表预览、管理员预览）。产品数据里不带这个后台设置，所以预览接口把它放在数据顶层。
 * @returns {{show: boolean, templateId: number|null}} templateId 是后台预览要渲染的版式 id；公开页为 null（按追溯码取）
 */
export function overviewLabelOf({ preview = false, formTemplateId = undefined, savedTemplateId = null, labelOverview = false } = {}) {
  if (!preview) return { show: Boolean(labelOverview), templateId: null };
  const picked = Number(formTemplateId !== undefined ? formTemplateId : savedTemplateId);
  const templateId = picked > 0 ? picked : null;
  return { show: Boolean(templateId), templateId };
}

/** 占位符 → 产品档案字段；按语言取值时用它找到对应的译文。 */
const PRODUCT_FIELDS = {
  '{产品型号}': 'model',
  '{产品名称}': 'productName',
  '{产品英文名称}': 'productNameEn',
  '{批次号}': 'batchNo',
  '{客户单号}': 'customerOrderNo',
  '{制造日期}': 'manufacturingDate',
  '{制造产地}': 'manufacturePlace',
  '{化学体系}': 'chemistry',
  '{标称电压}': 'nominalVoltage',
  '{额定容量}': 'capacityMah',
  '{额定能量}': 'energyWh',
  '{重量}': 'weightG',
  '{电池类别}': 'category',
  '{关键原材料}': 'rawMaterials',
  '{认证与标准}': 'certifications',
  '{灭火剂}': 'extinguishingAgents',
  '{有害物质}': 'hazardousSubstances',
  '{序列号}': 'serialNo',
};
const LIST_FIELDS = new Set(['rawMaterials', 'certifications', 'extinguishingAgents', 'hazardousSubstances']);

/**
 * 产品档案 + 流水号 + 企业资料 → 占位符取值表。
 * 品牌与公开档案同口径：产品设置「不显示品牌」时留空，「自定义品牌」时优先用自定义的，其余沿用企业品牌。
 * language：标签的语言，只有中文（zh）和英文（en），其它取值按中文。中文取产品档案的主数据；英文的可翻译字段（名称、类别、产地、
 * 原材料、灭火剂、有害物质）取英文译文，没有译文时回退中文（与公开档案一致）；型号、批次号、化学体系、认证编号等各语言通用，始终取主数据。
 */
export function labelValues(product = null, sn = '', company = null, language = 'zh') {
  // 标签只有中文、英文两种语言：其它语言代码按中文
  language = labelLanguageOf(language);
  const zh = language === 'zh';
  const productEntries = Object.entries(PRODUCT_FIELDS).map(([key, field]) => {
    const value = zh ? product?.[field] : resolveProductField(product, field, language);
    return [key, LIST_FIELDS.has(field) ? joinNames(value, language) : asText(value)];
  });
  const values = {
    ...Object.fromEntries(productEntries),
    '{SN}': asText(sn),
    ...companyValues(company, language),
    // 说明文字随标签语言显示
    ...captionValues(language),
  };
  const customBrand = asText(product?.brandCustom);
  if (product?.brandMode === 'hidden') values['{品牌}'] = '';
  else if (product?.brandMode === 'custom' && customBrand) values['{品牌}'] = customBrand;
  return values;
}

/** 编辑器里展示用的示例取值；传入企业资料时，企业类字段用真实值（它们与选哪个产品无关）。 */
export function sampleValues(sn = '', company = null, language = 'zh') {
  language = labelLanguageOf(language);
  const samples = Object.fromEntries(PLACEHOLDERS.map((item) => [item.key, item.key === '{SN}' ? (sn || item.sample) : item.sample]));
  return { ...samples, ...captionValues(language), ...(company ? companyValues(company, language) : {}) };
}

/** 某种语言下全部说明文字占位符的取值。 */
export function captionValues(language = 'zh') {
  const code = labelLanguageOf(language);
  return Object.fromEntries(CAPTION_IDS.map((id) => [`{文字:${id}}`, captionText(id, code)]));
}

/** 说明文字后面跟着的内容换成哪个占位符；重量、额定参数由多个占位符组成。 */
const CAPTION_VALUES = {
  产品型号: '{产品型号}',
  电池类别: '{电池类别}',
  额定参数: '{标称电压} {额定容量} {额定能量}',
  序列号: '{序列号}',
  重量: '{文字:约} {重量}',
  灭火剂: '{灭火剂}',
  关键原材料: '{关键原材料}',
  有害物质: '{有害物质}',
  进口商: '{企业名称}',
  地址: '{企业地址}',
  网址: '{网址}',
  邮箱: '{邮箱}',
};
// 同一条说明文字的其它常见写法
const CAPTION_ALIASES = { 序列号: ['S/N'] };
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// 各种语言里的说明文字，长词优先，避免「电池类别」被「类别」之类的短词先匹配到
const CAPTION_WORDS = CAPTION_IDS
  .flatMap((id) => [...Object.keys(CAPTION_TABLE).map((code) => CAPTIONS[code][id]), ...(CAPTION_ALIASES[id] || [])].map((word) => ({ id, word })))
  .sort((a, b) => b.word.length - a.word.length);
const CAPTION_WORD_PATTERN = new RegExp(CAPTION_WORDS.map((item) => escapeRegExp(item.word)).join('|'), 'gi');
const CAPTION_ID_OF = new Map(CAPTION_WORDS.map((item) => [item.word.toLowerCase(), item.id]));
const SINGLE_PLACEHOLDER = /^\{[^{}]+\}$/;

/**
 * 在一行文字里找说明文字：后面必须紧跟冒号，或者后面没有别的文字（整行只有这条说明文字，如标题）；
 * 并且要从行首或空白处开始，避免把单词中间的一段误当成说明文字。
 * @returns {{id: string, start: number, end: number}|null}
 */
function findCaption(text) {
  // 说明文字是一组「或」的关系，要整体括起来，否则「后面必须跟冒号或到行尾」只约束最后一个词
  const pattern = new RegExp(`(?:${CAPTION_WORD_PATTERN.source})(?=\\s*[:：]|\\s*$)`, 'gi');
  let match = pattern.exec(text);
  while (match && match.index > 0 && !/\s/.test(text[match.index - 1])) match = pattern.exec(text);
  return match ? { id: CAPTION_ID_OF.get(match[0].toLowerCase()), start: match.index, end: match.index + match[0].length } : null;
}

/**
 * 把一行文字里的说明文字换成占位符：说明文字换成 {文字:名称}，冒号后面的内容换成对应的取值占位符；
 * 只有说明文字、没有冒号的一行（如标题）整行换成说明文字占位符。
 * 冒号后只写了一个占位符的内容保持不变（如「S/N: {SN}」用的是流水号，不换成序列号）。
 * @returns {{text: string, captions: number}} 转换后的文字与换掉的说明文字个数
 */
function placeholderizeLine(line) {
  let text = '';
  let rest = line;
  let captions = 0;
  while (rest) {
    const found = findCaption(rest);
    if (!found) break;
    text += rest.slice(0, found.start);
    rest = rest.slice(found.end);
    captions += 1;
    const colon = /^\s*[:：]\s*/.exec(rest);
    if (!colon) {
      text += `{文字:${found.id}}`;
      break;
    }
    rest = rest.slice(colon[0].length);
    // 取值部分到下一条说明文字为止，同一行里可以有多组「说明文字: 取值」
    const next = findCaption(rest);
    const value = next ? rest.slice(0, next.start) : rest;
    const trimmed = value.trim();
    // 取值后面的空白（两组之间的间隔）保留
    const gap = value.slice(value.indexOf(trimmed) + trimmed.length);
    const single = SINGLE_PLACEHOLDER.test(trimmed);
    text += `{文字:${found.id}}: ${single ? trimmed : (CAPTION_VALUES[found.id] ?? trimmed)}${gap}`;
    rest = rest.slice(value.length);
  }
  return { text: text + rest, captions };
}

/**
 * 把版式里的固定文字转成占位符（逐行按说明文字识别），用于把早期版式里写死的英文说明和示例内容
 * 改成随语言显示的说明文字与产品 / 企业信息；转换后切换标签语言时内容才会跟着变。
 * @returns {{text: string, captions: number}} captions 是换掉的说明文字个数，为 0 表示没有可转换的内容
 */
export function placeholderizeText(text) {
  let captions = 0;
  const lines = String(text ?? '').split(/\r?\n/).map((line) => {
    const result = placeholderizeLine(line);
    captions += result.captions;
    return result.text;
  });
  return { text: lines.join('\n'), captions };
}

/** 替换占位符；没有取值的占位符原样保留，方便发现漏填。 */
export function fillText(text, values = {}) {
  return String(text ?? '').replace(PLACEHOLDER_PATTERN, (match) => values[match] || match);
}

/**
 * 渲染标签时用：某一行里有没取到值的占位符时，整行不显示，其余照常替换。
 * 例如产品没填 SN 时，「S/N: {SN}」这一行不出现；多行文字里被隐藏的行不占高度，后面的行依次上移。
 */
export function fillVisibleText(text, values = {}) {
  const lines = String(text ?? '').split(/\r?\n/);
  return lines
    .filter((line) => [...line.matchAll(PLACEHOLDER_PATTERN)].every((match) => Boolean(asText(values[match[0]]))))
    .map((line) => fillText(line, values))
    .join('\n');
}

const ELEMENT_TYPES = ['text', 'qrcode', 'box', 'image'];
const ALIGNS = ['left', 'center', 'right'];
const QR_MODES = ['text', 'trace'];
const COLOR_PATTERN = /^#[0-9a-f]{3,8}$/i;
const UPLOAD_SRC_PATTERN = /^\/uploads\/[^\s"'<>\\]+$/;
const DATA_SRC_PATTERN = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

const num = (value, fallback) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) / 100 : fallback;
};
const clampNum = (value, min, max, fallback) => Math.min(max, Math.max(min, num(value, fallback)));
const str = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '');
const bool = (value) => value === true || value === 1 || value === '1';

export const createElementId = () => `el_${(globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`).replace(/-/g, '').slice(0, 16)}`;

/** 校验并规整画布元素：未知类型、非法字段一律丢弃或回退默认值。 */
export function sanitizeElements(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  return list.slice(0, LIMITS.maxElements).map((raw) => {
    if (!raw || !ELEMENT_TYPES.includes(raw.type)) return null;
    let id = str(raw.id, 40);
    if (!id || seen.has(id)) id = createElementId();
    seen.add(id);
    const base = { id, type: raw.type, x: num(raw.x, 0), y: num(raw.y, 0) };
    if (raw.type === 'text') {
      return {
        ...base,
        width: clampNum(raw.width, 4, 4000, 80),
        text: str(raw.text, 500),
        // 字号没有下限（内置版式的正文约 6.8px，用户可以再调小）：只要大于 0 就保留，0、负数或不是数字时用默认值
        fontSize: Number(raw.fontSize) > 0 ? clampNum(raw.fontSize, 0.01, 400, 14) : 14,
        bold: bool(raw.bold),
        align: ALIGNS.includes(raw.align) ? raw.align : 'left',
        color: COLOR_PATTERN.test(String(raw.color)) ? String(raw.color) : '#000000',
      };
    }
    const size = { width: clampNum(raw.width, 2, 4000, 40), height: clampNum(raw.height, 2, 4000, 40) };
    if (raw.type === 'qrcode') {
      // 追溯链接不绑定具体追溯码：同一版式会被多个产品引用，打印时按维度自动取当前产品的二维码
      return {
        ...base,
        ...size,
        qrMode: QR_MODES.includes(raw.qrMode) ? raw.qrMode : 'text',
        qrText: str(raw.qrText, 500),
        traceType: TRACE_TYPES.some((item) => item.value === raw.traceType) ? raw.traceType : 'model',
      };
    }
    if (raw.type === 'box') {
      return { ...base, ...size, strokeWidth: clampNum(raw.strokeWidth, 0, 20, 1) };
    }
    const src = String(raw.src || '');
    // 内置合规符号记录标识，用于按 6mm 图形反算最小框
    return clampToMin({
      ...base,
      ...size,
      src: src.length <= LIMITS.maxSrcLength && (UPLOAD_SRC_PATTERN.test(src) || DATA_SRC_PATTERN.test(src)) ? src : '',
      name: str(raw.name, 80),
      symbol: str(raw.symbol, 40),
    });
  }).filter((item) => item && (item.type !== 'image' || item.src))
    .map((item) => (item.type === 'qrcode' ? clampToMin(item) : item));
}

/** 产品追溯链接可选的维度：对应产品在「产品信息」里签发的三类二维码。 */
export const TRACE_TYPES = [
  { value: 'model', label: '型号' },
  { value: 'batch', label: '批次' },
  { value: 'order', label: '客户单号' },
];
export const traceTypeLabel = (type) => TRACE_TYPES.find((item) => item.value === type)?.label || '型号';

/**
 * 二维码 → 标签的数据来源。标签按二维码关联：占位符取这张二维码所属产品的信息，
 * 批次号 / 客户单号按二维码自己的维度值覆盖（与扫码看到的公开档案一致，同一产品多批次时不会串号）。
 * @param trace   二维码列表行：{ id, productId, type, traceValue, url, model, productName, batchNo, customerOrderNo, brandMode, brandCustom,
 *   product }；product 是所属产品的完整资料（字段名与产品接口一致，含该语言的 translations 译文），可选，标签按语言取值时需要
 * @param company 所属企业的公开资料（见 companyValues）；不传时企业类字段留空
 * @returns {{product: object, trace: {id, type, traceValue, url}, company: object|null, title: string}} title 形如「批次 B20261101」
 */
export function labelSourceOfTrace(trace, company = null) {
  const type = TRACE_TYPES.some((item) => item.value === trace?.type) ? trace.type : null;
  const value = asText(trace?.traceValue);
  return {
    product: {
      // 所属产品的完整标签资料（含译文），标签按语言取值时用；没有时只有下面列出的几个字段
      ...(trace?.product || {}),
      id: trace?.productId,
      model: asText(trace?.model),
      productName: asText(trace?.productName),
      batchNo: type === 'batch' ? value : asText(trace?.batchNo),
      customerOrderNo: type === 'order' ? value : asText(trace?.customerOrderNo),
      brandMode: trace?.brandMode,
      brandCustom: trace?.brandCustom,
    },
    company,
    trace: { id: trace?.id, type, traceValue: value, url: trace?.url },
    title: `${traceTypeLabel(type)} ${value}`,
  };
}

/**
 * 产品已签发的追溯码里，各维度分别该用哪一个追溯码。
 * 型号维度在没有型号二维码时退回第一个已签发的追溯码（未发布的产品往往只有批次码）；其它维度没有就不画。
 * @returns {{model:number|null, batch:number|null, order:number|null}}
 */
export function traceIdsByType(traces) {
  const list = Array.isArray(traces) ? traces : [];
  const pick = (type) => list.find((trace) => trace?.type === type)?.id ?? null;
  return { model: pick('model') ?? list[0]?.id ?? null, batch: pick('batch'), order: pick('order') };
}

/** 二维码元素实际编码的内容；追溯链接模式按元素选的维度取当前产品的追溯链接（见 traceIdsByType）。 */
export function qrContentOf(element, { values = {}, traceUrlById = {}, traceIdByType = {} } = {}) {
  if (!element || element.type !== 'qrcode') return '';
  if (element.qrMode === 'trace') return traceUrlById[traceIdByType[element.traceType || 'model']] || '';
  return fillText(element.qrText, values);
}

/** 新建排版的默认版式：边框 + 型号 / 名称 / 产地 / SN + 二维码，随标签尺寸等比缩放。 */
export function defaultElements(widthMm, heightMm) {
  const width = toPx(widthMm);
  const scale = Math.min(width / toPx(60), toPx(heightMm) / toPx(35));
  const px = (value) => Math.round(value * scale * 100) / 100;
  const textWidth = px(128);
  const qrSize = px(64);
  const text = (y, content, fontSize) => ({ id: createElementId(), type: 'text', x: px(16), y: px(y), width: textWidth, text: content, fontSize: px(fontSize), bold: false, align: 'left', color: '#000000' });
  return [
    { id: createElementId(), type: 'box', x: px(4), y: px(4), width: Math.round((width - px(8)) * 100) / 100, height: Math.round((toPx(heightMm) - px(8)) * 100) / 100, strokeWidth: 1 },
    { ...text(18, '{产品型号}', 12), bold: true },
    text(40, '{产品名称}', 8),
    text(60, 'MADE IN CHINA', 7.5),
    text(78, 'SN: {SN}', 7.5),
    { id: createElementId(), type: 'qrcode', x: Math.round((width - px(12) - qrSize) * 100) / 100, y: px(22), width: qrSize, height: qrSize, qrMode: 'text', qrText: '{SN}' },
  ];
}

/**
 * 多信息标签版式（按 60 × 45 mm 设计）：电池标签常见内容的一整套示例——
 * 产品名称、电池类别、型号、额定信息、重量，右上角是二维码（产品追溯链接），右侧是 CE 标志与带叉垃圾桶；
 * 下面依次是 SN、灭火剂、关键原材料、有害物质、进口商、地址、网址与邮箱。
 *
 * 版式里的说明文字用「{文字:名称}」占位符，随标签的语言显示；企业名称与地址也跟随标签的语言。
 * 换其它尺寸时整体等比缩放；文字都是示例，保存前请改成自己的产品信息。
 *
 * 层级靠「重点放大加粗、其余用小字」区分，整体排得宽松一些，留出改动的余地：
 * 正文约 3.9pt，产品名称最大，型号与 S/N 加粗放大。字号没有下限，保存后可以再调整。
 * 编辑时画布显示的是占位符（如「{文字:额定参数}: {标称电压} {额定容量} {额定能量}」），比实际内容长，
 * 所以每一行都按占位符的宽度留足位置，不会折行压到下一行；点「预览」后显示实际内容，会更宽松。
 *
 * @param widthMm  标签宽度（mm）
 * @param heightMm 标签高度（mm）
 * @param icons    内置合规符号图片地址 { ce, weee }；没有提供的符号不画，可在排版页从「符号图标」手动插入
 */
export function multiInfoElements(widthMm, heightMm, icons = {}) {
  const scale = Math.min(Number(widthMm) / 60, Number(heightMm) / 45);
  const px = (mm) => Math.round(toPx(mm * scale) * 100) / 100;
  const font = (size) => Math.max(1, Math.round(size * scale * 100) / 100);
  const line = (height) => Math.round(height * scale * 100) / 100;
  // 说明文字的字号：比内置版式原来的正文（约 5pt）再小一些，整张标签不至于排得太满
  const body = 5.2;
  // 重点行的字号（按 60 × 45 mm 设计的 px 值，text 内部会随标签尺寸缩放）
  const title = 7.5;
  const model = 7;
  const serial = 6.5;
  // 位置约定：横向（x、宽度、符号边长）用 mm，纵向（y）用 px（与文字行高对齐）
  const text = (x, y, width, content, fontSize = body, extra = {}) => ({
    id: createElementId(), type: 'text', x: px(x), y: line(y), width: px(width), text: content,
    fontSize: font(fontSize), bold: false, align: 'left', color: '#000000', ...extra,
  });
  const symbol = (x, y, side, name, key) => (icons[key]
    ? [{ id: createElementId(), type: 'image', x: px(x), y: line(y), width: px(side), height: px(side), src: icons[key], name, symbol: key }]
    : []);
  const left = 1;
  const fullWidth = 58;
  // 右下角是带叉垃圾桶（左边缘约 48 mm）：垃圾桶左侧的几行只占左侧宽度，避免压到图形
  const narrowWidth = 47;
  // 二维码左侧的规格行宽度：二维码左边缘在 46.5 mm，这些行可以占到 44 mm，占位符较长的行（额定参数）也不折行
  const specWidth = 44;
  // 说明文字一行高 5.2 × 1.15 ≈ 5.98px：各行之间留有空隙，行高不同的（名称 / 型号 / S/N）单独留出高度
  return [
    // 产品名称与型号是重点：放大加粗；其余规格行用小字。
    // 说明文字用「{文字:名称}」占位符：随标签语言显示，同一张版式切换语言时整张标签都跟着变
    text(left, 3.78, 36, '{文字:产品标题}', title, { bold: true }),
    text(left, 15.4, specWidth, '{文字:电池类别}: {电池类别}'),
    text(left, 24.4, specWidth, '{文字:产品型号}: {产品型号}', model, { bold: true }),
    text(left, 35.2, specWidth, '{文字:额定参数}: {标称电压} {额定容量} {额定能量}'),
    text(left, 44.0, specWidth, '1INR19/66    {文字:重量}: {文字:约} {重量}'),
    // 二维码编码产品追溯链接（型号）：打印时按当前产品的型号二维码生成；放在右上角，与规格行并排
    { id: createElementId(), type: 'qrcode', x: px(46.5), y: line(13.76), width: px(9.5), height: px(9.5), qrMode: 'trace', traceType: 'model' },
    // SN 可能很长，单独占一行；加粗略放大，方便扫码核对
    text(left, 57.21, fullWidth, '{文字:序列号}: {SN}', serial, { bold: true }),
    // 技术信息合成一段：某一项没填时那一行自动隐藏，下面的行依次上移。这段与右侧的 CE 标志并排，只占左侧宽度
    text(left, 70.57, 44.7, '{文字:灭火剂}: {灭火剂}\n{文字:关键原材料}: {关键原材料}\n{文字:有害物质}: {有害物质}'),
    // CE 标志与带叉垃圾桶在右侧上下排列：进口商信息在垃圾桶左侧，只占左侧宽度，同样合成一段。
    // 位置留在上面那一段之后：上面一段各项都换行时最多排到约 122，从这里开始不会被压到
    ...symbol(48.15, 86.37, 9.15, 'CE 标志', 'ce'),
    text(left, 122.5, narrowWidth, '{文字:进口商}: {企业名称}\n{文字:地址}: {企业地址}\n{文字:网址}: {网址}    {文字:邮箱}: {邮箱}'),
    ...symbol(48.2, 126.04, 8.5, '带叉带轮垃圾桶（单独收集）', 'weee'),
  ];
}

/**
 * 版式预设：新建排版或点「套用版式」时用整套示例元素铺满画布，再在此基础上修改。
 * size 为版式设计的标签尺寸；不带 size 的版式随当前标签尺寸等比缩放。
 */
export const LAYOUT_PRESETS = [
  {
    key: 'basic', label: '基础版式', size: null,
    hint: '边框 + 型号 / 名称 / 产地 / SN + 二维码，随当前标签尺寸等比缩放',
    build: (widthMm, heightMm) => defaultElements(widthMm, heightMm),
  },
  {
    key: 'multi-info', label: '多信息标签（60 × 45 mm）', size: { width: 60, height: 45 },
    hint: '产品名称、类别、型号、额定信息 + 右上角追溯二维码、右侧 CE 与带叉垃圾桶，下面是 SN、灭火剂、原材料、进口商等信息',
    build: (widthMm, heightMm, icons) => multiInfoElements(widthMm, heightMm, icons),
  },
];
export const layoutPresetOf = (key) => LAYOUT_PRESETS.find((item) => item.key === key) || null;

/** 元素在图层列表里的中文名称。 */
export function elementLabel(element) {
  if (!element) return '';
  if (element.type === 'text') return '文字';
  if (element.type === 'qrcode') return '二维码';
  if (element.type === 'box') return '方框';
  return '图片';
}

/** 元素在图层列表里展示的摘要文字。 */
export function elementSummary(element) {
  if (!element) return '';
  if (element.type === 'text') return friendlyText(String(element.text || '').replace(/\s+/g, ' ')).slice(0, 30) || '（空）';
  if (element.type === 'qrcode') {
    if (element.qrMode === 'trace') return `追溯链接（${traceTypeLabel(element.traceType)}）`;
    return qrOptionOf(element) === QR_CUSTOM ? friendlyText(element.qrText) || '（空）' : PLACEHOLDER_NAMES[element.qrText];
  }
  if (element.type === 'box') return `${Math.round(element.width)} × ${Math.round(element.height)} px`;
  return element.name || '图片';
}
