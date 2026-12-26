import { LANGUAGE_CODES, TRANSLATABLE_FIELDS } from '../../../shared/languages.js';
import { hasTranslatableContent, isAutoTranslatableField } from '../../../shared/autoTranslate.js';
import { isSectionField, sectionHasContent } from '../../../shared/sectionContent.js';
import { BRAND_MODE_VALUES, DEFAULT_BRAND_MODE, MAX_BRAND_CUSTOM_LENGTH, MAX_PRODUCT_IMAGES } from '../../../shared/productOptions.js';
import { normalizeCarbonDeclaration, normalizeRecycledMetals } from '../../../shared/carbonFootprint.js';
import { HttpError, normalizeSpacesDeep, parseJson } from '../utils.js';
import { query as runQuery } from '../db.js';
import { cleanSectionContent, sectionFields } from './richText.js';
import { normalizeSectionContent } from '../../../shared/sectionContent.js';
import { defaultInheritedFields, parseInheritedFields } from '../../../shared/companyCompliance.js';

/** 主产品未填写对内命名时的默认值，仅后台管理可见，不进入公开快照。 */
export const DEFAULT_PARENT_INTERNAL_NAME = '主产品';

/** 单个产品名下最多 50 个子产品（新建与「关联已有产品」共用上限）。 */
export const MAX_CHILD_PRODUCTS = 50;

/**
 * 「关联已有产品」：把勾选的顶层产品转成 parentId 的子产品，它们各自的子产品一并转过来（子产品下不能再有子产品）。
 * 只改父子关系，产品内容、已发布版本、二维码与链接都不变。
 * 必须在事务里调用：先锁父产品行，避免并发关联时突破子产品数量上限。
 * @returns {{ directCount: number, nestedCount: number }}
 */
export async function attachExistingProducts(tx, { companyId, parentId, productIds, userId }) {
  const parents = await tx.query(
    'SELECT id FROM products WHERE id=? AND company_id=? AND parent_product_id IS NULL AND deleted_at IS NULL FOR UPDATE', [parentId, companyId]);
  if (!parents.length) throw new HttpError(404, '父产品不存在');
  const placeholders = productIds.map(() => '?').join(',');
  const selected = await tx.query(
    `SELECT id,product_name,internal_name FROM products
     WHERE company_id=? AND parent_product_id IS NULL AND deleted_at IS NULL AND id IN (${placeholders})`,
    [companyId, ...productIds]);
  if (selected.some((row) => Number(row.id) === parentId)) throw new HttpError(400, '不能把产品关联到自己下面');
  if (selected.length !== productIds.length) throw new HttpError(400, '勾选的产品里有已不是主产品、已删除或不属于本企业的，请刷新后重试');
  const existing = await tx.query('SELECT COUNT(*) AS total FROM products WHERE parent_product_id=? AND deleted_at IS NULL', [parentId]);
  const moving = await tx.query(
    `SELECT id FROM products WHERE company_id=? AND deleted_at IS NULL
     AND (id IN (${placeholders}) OR parent_product_id IN (${placeholders}))`,
    [companyId, ...productIds, ...productIds]);
  const total = Number(existing[0].total) + moving.length;
  if (total > MAX_CHILD_PRODUCTS) {
    throw new HttpError(400, `关联后将有 ${total} 个子产品，超过单个产品 ${MAX_CHILD_PRODUCTS} 个子产品的上限`);
  }
  let directCount = 0; let nestedCount = 0;
  for (const row of selected) {
    // 顶层产品原来的对内命名多为空或默认「主产品」，转成子产品后需要可区分，缺省改用产品名称
    const name = String(row.internal_name || '').trim();
    const internalName = (name && name !== DEFAULT_PARENT_INTERNAL_NAME ? name : String(row.product_name || '').trim() || '未命名').slice(0, 190);
    await tx.query(
      'UPDATE products SET parent_product_id=?,internal_name=?,updated_by=? WHERE id=? AND company_id=? AND parent_product_id IS NULL',
      [parentId, internalName, userId, row.id, companyId]);
    const nested = await tx.query(
      'UPDATE products SET parent_product_id=?,updated_by=? WHERE company_id=? AND deleted_at IS NULL AND parent_product_id=?',
      [parentId, userId, companyId, row.id]);
    directCount += 1;
    nestedCount += nested.affectedRows || 0;
  }
  return { directCount, nestedCount };
}

