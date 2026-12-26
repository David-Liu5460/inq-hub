import { Router } from 'express';
import { query } from '../db.js';
import { authenticate, companyContext, requirePermission } from '../middleware/auth.js';
import { LIMITS, labelLanguageOf, labelSourceOfTrace, sanitizeElements } from '../../../shared/labelModel.js';
import { traceStatusCondition } from '../services/traceRecycleBin.js';
import { domainSettingsByCompanyId } from '../services/customDomains.js';
import { asyncHandler, HttpError, parseJson } from '../utils.js';

const router = Router();
router.use(authenticate, companyContext);
// 标签二维码编码的链接：域名随企业（已验证企业域名优先），与二维码列表里的链接保持一致
const traceUrl = (origin, token) => `${origin}/trace/${token}`;

// 标签只保存版式，不保存与产品 / 二维码的关联：
// - 公开档案「信息总览」展示哪个版式由产品决定（products.label_template_id，在产品编辑页选择）；
// - 打印标签时在二维码列表里临时选择版式，按该二维码所属产品的信息渲染，不留任何关联记录
const asRow = (row) => ({
  id: row.id,
  name: row.name,
  widthMm: Number(row.width_mm),
  heightMm: Number(row.height_mm),
  updatedAt: row.updated_at,
  deletedAt: row.deleted_at || null,
});

const sizeMm = (value, label) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < LIMITS.minMm || parsed > LIMITS.maxMm) {
    throw new HttpError(400, `${label}需在 ${LIMITS.minMm}–${LIMITS.maxMm} mm 之间`);
  }
  return Math.round(parsed * 100) / 100;
};

/** 校验并归一化请求体里出现的字段；partial 模式下只校验传入的字段。 */
function labelFields(body, { partial = false } = {}) {
  const source = body && typeof body === 'object' ? body : {};
  const fields = {};
  if (!partial || source.name !== undefined) {
    const name = String(source.name ?? '').trim();
    if (!name) throw new HttpError(400, '请输入排版名称');
    if (name.length > 120) throw new HttpError(400, '排版名称不能超过 120 个字符');
    fields.name = name;
  }
  if (!partial || source.widthMm !== undefined) fields.widthMm = sizeMm(source.widthMm, '标签宽度');
  if (!partial || source.heightMm !== undefined) fields.heightMm = sizeMm(source.heightMm, '标签高度');
  if (!partial || source.elements !== undefined) fields.elements = sanitizeElements(source.elements);
  return fields;
}

async function loadTemplate(req) {
  const rows = await query('SELECT * FROM label_templates WHERE id=? AND company_id=? AND deleted_at IS NULL', [req.params.id, req.company.id]);
  if (!rows.length) throw new HttpError(404, '排版不存在');
  return rows[0];
}

// 每个企业最多 LIMITS.maxTemplates 个排版，列表不分页一次返回全部（通用分页每页上限 10，按页取会漏掉较早的排版）
router.get('/', asyncHandler(async (req, res) => {
  // statuses=deleted 查看回收站；默认只看正常排版
  const filter = traceStatusCondition(req.query.statuses, 'lt');
  const rows = await query(`SELECT lt.id,lt.name,lt.width_mm,lt.height_mm,lt.updated_at,lt.deleted_at,JSON_LENGTH(lt.elements) AS element_count
    FROM label_templates lt WHERE lt.company_id=? AND ${filter} ORDER BY lt.updated_at DESC, lt.id DESC`,
    [req.company.id]);
  // 在「信息总览」里使用这些版式的产品（在产品编辑页选择），供管理列表展示「被哪些产品使用」
  const ids = rows.map((row) => row.id);
  const placeholders = ids.map(() => '?').join(',');
  // 同一企业最多几千个产品，明细只取最近更新的 200 个，总数单独统计
  const [refs, counts] = ids.length ? await Promise.all([
    query(
      `SELECT p.label_template_id,p.id,p.model,p.product_name,p.internal_name,p.parent_product_id
       FROM products p
       WHERE p.company_id=? AND p.deleted_at IS NULL AND p.label_template_id IN (${placeholders}) ORDER BY p.updated_at DESC, p.id DESC LIMIT 200`,
      [req.company.id, ...ids]),
    query(
      `SELECT p.label_template_id,COUNT(*) AS total FROM products p
       WHERE p.company_id=? AND p.deleted_at IS NULL AND p.label_template_id IN (${placeholders}) GROUP BY p.label_template_id`,
      [req.company.id, ...ids]),
  ]) : [[], []];
  const usedBy = {};
  const usedCount = {};
  for (const row of refs) {
    // 子产品与主产品型号相同，用对内命名区分
    (usedBy[row.label_template_id] ||= []).push({
      id: row.id,
      model: row.model,
      name: row.parent_product_id ? row.internal_name : row.product_name,
      isChild: Boolean(row.parent_product_id),
    });
  }
  for (const row of counts) usedCount[Number(row.label_template_id)] = Number(row.total);
  res.json({
    items: rows.map((row) => ({
      ...asRow(row),
      elementCount: row.element_count,
      usedBy: usedBy[row.id] || [],
      usedCount: usedCount[Number(row.id)] || 0,
    })),
    total: rows.length,
    limit: LIMITS.maxTemplates,
  });
}));

