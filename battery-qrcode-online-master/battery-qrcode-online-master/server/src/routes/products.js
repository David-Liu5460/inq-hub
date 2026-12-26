import { Router } from 'express';
import multer from 'multer';
import ExcelJS from 'exceljs';
import { query, transaction } from '../db.js';
import { authenticate, companyContext, requireActiveSubscription, requireAdmin, requirePermission, requireSvip } from '../middleware/auth.js';
import { DEFAULT_PARENT_INTERNAL_NAME, MAX_CHILD_PRODUCTS, assertTextFieldLengths, assertUniqueTopLevelModel, attachExistingProducts, cleanTranslations, cleanValue, collectTranslatedLanguages, insertProduct, productFields, productPayload, serializeProduct } from '../services/products.js';
import { assertDocSignature } from '../services/docDeclarations.js';
import { createProductTemplate, parseProductWorkbook } from '../services/excel.js';
import { createProductExportWorkbook, parseExportIds } from '../services/productExport.js';
import { assertDocFile, assertPdfFile, decodeUploadName, uploadFile } from '../services/storage.js';
import { attachPreviewUrls } from '../services/previewLinks.js';
import { saveShareSetting, sharePathOf } from '../services/attachmentShare.js';
import { getProductPreviewBase, getProductPreviewData } from '../services/publicTrace.js';
import { traceStatusCondition } from '../services/traceRecycleBin.js';
import { serializeShortLink } from '../services/shortLinks.js';
import { resolveLabelTemplateId } from '../services/labelTemplates.js';
import { traceIdsByType } from '../../../shared/labelModel.js';
import { domainSettingsByCompanyId } from '../services/customDomains.js';
import { asyncHandler, HttpError, pageParams, parseJson } from '../utils.js';
import { SUBSCRIPTION_EXPIRED_SQL } from '../services/subscriptions.js';
import { copyColumnValues, copyProductTranslations, copyTranslatedSource, crossCompanyLinkOverrides, inheritableTranslationStatus, validateCopyTarget } from '../../../shared/productCopy.js';
import { ATTACHMENT_TYPE_VALUES, DOC_REPORT_TYPE, MAX_DOC_ATTACHMENTS, MAX_REPORT_ATTACHMENTS, cleanStandardCertificate } from '../../../shared/productOptions.js';
import { LANGUAGE_CODES, TRANSLATABLE_FIELDS } from '../../../shared/languages.js';
import { BACKGROUND_TRANSLATE_TARGETS, mergeTranslatedSource, pickProductTranslatableSource } from '../../../shared/autoTranslate.js';
import { buildTranslatePlan, isTranslationConfigured, translateProductFields, translateTexts } from '../services/translator.js';
import { keysByLanguage, logEvent, logSystem } from '../services/auditLog.js';
import { getTranslateTask, serializeTranslateTask, startTranslateTask } from '../services/translateTasks.js';
import { buildChineseRepairPayload } from '../services/productRepair.js';
import { assertBatchOperationRefs, normalizeBatchOperations, stripTranslationsForFields, translatableKeysOf } from '../services/productBatchUpdate.js';
import { canAutoPublishFirstVersion, publishProduct, publishProductWithQuery } from '../services/productPublisher.js';
import {
  attachmentsNeedingNameTranslation, hasTranslatableSource, hasUntranslatedSections, incompleteBackgroundLanguages, markProductTranslationsDone,
  queueFillMissingTranslations, queueProductTranslations, shouldQueueTranslations,
} from '../services/productTranslationQueue.js';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 30 * 1024 * 1024, files: 1 } });
router.use(authenticate, companyContext);

/** 产品关联的模板必须属于本企业（与 /import 一致），防止把别家模板 id 挂到自己的产品上；未传返回 null。 */
async function resolveOwnedTemplateId(rawId, companyId) {
  if (rawId == null || rawId === '' || rawId === 0) return null;
  const templateId = Number(rawId);
  if (!Number.isSafeInteger(templateId) || templateId <= 0) throw new HttpError(404, '所选产品模板不存在，请重新选择');
  const rows = await query('SELECT id FROM product_templates WHERE id=? AND company_id=?', [templateId, companyId]);
  if (!rows.length) throw new HttpError(404, '所选产品模板不存在，请重新选择');
  return templateId;
}
// 任何套餐到期后产品内容只读：后台所有产品写操作统一拦截。公开页是否暂停另按公开侧口径判定
// （只有试用到期且未开通会员的企业暂停）。
// GET 类接口（列表、详情、导出、模板下载、翻译任务查询）不受影响。
router.use((req, res, next) => (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)
  ? requireActiveSubscription(req, res, next)
  : next()));

/**
 * 附件变更后，已发布产品标记为有未发布修改：公开页继续展示上一次发布快照，
 * 重新发布后，附件的新增/删除/下载权限才会对外生效。
 */
async function markProductDirty(productId, companyId, executor = query) {
  await executor("UPDATE products SET review_status='unreviewed',review_comment=NULL WHERE id=? AND company_id=? AND status='published'", [productId, companyId]);
}

/** 取出产品表单字段的 camelCase 快照，用于修订历史与回滚。 */
function revisionPayload(row) {
  const payload = {};
  for (const key of Object.keys(productFields)) {
    const column = productFields[key];
    payload[key] = row[column] ?? null;
  }
  return payload;
}

/** 比较两次保存之间发生变化的表单字段（返回 camelCase 字段名）。 */
function changedFieldKeys(row, data) {
  // JSON 字段在详情接口里是对象、在库里是字符串，比较前统一成字符串（键序无关），避免误判为差异
  const stable = (value) => {
    if (Array.isArray(value)) return value.map(stable);
    if (value && typeof value === 'object') {
      const result = {};
      for (const key of Object.keys(value).sort()) result[key] = stable(value[key]);
      return result;
    }
    return value;
  };
  const normalize = (value) => {
    if (value == null) return '';
    if (typeof value === 'object') {
      const keys = Object.keys(value);
      if (!keys.length) return '';
      return JSON.stringify(stable(value));
    }
    const text = String(value).trim();
    if (!text) return '';
    if (text.startsWith('{') || text.startsWith('[')) {
      try {
        const parsed = JSON.parse(text);
        const empty = parsed && typeof parsed === 'object' && !Object.keys(parsed).length;
        return empty ? '' : JSON.stringify(stable(parsed));
      } catch { return text; }
    }
    return text;
  };
  const changed = [];
  for (const [key, column] of Object.entries(productFields)) {
    // 信息总览展示的标签版式保存后实时生效、不进发布快照：不算内容改动，不触发「需重新发布」
    if (key === 'labelTemplateId') continue;
    // 基线也走一遍同一套清洗，避免 JSON 字段因结构差异被误判为「有改动」
    // translations 需要按语言逐字段清洗（板块字段会补齐 mode/items/html 结构），
    // 否则库里旧结构与提交后的新结构永远不同，每次保存都会误判为「有改动」
    let baseline;
    try {
      baseline = normalize(key === 'translations' ? cleanTranslations(row[column]) : cleanValue(key, row[column]));
    } catch { baseline = normalize(row[column]); }
    if (normalize(data[column]) !== baseline) changed.push(key);
  }
  return changed;
}

/** 每个产品保留的版本快照数量上限，超出后自动淘汰最旧的快照。 */
const MAX_PRODUCT_VERSIONS = 20;

/** 由清洗后的提交数据构造 camelCase 快照（存保存后的内容，可直接写回）。 */
function snapshotFromPayload(data) {
  const payload = {};
  for (const [key, column] of Object.entries(productFields)) payload[key] = data[column] ?? null;
  return payload;
}

/**
 * 记录一个版本快照（保存后的内容），并只保留最近 MAX_PRODUCT_VERSIONS 个版本。
 * 版本快照是「远程多版本」的唯一来源：修订历史、列表回退都复用它。
 */
async function recordVersionSnapshot(executor, { companyId, productId, operatorId, data, versionNo, source, changedFields, restoredFromVersion }) {
  const run = typeof executor === 'function' ? executor : executor.query.bind(executor);
  // restoredFromVersion：仅版本回退时填写，记录这一版的内容取自哪个版本号，供版本列表说明「回退到了哪个版本」
  await run(
    'INSERT INTO product_revisions(company_id, product_id, lock_version, version_no, payload, source, changed_fields, operator_id, restored_from_version) VALUES(?,?,?,?,?,?,?,?,?)',
    [companyId, productId, Number(versionNo || 0), Number(versionNo || 0), JSON.stringify(snapshotFromPayload(data)), source, (changedFields || []).join(',') || null, operatorId,
      source === 'restore' && restoredFromVersion ? Number(restoredFromVersion) : null]);
  // 只保留最近 MAX_PRODUCT_VERSIONS 个版本，避免版本表无限膨胀
  await run(
    'DELETE FROM product_revisions WHERE product_id=? AND company_id=? AND id NOT IN (SELECT id FROM (SELECT id FROM product_revisions WHERE product_id=? AND company_id=? ORDER BY id DESC LIMIT ?) AS keep_ids)',
    [productId, companyId, productId, companyId, MAX_PRODUCT_VERSIONS]);
}

/** 清洗附件英文展示名：限长 255，空值统一为 null。 */
function cleanDisplayNameEn(value) {
  if (value == null || value === '') return null;
  return String(value).trim().slice(0, 255) || null;
}

/**
 * 收集待翻译的附件公开展示名：只允许本企业本产品的附件；
 * 默认跳过已填写英文名的附件（覆盖模式下重新翻译）。
 */
async function collectAttachmentTranslations(req, attachments, overwrite = false) {
  if (!Array.isArray(attachments) || !attachments.length) return [];
  if (attachments.length > MAX_REPORT_ATTACHMENTS) throw new HttpError(400, `一次最多翻译 ${MAX_REPORT_ATTACHMENTS} 份附件的展示名`);
  const productId = Number(req.body?.productId);
  if (!Number.isSafeInteger(productId) || productId <= 0) throw new HttpError(400, '缺少产品编号，无法翻译附件展示名');
  const ids = attachments.map((item) => Number(item?.id)).filter((id) => Number.isSafeInteger(id) && id > 0);
  if (!ids.length) return [];
  const rows = await query(
    `SELECT id,display_name,display_name_en FROM attachments WHERE product_id=? AND company_id=? AND deleted_at IS NULL AND id IN (${ids.map(() => '?').join(',')})`,
    [productId, req.company.id, ...ids]);
  const byId = new Map(rows.map((row) => [Number(row.id), row]));
  const items = [];
  for (const attachment of attachments) {
    const id = Number(attachment?.id);
    const row = byId.get(id);
    if (!row) continue;
    const displayName = String(row.display_name || '').trim();
    if (!displayName) continue;
    if (!overwrite && String(row.display_name_en || '').trim()) continue;
    items.push({ id, displayName });
  }
  return items;
}
router.param('id', (req, res, next, id) => {
  if (!/^\d+$/.test(id) || Number(id) <= 0) return next(new HttpError(400, '无效的产品 ID'));
  req.params.id = Number(id);
  return next();
});

// 列表状态筛选项：deleted 用软删除标记判定，edited 是「已发布后又被编辑、存在未发布修改」。
// 各项之间为 OR，可多选；未传任何状态时默认排除回收站中的产品。
const STATUS_FILTERS = {
  draft: "p.status='draft' AND p.deleted_at IS NULL",
  pending: "p.status='pending' AND p.deleted_at IS NULL",
  edited: "p.status='published' AND p.review_status<>'approved' AND p.deleted_at IS NULL",
  published: "p.status='published' AND p.deleted_at IS NULL",
  deleted: 'p.deleted_at IS NOT NULL',
};

/**
 * 「语言翻译」列除状态、进度以外的补充字段：主列表与展开面板的子产品共用同一口径。
 * 状态 / 进度 / 错误提示（translationStatus 等）随产品行序列化带出，这里不重复。
 * @param serialized serializeProduct 的结果
 */
function translationSummary(serialized) {
  return {
    // 按语言选项顺序列出已有实际译文的语言，供列表标签与悬浮明细使用
    translatedLanguages: collectTranslatedLanguages(serialized.translations),
    // 各语言都有译文、但板块里仍残留中文：列表显示「部分未译出」
    untranslatedSections: hasUntranslatedSections(serialized),
    // 仍有未译出字段的语言数：完全没有译文的语言 + 有译文但仍有未译出字段的语言
    incompleteLanguages: incompleteBackgroundLanguages(pickProductTranslatableSource(serialized), serialized.translations).length,
  };
}