/**
 * 同一企业下不允许出现两个同型号的顶层（主）产品：同型号面向不同客户的公开内容
 * 应通过子产品承载，否则会各自生成同型号二维码且无法区分。子产品不参与此校验。
 * @param executor 查询函数（可传事务 tx.query）
 */
export async function assertUniqueTopLevelModel(executor, companyId, model, excludeId = null) {
  const normalized = String(model || '').trim();
  if (!normalized) return;
  let sql = `SELECT id,product_name,model FROM products
    WHERE company_id=? AND parent_product_id IS NULL AND deleted_at IS NULL AND LOWER(TRIM(model))=LOWER(?)`;
  const params = [companyId, normalized];
  if (excludeId) { sql += ' AND id<>?'; params.push(excludeId); }
  const rows = await executor(`${sql} LIMIT 1`, params);
  if (!rows.length) return;
  const existing = rows[0];
  throw new HttpError(409,
    `型号「${existing.model}」已存在主产品「${existing.product_name}」。同型号不能重复新建或复制主产品，请在该产品的展开面板中使用「添加子产品」。`,
    { duplicateModel: { productId: Number(existing.id), productName: existing.product_name, model: existing.model } });
}

export const productFields = {
  productName: 'product_name', productNameEn: 'product_name_en', internalName: 'internal_name', customerName: 'customer_name', translations: 'translations',
  model: 'model', batchNo: 'batch_no', customerOrderNo: 'customer_order_no', category: 'category',
  productType: 'product_type', chemistry: 'chemistry',
  manufacturingDate: 'manufacturing_date', manufacturePlace: 'manufacture_place', serialNo: 'serial_no',
  version: 'version', weightG: 'weight_g', nominalVoltage: 'nominal_voltage', capacityMah: 'capacity_mah',
  energyWh: 'energy_wh', dimensions: 'dimensions', inpNo: 'inp_no', reportNo: 'report_no',
  cycleLife: 'cycle_life', chargeCurrent: 'charge_current', dischargeCurrent: 'discharge_current',
  maxChargeCurrent: 'max_charge_current', maxDischargeCurrent: 'max_discharge_current',
  chargeCutoffVoltage: 'charge_cutoff_voltage', dischargeCutoffVoltage: 'discharge_cutoff_voltage',
  chargeTemp: 'charge_temp', dischargeTemp: 'discharge_temp', storageTemp: 'storage_temp',
  thicknessExpansion: 'thickness_expansion', customSpecifications: 'custom_specifications',
  carbonFootprintKgCo2e: 'carbon_footprint_kg_co2e',
  carbonFootprintNote: 'carbon_footprint_note', hazardousSubstances: 'hazardous_substances',
  otherHazardousSubstances: 'other_hazardous_substances',
  carbonFootprintMethodology: 'carbon_footprint_methodology',
  carbonFootprintDeclarationVersion: 'carbon_footprint_declaration_version',
  carbonFootprintDeclarationDate: 'carbon_footprint_declaration_date',
  recycledMetals: 'recycled_metals',
  extinguishingAgents: 'extinguishing_agents', rawMaterials: 'raw_materials', recycledContent: 'recycled_content',
  certifications: 'certifications', safetyWarnings: 'safety_warnings', wasteManagement: 'waste_management',
  environmentalImpact: 'environmental_impact', complianceStatement: 'compliance_statement', docEnabled: 'doc_enabled', docSignatureId: 'doc_signature_id', docStampEnabled: 'doc_stamp_enabled', notes: 'notes',
  images: 'images',
  sectionIcons: 'section_icons',
  // 引用企业「安全与合规」统一配置的板块（数组），见 shared/companyCompliance.js
  inheritedFields: 'inherited_fields',
  // 品牌显示方式与自定义品牌（公开页「制造商」里的品牌一项），见 shared/productOptions BRAND_MODES
  brandMode: 'brand_mode',
  brandCustom: 'brand_custom',
  overview: 'overview',
  // 公开档案「信息总览」里展示的标签版式（label_templates.id），NULL 表示不展示；是否属于本企业在保存时另行校验
  labelTemplateId: 'label_template_id',
};