/** 下拉选项用的轻量列表：产品编辑页选「信息总览」的版式、二维码列表「打印标签」选版式；每个企业最多 30 个排版，不分页。 */
router.get('/options', asyncHandler(async (req, res) => {
  const rows = await query(
    'SELECT id,name,width_mm,height_mm,updated_at FROM label_templates WHERE company_id=? AND deleted_at IS NULL ORDER BY updated_at DESC, id DESC',
    [req.company.id]);
  res.json(rows.map((row) => ({
    id: row.id,
    name: row.name,
    widthMm: Number(row.width_mm),
    heightMm: Number(row.height_mm),
    updatedAt: row.updated_at,
  })));
}));

/** 标签占位符用到的产品字段（含品牌设置：{品牌} 按产品的品牌设置取值）。查询里产品表的别名固定为 p。 */
const PRODUCT_COLUMNS = 'p.id,p.model,p.product_name,p.product_name_en,p.internal_name,p.batch_no,p.customer_order_no,p.manufacturing_date,p.manufacture_place,p.category,p.serial_no,p.chemistry,p.nominal_voltage,p.capacity_mah,p.energy_wh,p.weight_g,p.extinguishing_agents,p.raw_materials,p.hazardous_substances,p.certifications,p.brand_mode,p.brand_custom,p.parent_product_id';
/** 标签会用到的可翻译字段：其它字段的译文不下发（整列译文含全部语言的富文本板块，几百个产品一起返回太大）。 */
const LABEL_TRANSLATED_FIELDS = ['productName', 'category', 'manufacturePlace', 'extinguishingAgents', 'rawMaterials', 'hazardousSubstances'];
/** 标签的语言：标签只支持中文和英文（labelLanguageOf），其它语言代码按中文。 */
const labelLanguage = labelLanguageOf;
/**
 * 英文标签只带英文译文里、标签会用到的字段，结构与产品的 translations 相同（{ 语言: { 字段: 译文 } }）；中文标签不需要译文。
 */
const labelTranslationsSql = (language) => (language === 'en'
  ? `JSON_OBJECT('en', JSON_OBJECT(${LABEL_TRANSLATED_FIELDS
    .map((field) => `'${field}', JSON_EXTRACT(p.translations, '$."en"."${field}"')`).join(',')}))`
  : 'NULL');