/** 产品有没有可翻译的内容：中文正文，或文件名含中文的附件（主动翻译的判断口径，单产品与整族共用）。 */
async function hasAnythingToTranslate(row) {
  if (hasTranslatableSource(serializeProduct(row))) return true;
  const attachments = await query(
    'SELECT id,display_name FROM attachments WHERE product_id=? AND company_id=? AND deleted_at IS NULL',
    [row.id, row.company_id]);
  return attachmentsNeedingNameTranslation(attachments).length > 0;
}

router.get('/', asyncHandler(async (req, res) => {
  const { page, pageSize, offset } = pageParams(req.query);
  const conditions = ['p.company_id=?'];
  const params = [req.company.id];
  // 主列表只展示顶层产品，子产品由展开面板按父产品加载
  const parentId = String(req.query.parentId || '').trim();
  if (parentId) {
    if (!/^\d+$/.test(parentId)) throw new HttpError(400, '父产品参数无效');
    conditions.push('p.parent_product_id=?'); params.push(Number(parentId));
  } else {
    conditions.push('p.parent_product_id IS NULL');
  }
  // 兼容旧的单选 status 参数；多选使用逗号分隔的 statuses
  const requested = String(req.query.statuses || req.query.status || '')
    .split(',').map((item) => item.trim()).filter((item) => STATUS_FILTERS[item]);
  const statuses = [...new Set(requested)];
  conditions.push(statuses.length
    ? `(${statuses.map((key) => STATUS_FILTERS[key]).join(' OR ')})`
    : 'p.deleted_at IS NULL');
  if (req.query.keyword) {
    const selfFields = ['p.model', 'p.product_name', 'p.internal_name', 'p.customer_name', 'p.batch_no', 'p.customer_order_no'];
    const childFields = ['c.model', 'c.product_name', 'c.internal_name', 'c.customer_name', 'c.batch_no', 'c.customer_order_no'];
    conditions.push(`(${selfFields.map((field) => `${field} LIKE ?`).join(' OR ')}
      OR EXISTS(SELECT 1 FROM products c WHERE c.parent_product_id=p.id AND c.deleted_at IS NULL
        AND (${childFields.map((field) => `${field} LIKE ?`).join(' OR ')})))`);
    params.push(...Array(selfFields.length + childFields.length).fill(`%${String(req.query.keyword).trim()}%`));
  }
  const where = conditions.join(' AND ');
  const [rows, count] = await Promise.all([
    query(`SELECT p.*,COALESCE(SUM(t.total_views),0) AS total_views,
      (SELECT COUNT(*) FROM products c WHERE c.parent_product_id=p.id AND c.deleted_at IS NULL) AS child_count,
      (SELECT COUNT(*) FROM products c WHERE c.parent_product_id=p.id AND c.status='published' AND c.review_status<>'approved' AND c.deleted_at IS NULL) AS child_edited_count,
      (SELECT COUNT(*) FROM traces tc WHERE tc.product_id=p.id AND tc.deleted_at IS NULL) AS trace_count,
      EXISTS(SELECT 1 FROM product_versions pv WHERE pv.product_id=p.id AND pv.version_no<p.published_version_no) AS has_previous_version
      FROM products p LEFT JOIN traces t ON t.product_id=p.id WHERE ${where}
      GROUP BY p.id ORDER BY p.updated_at DESC,p.id DESC LIMIT ? OFFSET ?`, [...params, pageSize, offset]),
    query(`SELECT COUNT(*) AS total FROM products p WHERE ${where}`, params),
  ]);
  const ids = rows.map((row) => row.id);
  const today = ids.length ? await query(
    `SELECT t.product_id,COALESCE(SUM(v.views),0) AS today_views FROM traces t
     JOIN trace_visit_daily v ON v.trace_id=t.id AND v.visit_date=CURDATE()
     WHERE t.product_id IN (${ids.map(() => '?').join(',')}) GROUP BY t.product_id`, ids) : [];
  const todayMap = Object.fromEntries(today.map((item) => [item.product_id, item.today_views]));
  const items = rows.map((row) => {
    const serialized = serializeProduct(row);
    const item = {
      ...serialized,
      todayViews: todayMap[row.id] || 0,
      hasPublishedVersion: Boolean(row.published_payload),
      hasPreviousVersion: Boolean(row.has_previous_version),
      childEditedCount: Number(row.child_edited_count || 0),
      ...translationSummary(serialized),
    };
    delete item.publishedPayload;
    delete item.publishedVersionNo;
    return item;
  });
  res.json({ items, total: count[0].total, page, pageSize });
}));

router.get('/options', asyncHandler(async (req, res) => {
  const rows = await query(
    `SELECT id,parent_product_id,product_name,internal_name,customer_name,model,batch_no,customer_order_no FROM products
     WHERE company_id=? AND deleted_at IS NULL AND published_payload IS NOT NULL ORDER BY updated_at DESC LIMIT 1000`, [req.company.id]);
  // 子产品与父产品型号往往相同，用对内命名区分，避免二维码选错公开内容
  res.json(rows.map((row) => {
    const item = serializeProduct(row);
    item.displayName = `${item.internalName ? `${item.internalName} · ` : ''}${item.model} · ${item.productName}${item.parentProductId ? '（子产品）' : ''}`;
    return item;
  })); // 非分页选项，最多 1000 条用于二维码生成选择
}));

/**
 * 批量导出所选产品：Excel 含可点击公开链接与二维码图片，并附全部二维码明细。与页面批量操作栏一致，仅管理员或有发布权限的成员可用。
 * 勾选的是主产品时，它的子产品（以及各自的全部二维码）一并导出：同族产品的二维码不会因为只能勾选主产品而漏掉。
 */
router.get('/export', requirePermission('publish'), asyncHandler(async (req, res) => {
  const ids = parseExportIds(req.query.ids);
  const placeholders = ids.map(() => '?').join(',');
  const selected = `id IN (${placeholders})`;
  const withChildren = `(${selected} OR parent_product_id IN (${placeholders}))`;
  const [products, traces] = await Promise.all([
    // 同一族排在一起：主产品在前，它的子产品紧随其后
    query(`SELECT id,parent_product_id,internal_name,customer_name,product_name,model,batch_no,customer_order_no,status FROM products
      WHERE company_id=? AND deleted_at IS NULL AND ${withChildren} ORDER BY COALESCE(parent_product_id,id),id`,
    [req.company.id, ...ids, ...ids]),
    query(`SELECT t.id,t.product_id,t.company_id,t.type,t.trace_value,t.token,t.short_link_enabled FROM traces t
      JOIN products p ON p.id=t.product_id AND p.deleted_at IS NULL
      WHERE t.company_id=? AND t.deleted_at IS NULL AND (p.id IN (${placeholders}) OR p.parent_product_id IN (${placeholders}))
      ORDER BY t.product_id,t.id`,
    [req.company.id, ...ids, ...ids]),
  ]);
  if (!products.length) throw new HttpError(404, '未找到所选产品');
  // 链接域名随企业：已验证企业域名的企业，导出的链接与二维码用企业域名
  const { traceOrigin, shortLinkOrigin } = await domainSettingsByCompanyId(query, req.company.id);
  const workbook = await createProductExportWorkbook({ products, traces, appUrl: traceOrigin, shortLinkOrigin });
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="battery-products-export.xlsx"');
  await workbook.xlsx.write(res);
  res.end();
}));

/** 发布效果预览的数据基座：与公开页共用 readPublicProduct；新建产品只返回企业公开资料。 */
router.get('/preview', asyncHandler(async (req, res) => {
  const raw = req.query.productId;
  if (raw == null || raw === '') return res.json(await getProductPreviewBase(req.company.id));
  const productId = Number(raw);
  if (!Number.isSafeInteger(productId) || productId <= 0) throw new HttpError(400, '产品参数无效');
  return res.json(await getProductPreviewData({ productId, companyId: req.company.id }));
}));

/**
 * 后台预览里「信息总览」展示的标签版式。与公开页的 /public/trace/:token/label 的区别：
 * 版式按表单当前选的版式 id 取（开关打开、换了版式后不用先保存就能预览），占位符取值由前端按
 * 预览里正在编辑的产品信息计算，所以这里只下发版式和追溯链接。只接受本企业未删除的版式。
 */
router.get('/preview/label', asyncHandler(async (req, res) => {
  const templateId = Number(req.query.templateId);
  if (!Number.isSafeInteger(templateId) || templateId <= 0) throw new HttpError(400, '版式参数无效');
  const templates = await query('SELECT elements,width_mm,height_mm FROM label_templates WHERE id=? AND company_id=? AND deleted_at IS NULL', [templateId, req.company.id]);
  if (!templates.length) throw new HttpError(404, '标签版式不存在');
  // 与预览数据基座一致：按产品最新的一张正常二维码生成「产品追溯链接」；产品还没有二维码时链接留空，预览里不画追溯二维码
  let traceUrl = '';
  let traceType = 'model';
  const productId = Number(req.query.productId);
  if (Number.isSafeInteger(productId) && productId > 0) {
    const traces = await query(
      'SELECT t.token,t.type FROM traces t JOIN products p ON p.id=t.product_id WHERE t.product_id=? AND p.company_id=? AND t.deleted_at IS NULL ORDER BY t.id DESC LIMIT 1',
      [productId, req.company.id]);
    if (traces.length) {
      const { traceOrigin } = await domainSettingsByCompanyId(query, req.company.id);
      traceUrl = `${traceOrigin}/trace/${encodeURIComponent(traces[0].token)}`;
      traceType = traces[0].type;
    }
  }
  res.json({
    elements: parseJson(templates[0].elements, []),
    widthMm: Number(templates[0].width_mm),
    heightMm: Number(templates[0].height_mm),
    traceUrlById: { 1: traceUrl },
    traceIdByType: traceIdsByType([{ id: 1, type: traceType }]),
  });
}));

router.get('/import/template', asyncHandler(async (req, res) => {
  const workbook = createProductTemplate();
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="battery-product-import-template.xlsx"');
  await workbook.xlsx.write(res);
  res.end();
}));

router.post('/import', requirePermission('edit'), upload.single('file'), asyncHandler(async (req, res) => {
  if (!req.file) throw new HttpError(400, '请选择 Excel 文件');
  // 通用内容（规格条目、材料、认证、安全与合规说明等）由产品模板承载，导入必须选定模板。
  const templateId = Number(req.body.templateId);
  if (!Number.isSafeInteger(templateId) || templateId <= 0) {
    throw new HttpError(400, '请先选择产品模板；如还没有模板，请到「产品模板」页先创建一个');
  }
  const [template] = await query('SELECT id,name,payload FROM product_templates WHERE id=? AND company_id=?', [templateId, req.company.id]);
  if (!template) throw new HttpError(404, '所选产品模板不存在，请重新选择');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(req.file.buffer);
  const records = parseProductWorkbook(workbook, parseJson(template.payload, {}));
  const importedModels = records.map((row) => String(row.model || '').trim()).filter(Boolean);
  const repeatedInFile = [...new Set(importedModels.filter((model, index) => importedModels.findIndex((item) => item.toLowerCase() === model.toLowerCase()) !== index))];
  const uniqueModels = [...new Set(importedModels.map((model) => model.toLowerCase()))];
  const existing = uniqueModels.length ? await query(
    `SELECT model,product_name FROM products WHERE company_id=? AND parent_product_id IS NULL AND deleted_at IS NULL
     AND LOWER(TRIM(model)) IN (${uniqueModels.map(() => '?').join(',')})`,
    [req.company.id, ...uniqueModels]) : [];
  if (repeatedInFile.length || existing.length) {
    throw new HttpError(400, '存在重复型号，未导入任何产品', [
      ...repeatedInFile.map((model) => `Excel 中型号「${model}」重复`),
      ...existing.map((row) => `型号「${row.model}」已存在主产品「${row.product_name}」，请在产品列表中展开该产品添加子产品`),
    ]);
  }
  const createdIds = [];
  await transaction(async (tx) => {
    for (const data of records) {
      if (!data.internal_name) data.internal_name = DEFAULT_PARENT_INTERNAL_NAME;
      // insertProduct 按 data 的键生成 INSERT 列，写入模板来源供后续追溯
      data.template_id = templateId;
      createdIds.push(await insertProduct(tx, req.company.id, req.user.id, data));
    }
  });
  // Excel 只录中文主数据：默认只补英文，其余语言由用户在列表点击「主动翻译」按需生成，避免整单 24 语种全量计费。
  // 串行入队不阻塞导入响应，单个产品排队失败不影响已导入的数据。
  logEvent('product.import', 'Excel 导入产品', { count: records.length, templateId, productIds: createdIds.slice(0, 50), models: importedModels.slice(0, 50) }, req);
  void (async () => {
    for (const productId of createdIds) {
      try { await queueProductTranslations({ companyId: req.company.id, productId, traceId: req.traceId }); }
      catch (error) { logSystem('WARN', '导入产品翻译排队失败', { productId, error: error?.message || String(error) }, { companyId: req.company.id }); }
    }
  })();
  res.status(201).json({ count: records.length, message: `已按模板「${template.name}」导入 ${records.length} 条产品信息，英文正在后台补齐，其余语言在首次发布时自动补译，也可在列表点击「主动翻译」` });
}));