const jsonFields = new Set(['customSpecifications', 'hazardousSubstances', 'otherHazardousSubstances', 'extinguishingAgents', 'rawMaterials', 'recycledContent', 'certifications', 'images']);
// 重量/电压/容量/能量支持公差文本（如 60（+/-5）），按字符串存储，仅碳足迹仍要求数字
const numericFields = new Set(['carbonFootprintKgCo2e']);
// 碳足迹声明三项：逐键清洗，规则见 shared/carbonFootprint（方法学必须是配置项，日期须为真实日历日期）
const carbonDeclarationKeys = new Set(['carbonFootprintMethodology', 'carbonFootprintDeclarationVersion', 'carbonFootprintDeclarationDate']);
const languageCodes = new Set(LANGUAGE_CODES);
const translatableFields = new Set(TRANSLATABLE_FIELDS);
// 允许自定义图标的板块白名单
const sectionIconSections = new Set(['hazardousSubstances', 'otherHazardousSubstances', 'rawMaterials']);

/** 清洗自定义规格，确保每行只包含成对的名称和值。 */
function cleanCustomSpecifications(value) {
  if (value == null || value === '') return null;
  let parsed = value;
  if (typeof parsed === 'string') {
    try { parsed = JSON.parse(parsed); } catch { throw new HttpError(400, '自定义规格必须为 JSON 数组'); }
  }
  if (!Array.isArray(parsed)) throw new HttpError(400, '自定义规格必须为数组');
  if (parsed.length > 50) throw new HttpError(400, '每种语言最多添加 50 项自定义规格');
  const result = parsed.map((item) => ({
    name: String(item?.name || '').trim(), value: String(item?.value ?? '').trim(),
  }));
  if (result.some((item) => (!item.name && item.value) || (item.name && !item.value))) {
    throw new HttpError(400, '自定义规格的名称和值必须同时填写');
  }
  if (result.some((item) => item.name.length > 120 || item.value.length > 500)) {
    throw new HttpError(400, '自定义规格名称最多 120 字，值最多 500 字');
  }
  return JSON.stringify(result.filter((item) => item.name && item.value));
}