/** 产品行 → 占位符取值用的产品资料（字段名与产品接口一致）。 */
const asLabelProduct = (row) => {
  const translations = {};
  // mysql2 已把 JSON 列解析成对象；个别环境下拿到字符串时再解析一次
  const parsed = typeof row.label_translations === 'string' ? parseJson(row.label_translations, null) : row.label_translations;
  for (const [code, fields] of Object.entries(parsed || {})) {
    const kept = Object.fromEntries(Object.entries(fields || {}).filter(([, value]) => value != null));
    if (Object.keys(kept).length) translations[code] = kept;
  }
  return {
    id: row.id,
    model: row.model,
    productName: row.product_name,
    productNameEn: row.product_name_en,
    internalName: row.internal_name,
    batchNo: row.batch_no,
    customerOrderNo: row.customer_order_no,
    manufacturingDate: row.manufacturing_date,
    manufacturePlace: row.manufacture_place,
    category: row.category,
    serialNo: row.serial_no,
    chemistry: row.chemistry,
    nominalVoltage: row.nominal_voltage,
    capacityMah: row.capacity_mah,
    energyWh: row.energy_wh,
    weightG: row.weight_g,
    extinguishingAgents: parseJson(row.extinguishing_agents, null),
    rawMaterials: parseJson(row.raw_materials, null),
    hazardousSubstances: parseJson(row.hazardous_substances, null),
    certifications: parseJson(row.certifications, null),
    translations,
    brandMode: row.brand_mode,
    brandCustom: row.brand_custom,
    parentProductId: row.parent_product_id,
  };
};
/** 标签占位符用到的企业公开资料字段，与公开档案「制造商」展示的口径一致。 */
const COMPANY_COLUMNS = 'name,name_en,brand,address,address_en,postal_code,phone,contact_person,contact_person_en,email,website';
const asCompany = (row) => (row ? {
  name: row.name,
  nameEn: row.name_en,
  brand: row.brand,
  address: row.address,
  addressEn: row.address_en,
  postalCode: row.postal_code,
  phone: row.phone,
  contactPerson: row.contact_person,
  contactPersonEn: row.contact_person_en,
  email: row.email,
  website: row.website,
} : null);

/**
 * 排版页顶部的「预览产品」下拉：只取占位符需要的几个字段，不走产品列表的统计查询。
 * language：标签的语言，只有 zh（默认）和 en；英文时带上英文译文，标签按所选语言填充占位符。
 */
router.get('/products', asyncHandler(async (req, res) => {
  const language = labelLanguage(req.query.language);
  const rows = await query(
    `SELECT ${PRODUCT_COLUMNS}, ${labelTranslationsSql(language)} AS label_translations FROM products p
     WHERE p.company_id=? AND p.deleted_at IS NULL ORDER BY p.updated_at DESC LIMIT 500`,
    [req.company.id]);
  res.json(rows.map(asLabelProduct));
}));

/**
 * 当前企业的公开资料：标签里「企业信息 / 联系方式」类占位符的取值来源。
 * 必须注册在 /:id 之前，否则会被当成排版 id。
 */
router.get('/company', asyncHandler(async (req, res) => {
  const rows = await query(`SELECT ${COMPANY_COLUMNS} FROM companies WHERE id=?`, [req.company.id]);
  res.json(asCompany(rows[0]));
}));

/** 某产品已签发的追溯码：二维码元素选择「产品追溯链接」时，前端据此取该产品的型号二维码。 */
router.get('/products/:id/traces', asyncHandler(async (req, res) => {
  const productId = Number(req.params.id);
  if (!Number.isSafeInteger(productId) || productId < 1) throw new HttpError(400, '产品参数无效');
  const products = await query('SELECT id FROM products WHERE id=? AND company_id=? AND deleted_at IS NULL', [productId, req.company.id]);
  if (!products.length) throw new HttpError(404, '产品不存在');
  const rows = await query('SELECT id,type,trace_value,token FROM traces WHERE product_id=? AND company_id=? AND deleted_at IS NULL ORDER BY id DESC LIMIT 200', [productId, req.company.id]);
  const { traceOrigin } = await domainSettingsByCompanyId(query, req.company.id);
  res.json(rows.map((row) => ({ id: row.id, type: row.type, traceValue: row.trace_value, url: traceUrl(traceOrigin, row.token) })));
}));

/**
 * 排版页从二维码列表进入时（?trace=二维码 id）锁定这张二维码：
 * 返回它的维度值、追溯链接、所属产品与企业信息，占位符按它填充，「产品追溯链接」固定编码它的链接；
 * overviewTemplateId 是所属产品在「信息总览」里选定的版式（没有为 null），打印弹窗默认选用它。
 * 路径形如 /labels/traces/5，必须注册在 /:id 之前，否则会被当成排版 id。
 */