// 以中文主数据为源自动翻译多语言内容：所有具备产品编辑权限的用户均可使用，不按套餐或次数限制
router.post('/translate', requirePermission('edit'), asyncHandler(async (req, res) => {
  const { fields, targetLanguages, existing, overwrite, attachments } = req.body || {};
  // 附件公开展示名：目前只翻译英文，且只接受本产品的附件
  const attachmentItems = await collectAttachmentTranslations(req, attachments, overwrite === true);
  let tasks = [];
  try {
    ({ tasks } = buildTranslatePlan({ fields, targetLanguages, existing, overwrite: overwrite === true }));
  } catch (error) {
    // 仅翻译附件展示名时，产品字段为空不应报错
    if (!attachmentItems.length) throw error;
  }
  if (!tasks.length && !attachmentItems.length) throw new HttpError(400, '没有需要翻译的内容');
  const taskId = startTranslateTask({
    companyId: req.company.id,
    userId: req.user.id,
    run: (onProgress) => translateProductFields({
      fields, targetLanguages, existing, overwrite: overwrite === true, attachments: attachmentItems, onProgress,
    }),
  });
  // 行为日志：表单里点了翻译，翻哪些语言 / 板块，便于对照随后 translation.run 的引擎调用结果
  logEvent('product.translate', '表单内机器翻译', { taskId, languages: tasks.map((task) => task.language), fields: [...new Set(tasks.flatMap((task) => Object.keys(task.fields)))], overwrite: overwrite === true, attachments: attachmentItems.length }, req);
  res.status(202).json({ taskId, languages: tasks.length });
}));

// 轮询翻译任务进度与结果，任务结果在内存中保留 15 分钟
router.get('/translate/:taskId', requirePermission('edit'), asyncHandler(async (req, res) => {
  const task = getTranslateTask(req.params.taskId);
  if (!task || task.companyId !== req.company.id) throw new HttpError(404, '翻译任务不存在或已过期');
  res.json(serializeTranslateTask(task));
}));

// 表单译文框的占位提示：把中文源内容即时翻成当前语言，不写入产品数据
router.post('/translate-text', requirePermission('edit'), asyncHandler(async (req, res) => {
  const { texts, targetLanguage } = req.body || {};
  if (!Array.isArray(texts) || !texts.length || texts.length > 100) throw new HttpError(400, '待翻译文本数量应为 1～100 条');
  if (!LANGUAGE_CODES.includes(String(targetLanguage || ''))) throw new HttpError(400, '目标语言无效');
  if (String(targetLanguage) === 'zh') return res.json({ translations: texts.map((text) => String(text || '')) });
  if (!isTranslationConfigured()) throw new HttpError(503, '自动翻译服务未配置，请联系管理员');
  const translations = await translateTexts(texts, targetLanguage);
  res.json({ translations });
}));

// 列表页单产品主动翻译：不打开编辑页也能按当前中文内容全量重翻其他语言。
// 全量重翻：其余 24 种语言按当前中文全部重新翻译并覆盖已有译文，不再因为「已有译文」跳过任何语言或字段
// （译文有问题、早先只译出一部分、附件文件名没翻译，点这一次都能修正）；附件的中文展示名一并翻译成英文。
// 英文是兜底语言，仍只补空缺，已人工填写的英文保留。
router.post('/:id/translate', requirePermission('edit'), asyncHandler(async (req, res) => {
  const [row] = await query(
    'SELECT * FROM products WHERE id=? AND company_id=? AND deleted_at IS NULL',
    [req.params.id, req.company.id]);
  if (!row) throw new HttpError(404, '产品不存在');
  if (!(await hasAnythingToTranslate(row))) throw new HttpError(400, '该产品暂无可翻译的中文内容');
  const { queued } = await queueProductTranslations({
    companyId: req.company.id, productId: row.id, includeOtherLanguages: true, full: true, traceId: req.traceId,
  });
  logEvent('product.translateFill', '列表主动翻译（全量重翻）', { productId: row.id, queued }, req);
  if (!queued) return res.json({ queued: false, message: '该产品正在翻译中，请稍后查看进度' });
  // 已发布但有未发布修改的产品：后台译文不会同步进公开快照，必须重新发布才对外生效
  const needsRepublish = row.status === 'published' && row.review_status !== 'approved';
  return res.json({
    queued: true,
    message: `已加入后台翻译队列，将按当前中文内容重新翻译其余 ${BACKGROUND_TRANSLATE_TARGETS.length} 种语言（含附件的英文文件名），${needsRepublish ? '该产品有未发布修改，翻译完成后需重新发布才会更新公开页' : '完成后自动更新'}`,
  });
}));

// 展开面板「翻译全部子产品」：子产品各自有独立的一份译文（添加时复制主产品当时的译文，之后互不影响），
// 主产品重翻后子产品的译文不会跟着更新，这里把一个主产品名下全部正常状态的子产品逐个加入全量重翻队列。
// 不包含主产品自己：主产品在列表行上单独翻译。回收站里的子产品不翻译。
router.post('/:id/children/translate', requirePermission('edit'), asyncHandler(async (req, res) => {
  const [parent] = await query('SELECT id FROM products WHERE id=? AND company_id=? AND deleted_at IS NULL', [req.params.id, req.company.id]);
  if (!parent) throw new HttpError(404, '产品不存在');
  const children = await query(
    'SELECT * FROM products WHERE parent_product_id=? AND company_id=? AND deleted_at IS NULL ORDER BY id', [parent.id, req.company.id]);
  if (!children.length) throw new HttpError(400, '该产品暂无子产品');
  let queued = 0;
  let skipped = 0;
  let needsRepublish = 0;
  for (const row of children) {
    // 没有可翻译内容的子产品（例如还没填写内容）跳过，不让它占用队列
    if (!(await hasAnythingToTranslate(row))) { skipped += 1; continue; }
    const result = await queueProductTranslations({
      companyId: req.company.id, productId: row.id, includeOtherLanguages: true, full: true, traceId: req.traceId,
    });
    if (!result.queued) continue;
    queued += 1;
    if (row.status === 'published' && row.review_status !== 'approved') needsRepublish += 1;
  }
  logEvent('product.translateFamily', '展开面板翻译全部子产品', { parentId: parent.id, total: children.length, queued, skipped }, req);
  if (!queued) {
    throw new HttpError(400, skipped === children.length ? '子产品暂无可翻译的中文内容' : '子产品正在翻译中，请稍后查看进度');
  }
  const parts = [`已为 ${queued} 个子产品加入后台翻译队列，将按各自当前中文内容重新翻译其余 ${BACKGROUND_TRANSLATE_TARGETS.length} 种语言`];
  if (skipped) parts.push(`${skipped} 个暂无可翻译内容的子产品已跳过`);
  parts.push(needsRepublish
    ? `其中 ${needsRepublish} 个已发布且有未发布修改，翻译完成后需重新发布才会更新公开页`
    : '已发布的子产品翻译完成后自动更新公开页');
  res.json({ queued, skipped, total: children.length, message: parts.join('；') + '。' });
}));

// SVIP 企业管理员批量纠错：以中文主内容重建所选产品的全部语言数据，单个失败不中断整批任务
router.post('/repair-translations', requireAdmin, requireSvip, asyncHandler(async (req, res) => {
  const input = Array.isArray(req.body?.productIds) ? req.body.productIds : [];
  const productIds = [...new Set(input.map(Number))];
  if (!productIds.length || productIds.some((id) => !Number.isSafeInteger(id) || id <= 0)) {
    throw new HttpError(400, '请先勾选需要纠错的产品');
  }
  if (productIds.length > 100) throw new HttpError(400, '单次最多纠错 100 个产品');
  const rows = await query(
    `SELECT * FROM products WHERE company_id=? AND deleted_at IS NULL AND id IN (${productIds.map(() => '?').join(',')})`,
    [req.company.id, ...productIds]);
  if (rows.length !== productIds.length) throw new HttpError(404, '部分产品不存在或已被删除，请刷新列表后重新勾选');
  const byId = new Map(rows.map((row) => [Number(row.id), row]));
  const taskId = startTranslateTask({
    companyId: req.company.id,
    userId: req.user.id,
    run: async (onProgress) => {
      const failed = [];
      const warnings = [];
      const repairedIds = [];
      let done = 0;
      onProgress({ done, total: productIds.length, language: null });
      for (const productId of productIds) {
        const row = byId.get(productId);
        const model = row.model || `#${productId}`;
        try {
          const product = serializeProduct(row);
          const { data, warnings: productWarnings } = await buildChineseRepairPayload(product);
          warnings.push(...productWarnings.map((item) => `${model}：${item}`));
          const changed = changedFieldKeys(row, data);
          if (changed.length) {
            // 纠错按修复后的中文重建全部语言：基线同步为修复后的中文源
            const repaired = { ...product };
            for (const [key, column] of Object.entries(productFields)) {
              if (Object.prototype.hasOwnProperty.call(data, column)) repaired[key] = data[column];
            }
            data.translated_source = JSON.stringify(pickProductTranslatableSource(repaired));
            const currentVersion = Number(row.lock_version || 1);
            const resetReview = row.status === 'published' ? ",review_status='unreviewed',review_comment=NULL" : '';
            const assignments = Object.keys(data).map((column) => `${column}=?`);
            const saved = await transaction(async (tx) => {
              const result = await tx.query(
                `UPDATE products SET ${assignments.join(',')},updated_by=?,lock_version=lock_version+1${resetReview}
                 WHERE id=? AND company_id=? AND lock_version=?`,
                [...Object.values(data), req.user.id, productId, req.company.id, currentVersion]);
              if (!result.affectedRows) return false;
              await markProductTranslationsDone(tx.query, productId, req.company.id);
              await recordVersionSnapshot(tx, {
                companyId: req.company.id,
                productId,
                operatorId: req.user.id,
                data,
                versionNo: currentVersion + 1,
                source: 'repair',
                changedFields: changed,
              });
              return true;
            });
            if (!saved) throw new Error('纠错期间产品已被其他人更新，请重新执行');
          }
          repairedIds.push(productId);
        } catch (error) {
          failed.push({ id: productId, model, message: error.message || '纠错失败' });
        } finally {
          done += 1;
          onProgress({ done, total: productIds.length, language: model });
        }
      }
      return { repair: { total: productIds.length, repaired: repairedIds.length, repairedIds, failed, warnings } };
    },
  });
  res.status(202).json({ taskId, total: productIds.length });
}));

router.post('/', requirePermission('edit'), asyncHandler(async (req, res) => {
  const data = productPayload(req.body);
  await assertDocSignature(req.company.id, data.doc_signature_id);
  // 信息总览展示的标签版式：只能引用本企业的版式，无效的按不展示处理
  data.label_template_id = await resolveLabelTemplateId(query, req.company.id, data.label_template_id);
  await assertUniqueTopLevelModel(query, req.company.id, data.model);
  if (!data.internal_name) data.internal_name = DEFAULT_PARENT_INTERNAL_NAME;
  // 新建主产品默认发布首版并自动签发型号维度二维码：二维码必须指向发布快照，
  // 这样保存后展开面板即可继续生成批次 / 客户单号二维码。权限或订阅不足时仍保持草稿。
  // asDraft：调用方显式要求存为草稿（AI 客户端经 MCP 新建时默认用它，避免无人确认就对外公开）。
  const autoPublish = req.body?.asDraft !== true && canAutoPublishFirstVersion(req.company);
  const id = await transaction(async (tx) => {
    const productId = await insertProduct(tx, req.company.id, req.user.id, data);
    if (autoPublish) {
      await publishProductWithQuery(tx.query, {
        companyId: req.company.id, productId, userId: req.user.id,
        description: '新建产品首次发布', createModelQrcode: true,
      });
    }
    return productId;
  });
  const ownedTemplateId = await resolveOwnedTemplateId(req.body.templateId, req.company.id);
  if (ownedTemplateId) await query('UPDATE products SET template_id=? WHERE id=? AND company_id=?', [ownedTemplateId, id, req.company.id]);
  // 新建即首次发布：直接补译全部语言（新产品没有译文，等同于全量）；草稿仍只补英文，等首次发布再补其余语言。
  logEvent('product.create', autoPublish ? '新建产品并发布首版' : '新建产品（草稿）', {
    productId: id, model: data.model, inheritedFields: req.body.inheritedFields ?? undefined, autoPublish,
  }, req);
  let translationQueued = false;
  if (hasTranslatableSource(req.body)) {
    if (autoPublish) {
      const [created] = await query('SELECT * FROM products WHERE id=? AND company_id=?', [id, req.company.id]);
      translationQueued = Boolean((await queueFillMissingTranslations({ companyId: req.company.id, productId: id, row: created })).queued);
    } else {
      translationQueued = Boolean((await queueProductTranslations({ companyId: req.company.id, productId: id })).queued);
    }
  }
  res.status(201).json({
    id, translationQueued, autoPublished: autoPublish,
    message: autoPublish
      ? `产品已保存并发布，已自动生成型号二维码${translationQueued ? '，多语言正在后台翻译' : ''}`
      : '产品信息已保存为草稿',
  });
}));