/** 清洗产品图片：仅保留安全的图片 URL，最多 MAX_PRODUCT_IMAGES 张。 */
function cleanProductImages(value) {
  if (value == null || value === '') return null;
  let parsed = value;
  if (typeof parsed === 'string') {
    try { parsed = JSON.parse(parsed); } catch { throw new HttpError(400, '产品图片必须为 URL 数组'); }
  }
  if (!Array.isArray(parsed)) throw new HttpError(400, '产品图片必须为数组');
  const urls = parsed.map((item) => {
    const url = typeof item === 'string' ? item.trim() : String(item?.url || '').trim();
    if (!url) return null;
    if (!/^https?:\/\//i.test(url) && !url.startsWith('/')) throw new HttpError(400, '产品图片地址无效');
    return url;
  }).filter(Boolean);
  if (urls.length > MAX_PRODUCT_IMAGES) throw new HttpError(400, `产品图片最多上传 ${MAX_PRODUCT_IMAGES} 张`);
  return urls.length ? JSON.stringify(urls) : null;
}

/** 清洗板块自定义图标：只保留内置图标 key 或已上传图标地址。 */
function cleanSectionIcons(value) {
  if (value == null || value === '') return null;
  let parsed = value;
  if (typeof parsed === 'string') {
    try { parsed = JSON.parse(parsed); } catch { throw new HttpError(400, '板块图标配置无效'); }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new HttpError(400, '板块图标配置必须为对象');
  const result = {};
  for (const [section, icon] of Object.entries(parsed)) {
    if (!sectionIconSections.has(String(section))) continue;
    if (!icon || typeof icon !== 'object') continue;
    if (icon.type === 'builtin') {
      const key = String(icon.key || '').trim();
      if (!/^[a-z0-9-]{1,40}$/.test(key)) continue;
      result[section] = { type: 'builtin', key };
    } else if (icon.type === 'upload') {
      const url = String(icon.url || '').trim();
      if (!/^https?:\/\//i.test(url) && !url.startsWith('/')) continue;
      result[section] = { type: 'upload', url, name: String(icon.name || '').trim().slice(0, 120) || null };
    }
  }
  return Object.keys(result).length ? JSON.stringify(result) : null;
}

function cleanValueRaw(key, value) {
  if (sectionFields.has(key)) return cleanSectionContent(value);
  if (key === 'images') return cleanProductImages(value);
  if (key === 'sectionIcons') return cleanSectionIcons(value);
  if (key === 'inheritedFields') {
    // 未传（新建产品 / 预置示例 / 模板打底 / Excel 导入）时默认全部引用企业统一配置；
    // 传了数组（含空数组）以传入为准，空数组是企业明确改成了「本产品自定义」
    if (value == null || value === '') return JSON.stringify(defaultInheritedFields());
    return JSON.stringify(parseInheritedFields(value));
  }
  if (key === 'brandMode') {
    // 未传（历史表单 / 模板预设）时按沿用企业品牌
    if (value == null || value === '') return DEFAULT_BRAND_MODE;
    const mode = String(value).trim();
    if (!BRAND_MODE_VALUES.includes(mode)) throw new HttpError(400, '品牌显示方式无效');
    return mode;
  }
  if (key === 'brandCustom') {
    const text = String(value ?? '').trim();
    if (text.length > MAX_BRAND_CUSTOM_LENGTH) throw new HttpError(400, `自定义品牌最多 ${MAX_BRAND_CUSTOM_LENGTH} 字`);
    return text || null;
  }
  // 布尔开关统一存 0/1，否则默认分支会把 true 变成字符串 "true"
  if (key === 'docEnabled') return value === true || value === 1 || value === '1' ? 1 : 0;
  // 声明文件是否盖章：企业上传电子章后默认盖章；请求里没带（导入、模板、旧版页面缓存）时保持默认
  if (key === 'docStampEnabled') return value == null ? 1 : value === true || value === 1 || value === '1' ? 1 : 0;
  // DoC 所选签名：正整数或空；是否属于本企业在保存时另行校验
  if (key === 'docSignatureId') return Number.isInteger(value) && value > 0 ? value : null;
  // 信息总览展示的标签版式：正整数或空
  if (key === 'labelTemplateId') {
    const id = Number(value);
    return value != null && value !== '' && Number.isSafeInteger(id) && id > 0 ? id : null;
  }
  if (key === 'customSpecifications') return cleanCustomSpecifications(value);
  if (carbonDeclarationKeys.has(key)) return cleanCarbonDeclaration(key, value);
  if (key === 'recycledMetals') {
    const result = normalizeRecycledMetals(value);
    if (!result.ok) throw new HttpError(400, result.error);
    return result.value ? JSON.stringify(result.value) : null;
  }
  if (jsonFields.has(key)) {
    let parsed = value;
    if (typeof parsed === 'string' && parsed.trim()) {
      try { parsed = JSON.parse(parsed); } catch { parsed = parsed.split(/[，,；;\n]/).map((item) => item.trim()).filter(Boolean); }
    }
    return parsed == null ? null : JSON.stringify(Array.isArray(parsed) ? parsed : []);
  }
  if (numericFields.has(key)) {
    if (value === '' || value == null) return null;
    if (!Number.isFinite(Number(value))) throw new HttpError(400, `${key} 必须为数字`);
    return Number(value);
  }
  return value === '' || value == null ? null : String(value).trim();
}

/** 清洗碳足迹声明的单个键：统一走声明级校验，保证三条规则与 shared 完全一致。 */
function cleanCarbonDeclaration(key, value) {
  const result = normalizeCarbonDeclaration({ [key]: value });
  if (!result.ok) throw new HttpError(400, result.error);
  return result.values[key];
}

/** 字段清洗入口：统一把不换行空格还原为普通空格，避免公开页文字溢出区块。 */
export function cleanValue(key, value) {
  return normalizeSpacesDeep(cleanValueRaw(key, value));
}

export function cleanTranslations(value) {
  if (value == null || value === '') return null;
  let source = value;
  if (typeof source === 'string') {
    try { source = JSON.parse(source); } catch { throw new HttpError(400, 'translations 必须为有效的 JSON 对象'); }
  }
  if (!source || typeof source !== 'object' || Array.isArray(source)) throw new HttpError(400, 'translations 必须为对象');
  const result = {};
  for (const [lang, fields] of Object.entries(source)) {
    if (lang === 'zh') continue;
    if (!languageCodes.has(lang)) throw new HttpError(400, `不支持的语言代码：${lang}`);
    if (!fields || typeof fields !== 'object' || Array.isArray(fields)) throw new HttpError(400, `${lang} 翻译内容必须为对象`);
    const cleaned = {};
    for (const [key, fieldValue] of Object.entries(fields)) {
      if (!translatableFields.has(key)) continue;
      const value = cleanValue(key, fieldValue);
      cleaned[key] = (jsonFields.has(key) || sectionFields.has(key)) && typeof value === 'string' ? JSON.parse(value) : value;
    }
    result[lang] = cleaned;
  }
  return JSON.stringify(result);
}

/** 清洗并持久化产品表单允许字段。 */
/**
 * 落库为 VARCHAR 的文本字段及其字数上限（与 schema.sql 的列宽一致）。
 * 超长时 MySQL 会抛 Data too long 并变成 500「服务器处理失败」，这里提前拦下并指明是哪个字段；
 * 只校验中文主字段（各语言译文存 JSON，不受列宽限制）。
 */
export const TEXT_FIELD_LIMITS = {
  productName: [190, '产品名称'], productNameEn: [190, '产品名称（英文）'], internalName: [190, '对内命名'], customerName: [190, '客户名称'],
  model: [120, '产品型号'], batchNo: [120, '生产批次'], customerOrderNo: [120, '订单号'], category: [120, '电池类别'],
  productType: [190, '产品类型'], chemistry: [190, '化学体系'], manufacturingDate: [120, '制造日期'],
  manufacturePlace: [500, '制造地点'], serialNo: [120, '序列号'], version: [80, '法规信息版本'],
  weightG: [80, '重量'], nominalVoltage: [80, '标称电压'], capacityMah: [80, '额定容量'], energyWh: [80, '额定能量'],
  dimensions: [120, '尺寸'], inpNo: [120, 'INP 编号'], reportNo: [190, '主报告编号'], cycleLife: [190, '循环寿命'],
  chargeCurrent: [120, '标准充电电流'], dischargeCurrent: [120, '标准放电电流'],
  maxChargeCurrent: [120, '最大充电电流'], maxDischargeCurrent: [120, '最大放电电流'],
  chargeCutoffVoltage: [120, '充电截止电压'], dischargeCutoffVoltage: [120, '放电截止电压'],
  chargeTemp: [120, '充电温度范围'], dischargeTemp: [120, '放电温度范围'], storageTemp: [120, '储存温度范围'],
  thicknessExpansion: [120, '厚度膨胀'],
};

/** 文本字段超过列宽时抛 400，错误信息指明字段与上限。 */
export function assertTextFieldLengths(data) {
  for (const [key, column] of Object.entries(productFields)) {
    const limit = TEXT_FIELD_LIMITS[key];
    if (!limit) continue;
    const value = data[column];
    if (typeof value === 'string' && value.length > limit[0]) {
      throw new HttpError(400, `「${limit[1]}」最多 ${limit[0]} 个字，当前 ${value.length} 个字，请精简后再保存`);
    }
  }
  return data;
}

export function productPayload(body, requireIdentity = true) {
  if (requireIdentity && (!String(body.productName || '').trim() || !String(body.model || '').trim())) {
    throw new HttpError(400, '产品名称和型号为必填项');
  }
  const data = {};
  for (const [key, column] of Object.entries(productFields)) {
    if (key !== 'translations') data[column] = cleanValue(key, body[key]);
  }
  assertTextFieldLengths(data);
  // DoC 在线生成默认关闭，产品编辑页打开「符合性声明」区块的开关后才开启
  if (data.doc_enabled === undefined) data.doc_enabled = 0;
  // 品牌显示：只有自定义方式需要（且必须）填写品牌名称，其它方式不保留自定义值
  if (data.brand_mode === undefined) data.brand_mode = DEFAULT_BRAND_MODE;
  if (data.brand_mode !== 'custom') data.brand_custom = null;
  else if (!data.brand_custom) throw new HttpError(400, '请填写自定义品牌名称');
  data.translations = cleanTranslations(body.translations);
  const translations = parseJson(data.translations, {});
  // 普通批次号、订单号、序列号和具体日期各语言通用：这几栏不是说明文字时，清掉各语言残留的译文，公开页统一显示填写的内容本身
  let stripped = false;
  for (const [field, column] of [['batchNo', 'batch_no'], ['customerOrderNo', 'customer_order_no'], ['serialNo', 'serial_no'], ['manufacturingDate', 'manufacturing_date']]) {
    if (isAutoTranslatableField(field, data[column])) continue;
    for (const fields of Object.values(translations)) {
      if (fields && Object.hasOwn(fields, field)) { delete fields[field]; stripped = true; }
    }
  }
  if (stripped) data.translations = JSON.stringify(translations);
  // 后台编辑器只写 translations.en.productName；MCP / 批量修复显式写 productNameEn。
  // 显式写了 productNameEn 时以它为准并同步英文译文，避免整体回传的旧译文把新英文名覆盖回去
  // （表现为接口返回 saved、lockVersion 递增，但回读仍是旧值）。未显式写时仍保留编辑器的人工译文。
  if (Object.hasOwn(body, 'productNameEn')) {
    if (data.product_name_en) translations.en = { ...translations.en, productName: data.product_name_en };
    else if (translations.en) {
      const { productName: _oldEnglishName, ...restEnglish } = translations.en;
      translations.en = restEnglish;
    }
    data.translations = JSON.stringify(translations);
  } else if (translations.en?.productName) {
    data.product_name_en = translations.en.productName;
  } else if (data.product_name_en) {
    translations.en = { ...translations.en, productName: data.product_name_en };
    data.translations = JSON.stringify(translations);
  }
  return data;
}

/** 将数据库记录转换为前端 camelCase，并解析 JSON 字段。 */
export function serializeProduct(row) {
  const result = {};
  for (const [key, value] of Object.entries(row)) {
    const camel = key.replace(/_([a-z])/g, (_, char) => char.toUpperCase());
    result[camel] = value;
  }
  for (const key of jsonFields) result[key] = parseJson(result[key], []);
  // 钴锂镍铅再生料比例是对象而非数组，单独解析
  result.recycledMetals = parseJson(result.recycledMetals, {});
  // 板块自定义图标是对象（按板块 key），单独解析
  result.sectionIcons = parseJson(result.sectionIcons, {});
  // 引用企业统一配置的板块：统一为固定顺序的数组
  result.inheritedFields = parseInheritedFields(result.inheritedFields);
  // 品牌显示方式：历史数据未设置时按沿用企业品牌
  result.brandMode = BRAND_MODE_VALUES.includes(result.brandMode) ? result.brandMode : DEFAULT_BRAND_MODE;
  result.docEnabled = Boolean(Number(result.docEnabled || 0));
  result.docSignatureId = Number(result.docSignatureId) > 0 ? Number(result.docSignatureId) : null;
  // 产品是否盖章：企业上传电子章后默认盖章；只有产品行有这一列
  if ('doc_stamp_enabled' in row) result.docStampEnabled = Boolean(Number(result.docStampEnabled ?? 1));
  // 只有产品行有这一列：二维码、附件等行经过这里时不要凭空带上这个字段
  if ('label_template_id' in row) result.labelTemplateId = Number(result.labelTemplateId) > 0 ? Number(result.labelTemplateId) : null;
  result.translations = parseJson(result.translations, {});
  // 板块内容：解析为 {mode,html}|{mode,items}，兼容历史纯字符串/数组负载
  for (const key of sectionFields) result[key] = normalizeSectionContent(result[key]);
  for (const fields of Object.values(result.translations)) {
    if (!fields || typeof fields !== 'object') continue;
    for (const key of sectionFields) {
      if (fields[key] != null) fields[key] = normalizeSectionContent(fields[key]);
    }
  }
  if (result.productNameEn && !result.translations.en?.productName) {
    result.translations.en = { ...result.translations.en, productName: result.productNameEn };
  }
  return result;
}

/**
 * 列表翻译列 hover 用：按语言选项顺序返回已有实际译文的语言代码（不含中文）。
 * 只有该语言下至少一个可翻译字段有内容才算已翻译，避免出现空壳语言对象。
 */
export function collectTranslatedLanguages(translations) {
  if (!translations || typeof translations !== 'object' || Array.isArray(translations)) return [];
  return LANGUAGE_CODES.filter((code) => {
    if (code === 'zh') return false;
    const fields = translations[code];
    if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return false;
    return TRANSLATABLE_FIELDS.some((field) => {
      const value = fields[field];
      return isSectionField(field) ? sectionHasContent(value) : hasTranslatableContent(value);
    });
  });
}

/** 生成已发布内容快照：后续编辑期间，公开页继续展示本次快照内容。 */
export function buildPublishedPayload(product, attachments = []) {
  const serialized = serializeProduct(product);
  delete serialized.publishedPayload;
  delete serialized.publishedVersionNo;
  // 对内命名、客户名称与父子关系只用于后台管理，不进入对外发布快照
  delete serialized.internalName;
  delete serialized.customerName;
  delete serialized.parentProductId;
  return JSON.stringify({
    product: serialized,
    attachments: attachments.map(serializeProduct),
    publishedAt: new Date().toISOString(),
  });
}

export async function insertProduct(tx, companyId, userId, data, status = 'draft') {
  const columns = Object.keys(data);
  const result = await tx.query(
    `INSERT INTO products(company_id,status,created_by,updated_by,${columns.join(',')})
     VALUES(?,?,?,?,${columns.map(() => '?').join(',')})`,
    [companyId, status, userId, userId, ...Object.values(data)]);
  return result.insertId;
}

/**
 * 产品下拉选项（号段、核验、动态记录等管理页共用）：只返回本企业未删除产品的 id 与展示名，
 * 不受列表接口每页 10 条的限制；上限 500 防止极端情况下响应过大。
 */
export async function listProductOptions(companyId, executor = runQuery) {
  const rows = await executor(
    `SELECT id,product_name,model,batch_no FROM products
     WHERE company_id=? AND deleted_at IS NULL ORDER BY id DESC LIMIT 500`,
    [companyId]);
  return rows.map((row) => ({
    id: row.id,
    label: `${row.product_name} / ${row.model}${row.batch_no ? ` / ${row.batch_no}` : ''}`,
  }));
}