router.get('/traces/:id', asyncHandler(async (req, res) => {
  const traceId = Number(req.params.id);
  if (!Number.isSafeInteger(traceId) || traceId < 1) throw new HttpError(400, '二维码参数无效');
  const language = labelLanguage(req.query.language);
  const rows = await query(
    `SELECT t.id,t.product_id,t.type,t.trace_value,t.token,p.label_template_id AS overview_label_template_id,
      c.name,c.name_en,c.brand,c.address,c.address_en,c.postal_code,c.phone,c.contact_person,c.contact_person_en,c.email,c.website,
      ${PRODUCT_COLUMNS}, ${labelTranslationsSql(language)} AS label_translations
     FROM traces t JOIN products p ON p.id=t.product_id AND p.deleted_at IS NULL
     JOIN companies c ON c.id=t.company_id
     WHERE t.id=? AND t.company_id=? AND t.deleted_at IS NULL`, [traceId, req.company.id]);
  if (!rows.length) throw new HttpError(404, '二维码不存在');
  const row = rows[0];
  const { traceOrigin } = await domainSettingsByCompanyId(query, req.company.id);
  res.json({
    ...labelSourceOfTrace({
      ...row, productId: row.product_id, traceValue: row.trace_value, url: traceUrl(traceOrigin, row.token),
      product: asLabelProduct(row),
    }, asCompany(row)),
    overviewTemplateId: Number(row.overview_label_template_id) > 0 ? Number(row.overview_label_template_id) : null,
  });
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const row = await loadTemplate(req);
  res.json({ ...asRow(row), elements: parseJson(row.elements, []) });
}));

router.post('/', requirePermission('edit'), asyncHandler(async (req, res) => {
  const fields = labelFields(req.body);
  const count = await query('SELECT COUNT(*) AS total FROM label_templates WHERE company_id=? AND deleted_at IS NULL', [req.company.id]);
  if (count[0].total >= LIMITS.maxTemplates) throw new HttpError(400, `每个企业最多保存 ${LIMITS.maxTemplates} 个排版，请先删除不用的排版`);
  const result = await query(
    'INSERT INTO label_templates(company_id,name,width_mm,height_mm,elements,created_by) VALUES(?,?,?,?,?,?)',
    [req.company.id, fields.name, fields.widthMm, fields.heightMm, JSON.stringify(fields.elements), req.user.id]);
  res.status(201).json({ id: result.insertId, message: '排版已创建' });
}));

router.put('/:id', requirePermission('edit'), asyncHandler(async (req, res) => {
  const row = await loadTemplate(req);
  const fields = labelFields(req.body, { partial: true });
  if (!Object.keys(fields).length) throw new HttpError(400, '没有需要更新的内容');
  const assignments = [];
  const params = [];
  const columns = { name: 'name', widthMm: 'width_mm', heightMm: 'height_mm' };
  for (const [key, column] of Object.entries(columns)) {
    if (fields[key] === undefined) continue;
    assignments.push(`${column}=?`);
    params.push(fields[key]);
  }
  if (fields.elements !== undefined) { assignments.push('elements=?'); params.push(JSON.stringify(fields.elements)); }
  // 只改名称时也刷新 updated_at，保证列表按最近编辑排序
  params.push(req.params.id, req.company.id);
  await query(`UPDATE label_templates SET ${assignments.join(', ')}, updated_at=NOW() WHERE id=? AND company_id=?`, params);
  res.json({ id: row.id, message: '排版已保存' });
}));

router.delete('/:id', requirePermission('delete'), asyncHandler(async (req, res) => {
  await loadTemplate(req);
  // 保留产品上的选择：公开页校验版式的 deleted_at，删除期间不展示，恢复后自动生效
  await query('UPDATE label_templates SET deleted_at=NOW(),deleted_by=? WHERE id=? AND company_id=? AND deleted_at IS NULL',
    [req.user.id, req.params.id, req.company.id]);
  res.json({ message: '排版已移入回收站，选用它的产品在信息总览里暂时不显示标签；可在列表筛选「已删除」恢复' });
}));

router.post('/:id/restore', requirePermission('delete'), asyncHandler(async (req, res) => {
  const result = await query(
    'UPDATE label_templates SET deleted_at=NULL,deleted_by=NULL WHERE id=? AND company_id=? AND deleted_at IS NOT NULL',
    [req.params.id, req.company.id]);
  if (!result.affectedRows) throw new HttpError(404, '回收站中没有这个排版');
  res.json({ message: '排版已恢复，选用它的产品在信息总览里重新显示标签' });
}));

export default router;