router.get('/attachments-expiring', asyncHandler(async (req, res) => {
  const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 365);
  const rows = await query(
    `SELECT a.id,a.product_id,a.display_name,a.original_name,a.report_no,a.report_type,a.valid_until,
       p.model,p.product_name,p.batch_no,
       DATEDIFF(a.valid_until,CURDATE()) AS days_left
     FROM attachments a JOIN products p ON p.id=a.product_id AND p.deleted_at IS NULL
     WHERE a.company_id=? AND a.deleted_at IS NULL AND a.valid_until IS NOT NULL
       AND a.valid_until<=DATE_ADD(CURDATE(),INTERVAL ? DAY)
     ORDER BY a.valid_until ASC, a.id ASC
     LIMIT 100`, [req.company.id, days]);
  res.json({
    days,
    items: rows.map((row) => ({
      id: row.id,
      productId: row.product_id,
      productModel: row.model,
      productName: row.product_name,
      batchNo: row.batch_no,
      displayName: row.display_name || row.original_name,
      originalName: row.original_name,
      reportNo: row.report_no,
      reportType: row.report_type,
      validUntil: row.valid_until,
      daysLeft: Number(row.days_left),
      expired: Number(row.days_left) < 0,
    })),
  });
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const rows = await query('SELECT * FROM products WHERE id=? AND company_id=? AND deleted_at IS NULL', [req.params.id, req.company.id]);
  if (!rows.length) throw new HttpError(404, '产品不存在');
  // 产品详情默认只返回正常附件；回收站中的附件走 /:id/attachments?statuses=deleted
  const attachments = await query('SELECT * FROM attachments WHERE product_id=? AND company_id=? AND deleted_at IS NULL ORDER BY id DESC', [req.params.id, req.company.id]);
  const detail = serializeProduct(rows[0]); delete detail.publishedPayload; delete detail.publishedVersionNo;
  // 「译文对应的中文源」基线：编辑页据此判断哪些字段的内容在最后一次翻译之后改过
  detail.translatedSource = parseJson(rows[0].translated_source, null);
  // 预览附件一律走同源签名代理，避免浏览器直连对象存储域被 CSP / CORS 拦截
  res.json({ ...detail, attachments: attachPreviewUrls(rows[0].id, attachments.map(serializeProduct)) });
}));

router.get('/:id/versions', requirePermission('publish'), asyncHandler(async (req, res) => {
  const products = await query('SELECT published_version_no FROM products WHERE id=? AND company_id=? AND deleted_at IS NULL', [req.params.id, req.company.id]);
  if (!products.length) throw new HttpError(404, '产品不存在');
  const versions = await query('SELECT version_no,description,created_at FROM product_versions WHERE product_id=? AND company_id=? ORDER BY version_no DESC LIMIT 3',
    [req.params.id, req.company.id]);
  res.json({ currentVersionNo: products[0].published_version_no || null, items: versions.map(serializeProduct) });
}));

router.put('/:id', requirePermission('edit'), asyncHandler(async (req, res) => {
  const data = productPayload(req.body);
  await assertDocSignature(req.company.id, data.doc_signature_id);
  // 请求里没带引用方式（旧版页面缓存）时不改动现有的引用配置，避免被整体覆盖成「不引用」或「全部引用」
  if (req.body.inheritedFields == null) delete data.inherited_fields;
  // 信息总览展示的标签版式：只能引用本企业的版式，无效的按不展示处理；
  // 请求里没带（导入、模板、旧版页面缓存等不涉及标签的保存）时保持原有设置
  if (req.body.labelTemplateId === undefined) delete data.label_template_id;
  else data.label_template_id = await resolveLabelTemplateId(query, req.company.id, data.label_template_id);
  const existing = await query('SELECT * FROM products WHERE id=? AND company_id=? AND deleted_at IS NULL', [req.params.id, req.company.id]);
  if (!existing.length) throw new HttpError(404, '产品不存在');
  const current = existing[0];
  // 「译文对应的中文源」基线：客户端保存时带上编辑页当前中文的完整快照，
  // 清洗后整体替换（清空的字段会从基线移除）。基线只记录「哪份中文被翻译过」，
  // 不算内容改动，不参与发布状态与版本快照。
  if (req.body.translatedSource && typeof req.body.translatedSource === 'object' && !Array.isArray(req.body.translatedSource)) {
    data.translated_source = JSON.stringify(mergeTranslatedSource(null, req.body.translatedSource));
  }
  // 乐观锁：客户端带上打开时的版本号，与服务端当前版本不一致说明期间有他人保存过
  const baseVersion = Number(req.body.lockVersion);
  const force = req.body.force === true;
  const currentVersion = Number(current.lock_version || 1);
  if (Number.isFinite(baseVersion) && baseVersion > 0 && baseVersion !== currentVersion && !force) {
    // 返回完整远端内容，前端据此做字段级三方合并，避免「本地草稿 vs 服务器」互相打架
    const [latest] = await query('SELECT p.lock_version, p.updated_at, u.name AS updated_by_name FROM products p LEFT JOIN users u ON u.id = p.updated_by WHERE p.id=? AND p.company_id=?', [req.params.id, req.company.id]);
    const remote = serializeProduct(current);
    delete remote.publishedPayload; delete remote.publishedVersionNo;
    throw new HttpError(409, '该产品已被他人更新，请先确认最新内容再保存', {
      conflict: true,
      latest: {
        ...remote,
        lockVersion: Number(latest?.lock_version || currentVersion),
        updatedAt: latest?.updated_at || null,
        updatedBy: latest?.updated_by_name || null,
      },
      changedFields: changedFieldKeys(current, data),
    });
  }
  const assignments = Object.keys(data).map((column) => `${column}=?`);
  const changed = changedFieldKeys(current, data);
  // 已发布产品被修改后仍保持公开（公开页读取上一次发布快照），需重新发布才会更新公开内容。
  // 无内容变化的手动保存只是补齐后台翻译，不能把公开快照标记为「有未发布修改」，
  // 否则后台译文完成后就无法直接同步到当前公开版本。
  const hasUnpublishedChanges = current.status === 'published' && changed.length > 0;
  const resetReview = hasUnpublishedChanges ? ",review_status='unreviewed',review_comment=NULL" : '';
  const nextVersion = currentVersion + 1;
  const nextTemplateId = await resolveOwnedTemplateId(req.body.templateId ?? null, req.company.id);
  await transaction(async (tx) => {
    await tx.query(`UPDATE products SET ${assignments.join(',')},updated_by=?,template_id=?,lock_version=lock_version+1${resetReview} WHERE id=? AND company_id=?`,
      [...Object.values(data), req.user.id, nextTemplateId, req.params.id, req.company.id]);
    // 内容有实际变化时留一个版本快照（保存后的内容），供修订历史与回退复用
    if (changed.length) {
      await recordVersionSnapshot(tx, {
        companyId: req.company.id,
        productId: req.params.id,
        operatorId: req.user.id,
        data,
        versionNo: nextVersion,
        source: force || req.body.source === 'conflict' ? 'conflict' : 'save',
        changedFields: changed,
      });
    }
  });
  // 行为日志：这次保存改了哪些字段、译文在保存前后的结构（语言 → 板块）、板块引用方式
  logEvent('product.save', force ? '强制保存产品（覆盖他人修改）' : '保存产品', {
    productId: Number(req.params.id),
    version: nextVersion,
    changedFields: changed,
    inheritedFields: req.body.inheritedFields ?? undefined,
    translationsBefore: keysByLanguage(parseJson(current.translations, {})),
    translationsAfter: keysByLanguage(data.translations !== undefined ? parseJson(data.translations, {}) : parseJson(current.translations, {})),
    hasUnpublishedChanges,
  });
  // 手动保存带上本次改动的可翻译字段：后台只把这几个字段补翻到已有的语言，
  // 不带字段时保持原行为（只补齐英文空缺）
  const translationFields = Array.isArray(req.body.translationFields)
    ? [...new Set(req.body.translationFields.filter((field) => TRANSLATABLE_FIELDS.includes(field)))]
    : null;
  const translationQueued = shouldQueueTranslations({
    requestTranslation: req.body.requestTranslation === true,
    translationStatus: current.translation_status || 'idle',
  })
    ? Boolean((await queueProductTranslations({
      companyId: req.company.id, productId: req.params.id, userId: req.user.id,
      fields: translationFields?.length ? translationFields : null,
    })).queued)
    : false;
  const savedMessage = hasUnpublishedChanges
    ? '已保存，公开档案仍显示上一版内容；重新发布后才会更新'
    : '产品信息已更新';
  res.json({
    message: translationQueued ? `${savedMessage}，英文译文正在后台补齐` : savedMessage,
    translationQueued,
    lockVersion: nextVersion,
    changedFields: changed,
    updatedAt: new Date().toISOString(),
  });
}));

// 版本历史：返回该产品最近 MAX_PRODUCT_VERSIONS 个版本快照摘要（不含完整内容，避免响应过大）
router.get('/:id/revisions', requirePermission('edit'), asyncHandler(async (req, res) => {
  const rows = await query(
    `SELECT r.id, r.lock_version, r.version_no, r.source, r.changed_fields, r.restored_from_version, r.created_at, u.name AS operator_name
     FROM product_revisions r LEFT JOIN users u ON u.id = r.operator_id
     WHERE r.product_id=? AND r.company_id=? ORDER BY r.id DESC LIMIT ?`,
    [req.params.id, req.company.id, MAX_PRODUCT_VERSIONS]);
  const [current] = await query('SELECT lock_version FROM products WHERE id=? AND company_id=? AND deleted_at IS NULL', [req.params.id, req.company.id]);
  res.json({
    currentVersionNo: Number(current?.lock_version || 0),
    maxCount: MAX_PRODUCT_VERSIONS,
    // 最新一条快照就是产品当前的内容，标记出来便于列表区分「现在的版本」与历史版本
    items: rows.map((row, index) => ({
      id: row.id,
      isCurrent: index === 0,
      lockVersion: Number(row.lock_version || 0),
      versionNo: Number(row.version_no || row.lock_version || 0),
      source: row.source,
      restoredFromVersion: row.restored_from_version ? Number(row.restored_from_version) : null,
      changedFields: row.changed_fields ? row.changed_fields.split(',').filter(Boolean) : [],
      operatorName: row.operator_name || '',
      createdAt: row.created_at,
    })),
  });
}));

// 回滚到某个历史版本：把该版本快照的内容写回当前产品，并生成一个新的版本快照（记录内容取自哪个版本）
router.post('/:id/revisions/:revisionId/restore', requirePermission('edit'), asyncHandler(async (req, res) => {
  const [revision] = await query('SELECT * FROM product_revisions WHERE id=? AND product_id=? AND company_id=?', [req.params.revisionId, req.params.id, req.company.id]);
  if (!revision) throw new HttpError(404, '版本记录不存在');
  const [current] = await query('SELECT * FROM products WHERE id=? AND company_id=? AND deleted_at IS NULL', [req.params.id, req.company.id]);
  if (!current) throw new HttpError(404, '产品不存在');
  const targetVersionNo = Number(revision.version_no || revision.lock_version || 0);
  let snapshot = {};
  try { snapshot = JSON.parse(revision.payload || '{}'); } catch { snapshot = {}; }
  const data = productPayload(snapshot, false);
  const changed = changedFieldKeys(current, data);
  // 内容与所选版本完全一致时不做任何写入：不递增版本号，也不把已发布产品改回未审核
  if (!changed.length) {
    res.json({ message: '所选版本与当前内容一致，无需回退', lockVersion: Number(current.lock_version || 0), unchanged: true });
    return;
  }
  const assignments = Object.keys(data).map((column) => `${column}=?`);
  const resetReview = current.status === 'published' ? ",review_status='unreviewed',review_comment=NULL" : '';
  const nextVersion = Number(current.lock_version || 1) + 1;
  await transaction(async (tx) => {
    await tx.query(`UPDATE products SET ${assignments.join(',')},updated_by=?,lock_version=lock_version+1${resetReview} WHERE id=? AND company_id=?`,
      [...Object.values(data), req.user.id, req.params.id, req.company.id]);
    await recordVersionSnapshot(tx, {
      companyId: req.company.id,
      productId: req.params.id,
      operatorId: req.user.id,
      data,
      versionNo: nextVersion,
      source: 'restore',
      changedFields: changed,
      restoredFromVersion: targetVersionNo,
    });
  });
  res.json({ message: `已回退到版本 ${targetVersionNo} 的内容，当前为版本 ${nextVersion}`, lockVersion: nextVersion });
}));

/**
 * 删除主产品 / 子产品均移入回收站：产品、附件、二维码与访问统计都保留，
 * 公开追溯页立即关闭；主产品在产品列表恢复，子产品在展开面板恢复。
 */
router.delete('/:id', requirePermission('delete'), asyncHandler(async (req, res) => {
  const rows = await query(
    'SELECT id,parent_product_id FROM products WHERE id=? AND company_id=? AND deleted_at IS NULL',
    [req.params.id, req.company.id]);
  if (!rows.length) throw new HttpError(404, '产品不存在');
  if (rows[0].parent_product_id) {
    await query('UPDATE products SET deleted_at=NOW(),deleted_by=? WHERE id=? AND company_id=? AND deleted_at IS NULL',
      [req.user.id, req.params.id, req.company.id]);
    logEvent('product.delete', '子产品移入回收站', { productId: Number(req.params.id), parentProductId: rows[0].parent_product_id, permanent: false }, req, 'WARN');
    res.json({ message: '子产品已移入回收站，可在展开面板筛选「已删除」查看并恢复' });
    return;
  }
  const result = await query(
    `UPDATE products SET deleted_at=NOW(),deleted_by=?
     WHERE company_id=? AND deleted_at IS NULL AND (id=? OR parent_product_id=?)`,
    [req.user.id, req.company.id, req.params.id, req.params.id]);
  if (!result.affectedRows) throw new HttpError(404, '产品不存在');
  logEvent('product.delete', '产品移入回收站', { productId: Number(req.params.id), affectedRows: result.affectedRows, permanent: false }, req, 'WARN');
  res.json({ message: '产品已移入回收站，可在状态筛选中勾选「已删除」后恢复' });
}));

/** 恢复产品：主产品连同其子产品一起恢复；子产品可单独恢复（主产品需在正常状态）。 */
router.post('/:id/restore', requirePermission('delete'), asyncHandler(async (req, res) => {
  const [target] = await query(
    'SELECT id,model,parent_product_id FROM products WHERE id=? AND company_id=? AND deleted_at IS NOT NULL',
    [req.params.id, req.company.id]);
  if (!target) throw new HttpError(404, '已删除的产品不存在');
  if (target.parent_product_id) {
    const parents = await query(
      'SELECT id FROM products WHERE id=? AND company_id=? AND parent_product_id IS NULL AND deleted_at IS NULL',
      [target.parent_product_id, req.company.id]);
    if (!parents.length) throw new HttpError(400, '主产品还在回收站，请先恢复主产品');
    await query('UPDATE products SET deleted_at=NULL,deleted_by=NULL WHERE id=? AND company_id=? AND deleted_at IS NOT NULL',
      [req.params.id, req.company.id]);
    logEvent('product.restore', '从回收站恢复子产品', { productId: target.id, parentProductId: target.parent_product_id }, req);
    res.json({ message: '子产品已恢复，二维码与公开档案继续有效' });
    return;
  }
  // 删除后可新建同型号主产品，恢复前必须再校验一次，避免同型号主产品并存
  await assertUniqueTopLevelModel(query, req.company.id, target.model, req.params.id);
  const result = await query(
    `UPDATE products SET deleted_at=NULL,deleted_by=NULL
     WHERE company_id=? AND deleted_at IS NOT NULL AND (id=? OR parent_product_id=?)`,
    [req.company.id, req.params.id, req.params.id]);
  logEvent('product.restore', '从回收站恢复产品', { productId: target.id, model: target.model, affectedRows: result.affectedRows }, req);
  res.json({ message: `已恢复产品（含 ${Math.max(0, result.affectedRows - 1)} 个子产品），原有二维码与公开档案继续有效` });
}));

// 复制产品需要一并拷贝的字段（不含状态、审核、发布与时间戳等系统字段）
const COPY_COLUMNS = [
  'template_id', 'product_name', 'product_name_en', 'internal_name', 'customer_name', 'parent_product_id', 'translations', 'translated_source',
  'images', 'section_icons', 'model', 'batch_no', 'customer_order_no', 'category', 'chemistry',
  'manufacturing_date', 'manufacture_place', 'serial_no', 'version', 'weight_g', 'nominal_voltage',
  'capacity_mah', 'energy_wh', 'dimensions', 'inp_no', 'report_no', 'cycle_life', 'charge_current',
  'discharge_current', 'max_charge_current', 'max_discharge_current', 'charge_cutoff_voltage', 'discharge_cutoff_voltage',
  'charge_temp', 'discharge_temp',
  'storage_temp', 'thickness_expansion', 'custom_specifications', 'carbon_footprint_kg_co2e',
  'carbon_footprint_note', 'carbon_footprint_methodology', 'carbon_footprint_declaration_version',
  'carbon_footprint_declaration_date', 'recycled_metals', 'hazardous_substances', 'other_hazardous_substances', 'extinguishing_agents', 'raw_materials',
  'recycled_content', 'certifications', 'safety_warnings', 'waste_management', 'environmental_impact',
  'compliance_statement', 'doc_enabled', 'doc_signature_id', 'doc_stamp_enabled', 'notes', 'overview', 'inherited_fields', 'brand_mode', 'brand_custom',
];

/**
 * 复制时继承源产品的翻译状态：已完成的副本首次发布不会再把 24 种语言全量重翻一遍。
 * 进行中的任务不继承（副本没有任务在跑，默认 idle，下次保存/发布会重新排队）。
 */
async function inheritTranslationStatus(tx, source, targetId) {
  if (!inheritableTranslationStatus(source.translation_status)) return;
  await tx.query(
    'UPDATE products SET translation_status=?,translation_done=?,translation_total=?,translation_error=?,translation_updated_at=? WHERE id=?',
    [source.translation_status, source.translation_done, source.translation_total, source.translation_error, source.translation_updated_at, targetId]);
}

/** 复制附件记录（复用同一份存储文件，删除单个附件不会影响其它产品）。跨企业复制时记录归目标企业。 */
async function copyProductAttachments(tx, companyId, sourceId, targetId, userId, targetCompanyId = companyId) {
  const attachments = await tx.query('SELECT * FROM attachments WHERE product_id=? AND company_id=? AND deleted_at IS NULL ORDER BY id DESC', [sourceId, companyId]);
  for (const item of attachments) {
    await tx.query(
      `INSERT INTO attachments(company_id,product_id,original_name,display_name,display_name_en,storage_key,url,report_type,standard_type,report_no,valid_until,downloadable,file_size,mime_type,created_by)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [targetCompanyId, targetId, item.original_name, item.display_name, item.display_name_en, item.storage_key, item.url,
        item.report_type, item.standard_type, item.report_no, item.valid_until, item.downloadable, item.file_size, item.mime_type, userId]);
  }
  return attachments.length;
}

/** 解析并校验复制的目标企业：不传或传当前企业即同企业复制；传其他企业需重新校验成员身份与权限。 */
async function resolveCopyTarget(req) {
  const raw = req.body?.targetCompanyId;
  const targetCompanyId = raw == null || raw === '' ? req.company.id : Number(raw);
  if (!Number.isSafeInteger(targetCompanyId) || targetCompanyId <= 0) throw new HttpError(400, '目标企业参数无效');
  if (targetCompanyId === req.company.id) return { company: req.company, crossCompany: false };
  const rows = await query(
    `SELECT c.id,c.name,c.status AS company_status,m.role,m.permissions,
      ${SUBSCRIPTION_EXPIRED_SQL} AS subscription_expired
     FROM memberships m JOIN companies c ON c.id=m.company_id
     WHERE m.company_id=? AND m.user_id=?`, [targetCompanyId, req.user.id]);
  const membership = rows[0] ? {
    id: rows[0].id,
    name: rows[0].name,
    companyStatus: rows[0].company_status,
    role: rows[0].role,
    permissions: parseJson(rows[0].permissions, []),
    subscriptionExpired: Boolean(rows[0].subscription_expired),
  } : null;
  const validation = validateCopyTarget({ targetCompanyId, currentCompanyId: req.company.id, membership });
  if (!validation.ok) throw new HttpError(403, validation.error);
  return { company: { id: membership.id, name: membership.name }, crossCompany: true };
}

router.post('/:id/copy', requirePermission('edit'), asyncHandler(async (req, res) => {
  const rows = await query('SELECT * FROM products WHERE id=? AND company_id=? AND deleted_at IS NULL', [req.params.id, req.company.id]);
  if (!rows.length) throw new HttpError(404, '产品不存在');
  const source = rows[0];
  const { company: targetCompany, crossCompany } = await resolveCopyTarget(req);
  // 复制时先由弹窗填写新产品名称与型号：同型号只能有一个主产品，必须换新型号
  const targetModel = String(req.body?.model || '').trim().slice(0, 120);
  if (!targetModel) throw new HttpError(400, '请填写新产品的型号');
  const targetName = String(req.body?.productName || '').trim().slice(0, 190)
    || `${String(source.product_name || '').trim().slice(0, 180)} 副本`;
  // 顶层产品复制生成新主产品；跨企业复制时子产品也会脱离原父产品成为主产品，两种情况都按目标企业校验型号
  if (!source.parent_product_id || crossCompany) await assertUniqueTopLevelModel(query, targetCompany.id, targetModel);
  // 译文随复制一并写入，副本不用再重翻；名称变化时丢弃各语言的旧产品名译文，只重翻产品名
  const nameChanged = targetName !== String(source.product_name || '').trim();
  const overrides = {
    product_name: targetName,
    model: targetModel,
    translations: copyProductTranslations(source.translations, nameChanged),
    // 翻译基线随译文同规则复制：名称变化时丢弃产品名的旧基线
    translated_source: copyTranslatedSource(source.translated_source, nameChanged),
    // 旧英文名一起清掉，否则保存时会从旧英文名回填进英文译文
    ...(nameChanged ? { product_name_en: null } : {}),
    ...crossCompanyLinkOverrides(crossCompany),
  };
  const columns = ['company_id', 'status', 'review_status', ...COPY_COLUMNS, 'created_by', 'updated_by'];
  const values = [targetCompany.id, 'draft', 'unreviewed',
    ...copyColumnValues(COPY_COLUMNS, source, overrides), req.user.id, req.user.id];
  const result = await transaction(async (tx) => {
    const inserted = await tx.query(
      `INSERT INTO products(${columns.join(',')}) VALUES(${columns.map(() => '?').join(',')})`, values);
    await inheritTranslationStatus(tx, source, inserted.insertId);
    const attachmentCount = await copyProductAttachments(tx, req.company.id, req.params.id, inserted.insertId, req.user.id, targetCompany.id);
    return { id: inserted.insertId, attachmentCount };
  });
  // 名称变了的产品名译文已丢弃：只把「产品名」这一个字段补翻到副本已有的语言，不做全量重翻
  const copyNameQueued = nameChanged && Object.keys(parseJson(source.translations, {})).length > 0;
  logEvent('product.copy', '复制产品', {
    sourceProductId: source.id, productId: result.id, model: targetModel, targetCompanyId: targetCompany.id, crossCompany, nameChanged, copyNameQueued, attachmentCount: result.attachmentCount,
  }, req);
  if (copyNameQueued) {
    try {
      await queueProductTranslations({ companyId: targetCompany.id, productId: result.id, fields: ['productName'], traceId: req.traceId });
    } catch (error) {
      logSystem('WARN', '副本产品名翻译排队失败', { productId: result.id, error: error?.message || String(error) }, { companyId: targetCompany.id });
    }
  }
  res.status(201).json({
    id: result.id,
    companyId: targetCompany.id,
    companyName: targetCompany.name,
    crossCompany,
    message: `已复制为草稿「${targetName}」（${targetModel}）${crossCompany ? `至「${targetCompany.name}」` : ''}${result.attachmentCount ? `，同时复制 ${result.attachmentCount} 份附件` : ''}`,
  });
}));

/**
 * 添加子产品：复制父产品的全部内容与附件，作为独立产品行挂在父产品下。
 * 子产品各自发布、各自生成二维码，公开页看到的即是该子产品自己的内容。
 */
router.post('/:id/children', requirePermission('edit'), asyncHandler(async (req, res) => {
  const rows = await query('SELECT * FROM products WHERE id=? AND company_id=? AND deleted_at IS NULL', [req.params.id, req.company.id]);
  const source = rows[0];
  if (!source) throw new HttpError(404, '父产品不存在');
  if (source.parent_product_id) throw new HttpError(400, '子产品下不能再添加子产品');
  const count = await query('SELECT COUNT(*) AS total FROM products WHERE parent_product_id=? AND deleted_at IS NULL', [source.id]);
  if (count[0].total >= MAX_CHILD_PRODUCTS) throw new HttpError(400, `单个产品最多添加 ${MAX_CHILD_PRODUCTS} 个子产品`);
  const internalName = String(req.body.internalName || '').trim().slice(0, 190);
  if (!internalName) throw new HttpError(400, '请填写子产品的对内命名，例如「客户 A · 欧盟版」');
  const customerName = String(req.body.customerName || '').trim().slice(0, 190) || null;
  const childColumns = COPY_COLUMNS.filter((column) => column !== 'parent_product_id' && column !== 'internal_name' && column !== 'customer_name');
  const columns = ['company_id', 'parent_product_id', 'internal_name', 'customer_name', 'status', 'review_status', ...childColumns, 'created_by', 'updated_by'];
  const values = [req.company.id, source.id, internalName, customerName, 'draft', 'unreviewed',
    ...childColumns.map((column) => source[column]), req.user.id, req.user.id];
  const result = await transaction(async (tx) => {
    const inserted = await tx.query(
      `INSERT INTO products(${columns.join(',')}) VALUES(${columns.map(() => '?').join(',')})`, values);
    await inheritTranslationStatus(tx, source, inserted.insertId);
    const attachmentCount = await copyProductAttachments(tx, req.company.id, source.id, inserted.insertId, req.user.id);
    return { id: inserted.insertId, attachmentCount };
  });
  res.status(201).json({
    id: result.id,
    message: `已添加子产品「${internalName}」${result.attachmentCount ? `，同时复制 ${result.attachmentCount} 份附件` : ''}，修改内容并发布后即可生成该客户的二维码`,
  });
}));

/**
 * 「关联已有产品」候选：本企业下可转成该产品子产品的顶层产品（不含自己），一次返回不分页，前端筛选。
 * 子产品的子产品不单独列出——勾选父产品时会一并带过去。
 */
router.get('/:id/children/candidates', asyncHandler(async (req, res) => {
  const parentId = Number(req.params.id);
  const parents = await query(
    'SELECT id FROM products WHERE id=? AND company_id=? AND parent_product_id IS NULL AND deleted_at IS NULL', [parentId, req.company.id]);
  if (!parents.length) throw new HttpError(404, '父产品不存在');
  const rows = await query(
    `SELECT p.id,p.product_name,p.internal_name,p.model,p.batch_no,p.customer_order_no,p.status,
      (SELECT COUNT(*) FROM products c WHERE c.parent_product_id=p.id AND c.deleted_at IS NULL) AS child_count,
      (SELECT COUNT(*) FROM traces t WHERE t.product_id=p.id) AS trace_count
     FROM products p WHERE p.company_id=? AND p.id<>? AND p.parent_product_id IS NULL AND p.deleted_at IS NULL
     ORDER BY p.updated_at DESC,p.id DESC LIMIT 500`, [req.company.id, parentId]);
  res.json({
    items: rows.map((row) => ({
      id: Number(row.id), productName: row.product_name, internalName: row.internal_name, model: row.model,
      batchNo: row.batch_no, customerOrderNo: row.customer_order_no, status: row.status,
      childCount: Number(row.child_count || 0), traceCount: Number(row.trace_count || 0),
    })),
  });
}));

/**
 * 「关联已有产品」：把勾选的顶层产品转成该产品的子产品，它们各自的子产品一并转过来（子产品下不能再有子产品）。
 * 只改父子关系，产品内容、已发布版本、二维码与链接都不变。
 */
router.post('/:id/children/attach', requirePermission('edit'), asyncHandler(async (req, res) => {
  const input = Array.isArray(req.body?.productIds) ? req.body.productIds : [];
  const productIds = [...new Set(input.map(Number))].filter((id) => Number.isSafeInteger(id) && id > 0);
  if (!productIds.length) throw new HttpError(400, '请勾选要关联的产品');
  const result = await transaction((tx) => attachExistingProducts(tx, {
    companyId: req.company.id, parentId: Number(req.params.id), productIds, userId: req.user.id,
  }));
  res.json({
    ...result,
    message: `已关联 ${result.directCount} 个产品${result.nestedCount ? `，它们名下的 ${result.nestedCount} 个子产品已一并转为该产品的子产品` : ''}；产品内容、已发布版本和二维码均未改变`,
  });
}));

/** 展开面板数据：父产品下的子产品与整族产品的二维码。 */
router.get('/:id/family', asyncHandler(async (req, res) => {
  const parentId = req.params.id;
  const parents = await query('SELECT id,internal_name,product_name,model FROM products WHERE id=? AND company_id=? AND parent_product_id IS NULL AND deleted_at IS NULL', [parentId, req.company.id]);
  if (!parents.length) throw new HttpError(404, '父产品不存在');
  // childStatuses / traceStatuses 分别筛选子产品与二维码回收站；默认都只看正常记录
  const childFilter = traceStatusCondition(req.query.childStatuses || req.query.statuses, 'p');
  const statusFilter = traceStatusCondition(req.query.traceStatuses || req.query.statuses, 't');
  const children = await query(
    `SELECT p.*,(SELECT COUNT(*) FROM traces t WHERE t.product_id=p.id AND t.deleted_at IS NULL) AS trace_count
     FROM products p WHERE p.parent_product_id=? AND p.company_id=? AND ${childFilter} ORDER BY p.updated_at DESC`, [parentId, req.company.id]);
  const ids = [Number(parentId), ...children.map((row) => row.id)];
  const traces = await query(
    `SELECT t.id,t.product_id,t.type,t.trace_value,t.meta,t.token,t.total_views,t.created_at,t.short_link_enabled,t.deleted_at,
      COALESCE(v.views,0) AS today_views,p.model,p.product_name,p.internal_name,p.customer_name,p.batch_no,p.customer_order_no,p.manufacturing_date,p.serial_no
     FROM traces t JOIN products p ON p.id=t.product_id AND p.deleted_at IS NULL
     LEFT JOIN trace_visit_daily v ON v.trace_id=t.id AND v.visit_date=CURDATE()
     WHERE t.company_id=? AND ${statusFilter} AND t.product_id IN (${ids.map(() => '?').join(',')}) ORDER BY t.id DESC`,
    [req.company.id, ...ids]);
  // 链接域名随企业：已验证企业域名的企业，面板里的追溯链接与短链接用企业域名
  const { traceOrigin, shortLinkOrigin } = await domainSettingsByCompanyId(query, req.company.id);
  res.json({
    children: children.map((row) => {
      const item = serializeProduct(row);
      delete item.publishedPayload;
      delete item.publishedVersionNo;
      return {
        ...item,
        hasPublishedVersion: Boolean(row.published_payload),
        traceCount: Number(row.trace_count || 0),
        deletedAt: row.deleted_at || null,
        // 子产品与主产品一样有自己的一份译文，面板里的「语言翻译」列与主列表同一口径
        ...translationSummary(item),
      };
    }),
    traces: traces.map((row) => ({
      id: row.id, productId: row.product_id, type: row.type, traceValue: row.trace_value,
      url: `${traceOrigin}/trace/${row.token}`, totalViews: row.total_views, todayViews: row.today_views,
      meta: parseJson(row.meta, null),
      createdAt: row.created_at, model: row.model, productName: row.product_name,
      internalName: row.internal_name, customerName: row.customer_name, isParent: Number(row.product_id) === Number(parentId),
      batchNo: row.batch_no, customerOrderNo: row.customer_order_no, manufacturingDate: row.manufacturing_date, serialNo: row.serial_no,
      deletedAt: row.deleted_at || null,
      // 每张二维码各自决定是否开启短链接；开启后带短链接地址，回收站里的二维码不返回地址
      ...serializeShortLink(row, req.company.id, shortLinkOrigin),
    })),
  });
}));

/**
 * 在子产品面板里勾选若干子产品，统一设置（或清空）客户名称。
 * 只能操作该父产品名下的正常子产品；普通有编辑权限的成员即可使用（区别于超管专用的全局 batch-update）。
 */
router.post('/:id/children/set-customer', requirePermission('edit'), asyncHandler(async (req, res) => {
  const parentRows = await query('SELECT id FROM products WHERE id=? AND company_id=? AND parent_product_id IS NULL AND deleted_at IS NULL', [req.params.id, req.company.id]);
  if (!parentRows.length) throw new HttpError(404, '父产品不存在');
  const ids = [...new Set(Array.isArray(req.body?.ids) ? req.body.ids.map(Number) : [])];
  if (!ids.length || ids.some((id) => !Number.isSafeInteger(id) || id <= 0)) throw new HttpError(400, '请先勾选需要设置客户名称的子产品');
  if (ids.length > 200) throw new HttpError(400, '单次最多勾选 200 个子产品');
  const customerName = String(req.body?.customerName || '').trim().slice(0, 190) || null;
  const rows = await query(
    `SELECT * FROM products WHERE parent_product_id=? AND company_id=? AND deleted_at IS NULL AND id IN (${ids.map(() => '?').join(',')})`,
    [parentRows[0].id, req.company.id, ...ids]);
  if (rows.length !== ids.length) throw new HttpError(404, '部分子产品不存在或已被删除，请刷新后重新勾选');
  let updated = 0;
  for (const row of rows) {
    const fullData = {};
    for (const [key, column] of Object.entries(productFields)) fullData[column] = column === 'customer_name' ? customerName : row[column];
    const changed = changedFieldKeys(row, fullData);
    if (!changed.length) continue;
    await transaction(async (tx) => {
      await tx.query('UPDATE products SET customer_name=?,updated_by=?,lock_version=lock_version+1 WHERE id=? AND company_id=?',
        [customerName, req.user.id, row.id, req.company.id]);
      await recordVersionSnapshot(tx, {
        companyId: req.company.id,
        productId: row.id,
        operatorId: req.user.id,
        data: fullData,
        versionNo: Number(row.lock_version || 1) + 1,
        source: 'batch-edit',
        changedFields: changed,
      });
    });
    updated += 1;
  }
  logEvent('product.setCustomerName', '批量设置子产品客户名称', {
    parentId: parentRows[0].id, ids, customerName, updated,
  });
  res.json({
    updated,
    customerName,
    message: `已为 ${updated} 个子产品${customerName ? `设置客户名称「${customerName}」` : '清空客户名称'}${updated < ids.length ? `，其余 ${ids.length - updated} 个内容相同未动` : ''}`,
  });
}));

/**
 * 批量修改产品信息（仅超级管理员）：把所选产品（可含子产品）的指定字段统一设为同一内容或清空。
 * 不改的字段不动；已发布产品仍需重新发布，公开页才会更新；多语言字段被统一修改时会移除该字段的各语言旧译文。
 */
router.post('/batch-update', requirePermission('edit'), asyncHandler(async (req, res) => {
  // 免登（impBy 只可能由超级管理员发起）同样视为超级管理员在操作，否则免登进企业后反而用不了
  if (!req.user.isSuperuser && !req.user.impersonating) throw new HttpError(403, '批量修改产品信息仅超级管理员可用');
  const ops = normalizeBatchOperations(req.body?.operations);
  const input = Array.isArray(req.body?.productIds) ? req.body.productIds : [];
  const mainIds = [...new Set(input.map(Number))];
  if (!mainIds.length || mainIds.some((id) => !Number.isSafeInteger(id) || id <= 0)) throw new HttpError(400, '请先勾选需要修改的产品');
  if (mainIds.length > 100) throw new HttpError(400, '单次最多选择 100 个主产品');
  const includeChildren = req.body?.includeChildren === true;
  const rows = await query(
    `SELECT * FROM products WHERE company_id=? AND deleted_at IS NULL AND (id IN (${mainIds.map(() => '?').join(',')})${includeChildren ? ` OR parent_product_id IN (${mainIds.map(() => '?').join(',')})` : ''})`,
    [req.company.id, ...mainIds, ...(includeChildren ? mainIds : [])]);
  const missing = mainIds.filter((id) => !rows.some((row) => Number(row.id) === id));
  if (missing.length) throw new HttpError(404, '部分产品不存在或已被删除，请刷新列表后重新勾选');
  if (rows.length > 200) throw new HttpError(400, '连同子产品超过 200 个，请分批处理');
  // 签名、标签版式等引用按本企业校验
  await assertBatchOperationRefs(query, req.company.id, ops);
  const translatableKeys = translatableKeysOf(ops);
  const updated = [];
  const unchanged = [];
  const failed = [];
  for (const row of rows) {
    const model = row.model || `#${row.id}`;
    try {
      const data = {};
      for (const op of ops) data[op.column] = op.cleaned;
      if (translatableKeys.length) {
        // 这些字段的中文被统一改了：移除各语言里对应的旧译文（防止公开页按语言显示过期译文），并同步翻译基线
        const product = serializeProduct(row);
        for (const op of ops) product[op.key] = op.cleaned;
        data.translated_source = JSON.stringify(pickProductTranslatableSource(product));
        data.translations = stripTranslationsForFields(row.translations, translatableKeys);
      }
      assertTextFieldLengths(data);
      // changedFieldKeys 会遍历全部字段：未动的字段用库里现值补齐，避免被误判为「改成了空」；
      // 版本快照也存补齐后的完整内容，保证回退可用
      const fullData = {};
      for (const [key, column] of Object.entries(productFields)) fullData[column] = data[column] !== undefined ? data[column] : row[column];
      const changed = changedFieldKeys(row, fullData);
      if (!changed.length) { unchanged.push(row.id); continue; }
      const currentVersion = Number(row.lock_version || 1);
      // 批量修改不做乐观锁，直接覆盖；已发布产品重新进入未审核
      const resetReview = row.status === 'published' ? ",review_status='unreviewed',review_comment=NULL" : '';
      const assignments = Object.keys(data).map((column) => `${column}=?`);
      await transaction(async (tx) => {
        await tx.query(`UPDATE products SET ${assignments.join(',')},updated_by=?,lock_version=lock_version+1${resetReview} WHERE id=? AND company_id=?`,
          [...Object.values(data), req.user.id, row.id, req.company.id]);
        await recordVersionSnapshot(tx, {
          companyId: req.company.id,
          productId: row.id,
          operatorId: req.user.id,
          data: fullData,
          versionNo: currentVersion + 1,
          source: 'batch-edit',
          changedFields: changed,
        });
      });
      updated.push({ id: row.id, model, changedFields: changed });
    } catch (error) {
      failed.push({ id: row.id, model, reason: error?.friendlyMessage || error?.message || '保存失败' });
    }
  }
  logEvent('product.batchUpdate', '批量修改产品信息', {
    productIds: rows.map((row) => row.id),
    includeChildren,
    operations: ops.map(({ key, action }) => ({ key, action })),
    updated: updated.length, unchanged: unchanged.length, failed: failed.length,
  });
  res.json({
    updated, unchanged, failed,
    operations: ops.map(({ key, label, action }) => ({ key, label, action })),
    translatableKeys,
    message: `已修改 ${updated.length} 个产品${unchanged.length ? `，${unchanged.length} 个内容相同未动` : ''}${failed.length ? `，${failed.length} 个失败` : ''}`,
  });
}));

router.post('/publish-batch', requirePermission('publish'), asyncHandler(async (req, res) => {
  const input = Array.isArray(req.body?.productIds) ? req.body.productIds : [];
  const productIds = [...new Set(input.map(Number))];
  if (!productIds.length || productIds.some((id) => !Number.isSafeInteger(id) || id <= 0)) {
    throw new HttpError(400, '请先勾选需要发布的产品');
  }
  if (productIds.length > 100) throw new HttpError(400, '单次最多发布 100 个产品');
  const rows = await query(
    `SELECT id,product_name,product_type,category,chemistry,translations,translation_status,translation_total,status,review_status,published_payload
     FROM products WHERE company_id=? AND deleted_at IS NULL AND id IN (${productIds.map(() => '?').join(',')})`,
    [req.company.id, ...productIds]);
  if (rows.length !== productIds.length) throw new HttpError(404, '部分产品不存在或已被删除，请刷新列表后重新勾选');
  const byId = new Map(rows.map((row) => [Number(row.id), row]));
  const published = [];
  const skipped = [];
  const failed = [];
  let translationQueuedCount = 0;
  for (const productId of productIds) {
    const row = byId.get(productId);
    if (row.status === 'published' && row.review_status === 'approved' && row.published_payload) {
      skipped.push(productId);
      continue;
    }
    try {
      const result = await publishProduct({
        companyId: req.company.id, productId, userId: req.user.id, description: '批量直接发布',
        createModelQrcode: req.body?.createModelQrcode !== false,
      });
      if (!result) throw new Error('当前状态不可发布');
      published.push({ id: productId, versionNo: result.versionNo, qrcodes: result.traces?.created?.length || 0 });
      // 首次发布（版本 1）自动补译多国语言：只补未译内容，译文齐全或在跑的任务不重复排队
      if (Number(result.versionNo) === 1 && hasTranslatableSource(serializeProduct(row))) {
        try {
          const translation = await queueFillMissingTranslations({ companyId: req.company.id, productId, row });
          if (translation.queued) translationQueuedCount += 1;
        } catch (error) {
          logSystem('WARN', '批量发布后翻译排队失败', { productId, error: error?.message || String(error) }, { companyId: req.company.id });
        }
      }
    } catch (error) {
      failed.push({ id: productId, model: row.model || `#${productId}`, message: error.message || '发布失败' });
    }
  }
  const qrcodeCount = published.reduce((total, item) => total + item.qrcodes, 0);
  logEvent('product.publishBatch', '批量发布产品', { productIds, published, skipped, failed, translationQueuedCount }, req, failed.length ? 'WARN' : 'INFO');
  res.json({ published, skipped, failed, translationQueuedCount, message: `发布完成：成功 ${published.length} 个，跳过 ${skipped.length} 个，失败 ${failed.length} 个${qrcodeCount ? `，自动生成 ${qrcodeCount} 张型号二维码` : ''}${translationQueuedCount ? `，${translationQueuedCount} 个产品正在后台翻译多国语言` : ''}` });
}));

router.post('/:id/publish', requirePermission('publish'), asyncHandler(async (req, res) => {
  const description = String(req.body.description || '').trim().slice(0, 500) || '直接发布';
  const productId = Number(req.params.id);
  // 发布前先取作品内容：首次发布后按原始中文内容排队全量翻译，不把后台译文混进翻译源。
  const [current] = await query(
    'SELECT * FROM products WHERE id=? AND company_id=? AND deleted_at IS NULL', [productId, req.company.id]);
  const result = await publishProduct({
    companyId: req.company.id, productId, userId: req.user.id, description,
    createModelQrcode: req.body?.createModelQrcode !== false,
  });
  if (!result) throw new HttpError(400, '仅草稿、待发布或有未发布修改的产品可发布');
  const qrcodes = result.traces?.created || [];
  // 发布后译文未齐全就补译，不限首版：新建即自动发布首版的产品，正文多是发布后继续编辑、再重新发布的。
  // 后台任务完成后会把译文同步进本次公开快照；正在翻译中的不重复排队，但要提示用户。
  let translationQueued = false;
  if (current && hasTranslatableSource(serializeProduct(current))) {
    translationQueued = Boolean((await queueFillMissingTranslations({ companyId: req.company.id, productId, row: current })).queued)
      || ['pending', 'running'].includes(current.translation_status);
  }
  // 行为日志：发布到哪个版本、之前公开的是哪个版本；公开页内容出问题时对照 product.save 的改动字段排查
  logEvent('product.publish', '发布产品', {
    productId, versionNo: result.versionNo, previousVersion: current?.published_version_no ?? null, description,
    qrcodes: qrcodes.length, translationQueued, translations: keysByLanguage(parseJson(current?.translations, {})),
  }, req);
  const message = qrcodes.length ? '产品已发布，已自动按型号生成一张二维码' : '产品已发布，公开档案已更新';
  res.json({
    message: translationQueued ? `${message}，多语言正在后台翻译` : message,
    versionNo: result.versionNo, qrcodes, translationQueued,
  });
}));

router.post('/:id/unpublish', requirePermission('publish'), asyncHandler(async (req, res) => {
  const result = await query("UPDATE products SET status='draft',review_status='unreviewed',published_at=NULL,published_payload=NULL,published_version_no=NULL WHERE id=? AND company_id=? AND published_payload IS NOT NULL", [req.params.id, req.company.id]);
  if (!result.affectedRows) throw new HttpError(400, '仅存在公开版本的产品可下架');
  logEvent('product.unpublish', '下架公开版本', { productId: Number(req.params.id) }, req, 'WARN');
  res.json({ message: '公开版本已下架，公开追溯页已关闭；当前产品信息保留为草稿' });
}));

/** 仅切换公开档案到上一个发布快照，当前编辑中的产品信息和附件保持不变。 */
router.post('/:id/rollback', requirePermission('publish'), asyncHandler(async (req, res) => {
  const versionNo = await transaction(async (tx) => {
    const rows = await tx.query('SELECT id,status,published_version_no FROM products WHERE id=? AND company_id=? AND deleted_at IS NULL', [req.params.id, req.company.id]);
    if (!rows.length) throw new HttpError(404, '产品不存在');
    if (rows[0].status !== 'published' || !rows[0].published_version_no) throw new HttpError(400, '仅已发布产品可回退公开版本');
    if (rows[0].published_version_no <= 1) throw new HttpError(400, '没有更早的发布版本可回退');
    const targetVersion = Number(req.body.versionNo);
    if (!Number.isSafeInteger(targetVersion) || targetVersion <= 0 || targetVersion >= rows[0].published_version_no) {
      throw new HttpError(400, '请选择当前版本之前的历史版本');
    }
    const versions = await tx.query('SELECT payload,created_at FROM product_versions WHERE product_id=? AND company_id=? AND version_no=?',
      [req.params.id, req.company.id, targetVersion]);
    if (!versions.length) throw new HttpError(404, '所选发布版本不存在或已被清理');
    // 不更新任何产品内容或附件字段，只切换公开快照；当前编辑内容可作为未发布修改继续提交
    await tx.query(
      "UPDATE products SET published_payload=?,published_version_no=?,published_at=?,status='published',review_status='unreviewed',reviewed_by=NULL,reviewed_at=NULL,review_comment=NULL,updated_by=?,offline_by=NULL,offline_at=NULL,offline_reason=NULL WHERE id=? AND company_id=?",
      [versions[0].payload, targetVersion, versions[0].created_at, req.user.id, req.params.id, req.company.id]);
    return targetVersion;
  });
  logEvent('product.rollback', '回退公开版本', { productId: Number(req.params.id), versionNo }, req, 'WARN');
  res.json({ message: `公开档案已回退到版本 ${versionNo}，当前修改已保留，可继续编辑并重新发布` });
}));

/** 附件列表：默认只看正常附件，statuses=deleted 查看回收站（产品详情接口不下发回收站附件）。 */
router.get('/:id/attachments', asyncHandler(async (req, res) => {
  const products = await query('SELECT id FROM products WHERE id=? AND company_id=? AND deleted_at IS NULL', [req.params.id, req.company.id]);
  if (!products.length) throw new HttpError(404, '产品不存在');
  const filter = traceStatusCondition(req.query.statuses, 'a');
  const rows = await query(
    `SELECT a.* FROM attachments a WHERE a.product_id=? AND a.company_id=? AND ${filter} ORDER BY a.id DESC`,
    [req.params.id, req.company.id]);
  res.json(attachPreviewUrls(Number(req.params.id), rows.map((row) => serializeProduct(row))));
}));

router.post('/:id/attachments', requirePermission('edit'), upload.single('file'), asyncHandler(async (req, res) => {
  if (!req.file) throw new HttpError(400, '请选择 PDF 检测报告或证书');
  // 符合性声明（DOC）可上传图片或 PDF，其它附件只接受 PDF
  const isDoc = req.body.reportType === DOC_REPORT_TYPE;
  const mimeType = isDoc ? assertDocFile(req.file) : (assertPdfFile(req.file), 'application/pdf');
  const products = await query('SELECT id FROM products WHERE id=? AND company_id=? AND deleted_at IS NULL', [req.params.id, req.company.id]);
  if (!products.length) throw new HttpError(404, '产品不存在');
  const [count] = isDoc
    ? await query('SELECT COUNT(*) AS total FROM attachments WHERE product_id=? AND company_id=? AND deleted_at IS NULL AND report_type=?', [req.params.id, req.company.id, DOC_REPORT_TYPE])
    : await query("SELECT COUNT(*) AS total FROM attachments WHERE product_id=? AND company_id=? AND deleted_at IS NULL AND (report_type IS NULL OR report_type<>?)", [req.params.id, req.company.id, DOC_REPORT_TYPE]);
  const limit = isDoc ? MAX_DOC_ATTACHMENTS : MAX_REPORT_ATTACHMENTS;
  if (count.total >= limit) throw new HttpError(409, isDoc ? `每个产品最多可上传 ${limit} 份符合性声明文件` : `每个产品最多可上传 ${limit} 份检测报告或合规附件`);
  const stored = await uploadFile(req.file, req.company.id);
  const reportType = isDoc ? DOC_REPORT_TYPE : (ATTACHMENT_TYPE_VALUES.has(req.body.reportType) ? req.body.reportType : 'report');
  // 默认不允许下载；未显式传值时同样按不可下载处理
  const downloadable = req.body.downloadable === '1' || req.body.downloadable === 'true' ? 1 : 0;
  // 展示名称默认取上传文件名（文件名按 UTF-8 还原，避免中文乱码）
  const originalName = decodeUploadName(req.file.originalname);
  const displayName = String(req.body.displayName || '').trim().slice(0, 255) || originalName;
  const displayNameEn = cleanDisplayNameEn(req.body.displayNameEn);
  // 从「证书报告清单」点进来上传的，记录所属清单项；清单外的附件为空
  const standardType = cleanStandardCertificate(req.body.standardType);
  const result = await query(
    `INSERT INTO attachments(company_id,product_id,original_name,display_name,display_name_en,storage_key,url,report_type,standard_type,report_no,valid_until,downloadable,file_size,mime_type,created_by)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [req.company.id, req.params.id, originalName, displayName, displayNameEn,
      stored.key, stored.url, reportType, standardType, req.body.reportNo || null, req.body.validUntil || null, downloadable,
      req.file.size, mimeType, req.user.id]);
  await markProductDirty(req.params.id, req.company.id);
  res.status(201).json({ id: result.insertId, url: stored.url, message: isDoc ? '符合性声明文件已上传' : 'PDF 附件已上传' });
}));

/** 批量保存附件英文展示名（自动翻译结果回填），需重新发布后才对公开页生效。 */
router.put('/:id/attachments/display-names', requirePermission('edit'), asyncHandler(async (req, res) => {
  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  if (!items.length) throw new HttpError(400, '没有需要保存的英文展示名');
  if (items.length > MAX_REPORT_ATTACHMENTS) throw new HttpError(400, `一次最多更新 ${MAX_REPORT_ATTACHMENTS} 份附件`);
  const updates = items
    .map((item) => ({ id: Number(item?.id), displayNameEn: cleanDisplayNameEn(item?.displayNameEn) }))
    .filter((item) => Number.isSafeInteger(item.id) && item.id > 0);
  if (!updates.length) throw new HttpError(400, '附件参数无效');
  const rows = await query(
    `SELECT id FROM attachments WHERE product_id=? AND company_id=? AND deleted_at IS NULL AND id IN (${updates.map(() => '?').join(',')})`,
    [req.params.id, req.company.id, ...updates.map((item) => item.id)]);
  const owned = new Set(rows.map((row) => Number(row.id)));
  const valid = updates.filter((item) => owned.has(item.id));
  if (!valid.length) throw new HttpError(404, '附件不存在');
  await transaction(async (tx) => {
    for (const item of valid) {
      await tx.query('UPDATE attachments SET display_name_en=? WHERE id=? AND product_id=? AND company_id=? AND deleted_at IS NULL',
        [item.displayNameEn, item.id, req.params.id, req.company.id]);
    }
    await markProductDirty(req.params.id, req.company.id, tx.query);
  });
  res.json({ message: `已保存 ${valid.length} 份附件的英文展示名` });
}));

router.put('/:id/attachments/:attachmentId', requirePermission('edit'), asyncHandler(async (req, res) => {
  const attachmentId = Number(req.params.attachmentId);
  const current = await query('SELECT report_type,downloadable FROM attachments WHERE id=? AND product_id=? AND company_id=? AND deleted_at IS NULL', [attachmentId, req.params.id, req.company.id]);
  if (!current.length) throw new HttpError(404, '附件不存在');
  // 符合性声明（DOC）与检测报告 / 证书不互相转换：DOC 允许图片，其它类型只接受 PDF
  const wasDoc = current[0].report_type === DOC_REPORT_TYPE;
  if (req.body.reportType !== undefined && (req.body.reportType === DOC_REPORT_TYPE) !== wasDoc) {
    throw new HttpError(400, wasDoc ? '符合性声明文件不能改为检测报告或证书，如需调整请删除后重新上传' : '检测报告 / 证书不能改为符合性声明，请通过「符合性声明（DOC）」入口上传');
  }
  // 未传的字段保持原值，避免编辑其它信息时被默认值覆盖
  const reportType = req.body.reportType === undefined
    ? (current[0].report_type || 'report')
    : (ATTACHMENT_TYPE_VALUES.has(req.body.reportType) ? req.body.reportType : (current[0].report_type || 'report'));
  const downloadable = req.body.downloadable === undefined
    ? Number(current[0].downloadable)
    : (req.body.downloadable === false || req.body.downloadable === 0 || req.body.downloadable === '0' ? 0 : 1);
  const displayName = req.body.displayName === undefined
    ? undefined
    : (String(req.body.displayName || '').trim().slice(0, 255) || null);
  await transaction(async (tx) => {
    // 仅更新请求中出现的字段，未传的保持原值
    const sets = ['report_type=?', 'downloadable=?'];
    const params = [reportType, downloadable];
    if (displayName !== undefined) { sets.unshift('display_name=?'); params.unshift(displayName); }
    if (req.body.displayNameEn !== undefined) { sets.push('display_name_en=?'); params.push(cleanDisplayNameEn(req.body.displayNameEn)); }
    if (req.body.reportNo !== undefined) { sets.push('report_no=?'); params.push(String(req.body.reportNo || '').trim().slice(0, 190) || null); }
    if (req.body.validUntil !== undefined) { sets.push('valid_until=?'); params.push(req.body.validUntil || null); }
    // 传空字符串表示移出清单项
    if (req.body.standardType !== undefined) { sets.push('standard_type=?'); params.push(cleanStandardCertificate(req.body.standardType)); }
    const result = await tx.query(
      `UPDATE attachments SET ${sets.join(',')} WHERE id=? AND product_id=? AND company_id=? AND deleted_at IS NULL`,
      [...params, attachmentId, req.params.id, req.company.id]);
    if (!result.affectedRows) throw new HttpError(404, '附件不存在');
    await tx.query('DELETE FROM reminder_logs WHERE attachment_id=?', [attachmentId]);
    await markProductDirty(req.params.id, req.company.id, tx.query);
  });
  res.json({ message: '报告信息已更新，有效期提醒将按新日期重新计算' });
}));

/**
 * 附件「单独分享」开关（管理后台）：开启后给这份附件生成一条分享链接，可以单独发给客户访问；
 * 关闭后清除链接。附件本身在公开追溯页照常显示，不受影响。
 * 链接页在线预览，是否可下载由附件的「允许下载」决定。
 * 这里只需要登录成员有编辑权限，不需要企业分享密码；公开追溯页上的分享走 /api/public/…，凭据是企业分享密码。
 */
const readShareAttachment = async (req) => {
  const rows = await query('SELECT id,product_id,company_id,share_token FROM attachments WHERE id=? AND product_id=? AND company_id=? AND deleted_at IS NULL',
    [Number(req.params.attachmentId), req.params.id, req.company.id]);
  if (!rows.length) throw new HttpError(404, '附件不存在');
  return rows[0];
};

/** 分享设置弹窗打开时读取：现有的分享状态与链接。 */
router.get('/:id/attachments/:attachmentId/share', requirePermission('edit'), asyncHandler(async (req, res) => {
  const row = await readShareAttachment(req);
  res.json({ shareEnabled: Boolean(row.share_token), sharePath: row.share_token ? sharePathOf(row.share_token) : null });
}));

router.put('/:id/attachments/:attachmentId/share', requirePermission('edit'), asyncHandler(async (req, res) => {
  const row = await readShareAttachment(req);
  res.json(await saveShareSetting({ row, enabled: req.body?.enabled !== false, executor: query }));
}));

router.delete('/:id/attachments/:attachmentId', requirePermission('delete'), asyncHandler(async (req, res) => {
  const result = await query(
    'UPDATE attachments SET deleted_at=NOW(),deleted_by=? WHERE id=? AND product_id=? AND company_id=? AND deleted_at IS NULL',
    [req.user.id, req.params.attachmentId, req.params.id, req.company.id]);
  if (!result.affectedRows) throw new HttpError(404, '附件不存在');
  await markProductDirty(req.params.id, req.company.id);
  res.json({ message: '附件已移入回收站，公开链接立即失效；可在回收站恢复' });
}));

/** 从回收站恢复附件：恢复后需重新发布，公开页才会再次展示。同类附件已到数量上限时拒绝，避免绕过上传时的上限校验。 */
router.post('/:id/attachments/:attachmentId/restore', requirePermission('delete'), asyncHandler(async (req, res) => {
  const rows = await query('SELECT id,report_type FROM attachments WHERE id=? AND product_id=? AND company_id=? AND deleted_at IS NOT NULL',
    [req.params.attachmentId, req.params.id, req.company.id]);
  if (!rows.length) throw new HttpError(404, '回收站中没有这份附件');
  const isDoc = rows[0].report_type === DOC_REPORT_TYPE;
  const [count] = isDoc
    ? await query('SELECT COUNT(*) AS total FROM attachments WHERE product_id=? AND company_id=? AND deleted_at IS NULL AND report_type=?', [req.params.id, req.company.id, DOC_REPORT_TYPE])
    : await query("SELECT COUNT(*) AS total FROM attachments WHERE product_id=? AND company_id=? AND deleted_at IS NULL AND (report_type IS NULL OR report_type<>?)", [req.params.id, req.company.id, DOC_REPORT_TYPE]);
  const limit = isDoc ? MAX_DOC_ATTACHMENTS : MAX_REPORT_ATTACHMENTS;
  if (count.total >= limit) {
    throw new HttpError(409, isDoc
      ? `每个产品最多可关联 ${limit} 份符合性声明文件，请先移除其它文件再恢复`
      : `每个产品最多可关联 ${limit} 份检测报告或合规附件，请先移除其它附件再恢复`);
  }
  const result = await query(
    'UPDATE attachments SET deleted_at=NULL,deleted_by=NULL WHERE id=? AND product_id=? AND company_id=? AND deleted_at IS NOT NULL',
    [req.params.attachmentId, req.params.id, req.company.id]);
  if (!result.affectedRows) throw new HttpError(404, '回收站中没有这份附件');
  await markProductDirty(req.params.id, req.company.id);
  res.json({ message: '附件已恢复，重新发布后公开页会更新' });
}));

/** 批量移入回收站：只处理本产品下、本企业的正常附件，忽略不存在的 ID，不清理存储文件。 */
router.post('/:id/attachments/batch-delete', requirePermission('delete'), asyncHandler(async (req, res) => {
  const input = Array.isArray(req.body?.ids) ? req.body.ids : [];
  const ids = [...new Set(input.map(Number))].filter((id) => Number.isSafeInteger(id) && id > 0);
  if (!ids.length) throw new HttpError(400, '请先勾选要删除的附件');
  const result = await query(
    `UPDATE attachments SET deleted_at=NOW(),deleted_by=? WHERE product_id=? AND company_id=? AND deleted_at IS NULL AND id IN (${ids.map(() => '?').join(',')})`,
    [req.user.id, req.params.id, req.company.id, ...ids]);
  if (!result.affectedRows) throw new HttpError(404, '附件不存在');
  await markProductDirty(req.params.id, req.company.id);
  res.json({ count: result.affectedRows, message: `已移入回收站 ${result.affectedRows} 份附件` });
}));

export default router;
