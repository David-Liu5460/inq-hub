import { Router } from 'express';
import QRCode from 'qrcode';
import { query } from '../db.js';
import { authenticate, companyContext, requirePermission } from '../middleware/auth.js';
import { serializeProduct } from '../services/products.js';
import { DIMENSION_LABEL, cleanTraceMeta, mergeTraceValues } from '../services/traceDimension.js';
import { defaultTraceValues, ensureTraces, issueTraces } from '../services/traceIssuer.js';
import { cachedVisitStats, loadRegionStats, loadVisitSeries, visitStatsKey } from '../services/visitStats.js';
import { restoreTraceWithQuery, softDeleteTraceWithQuery, traceStatusCondition } from '../services/traceRecycleBin.js';
import { qrDxf, qrSvg } from '../services/qrVector.js';
import { serializeShortLink, shortLinkUrl } from '../services/shortLinks.js';
import { domainSettingsByCompanyId } from '../services/customDomains.js';
import { asyncHandler, HttpError, pageParams, parseJson, randomTraceToken } from '../utils.js';

const router = Router();
router.use(authenticate, companyContext);
// 追溯链接的域名随企业：已验证企业域名的企业用企业域名，其余用平台主域名
const traceUrl = (origin, token) => `${origin}/trace/${token}`;
const companyDomains = (req) => domainSettingsByCompanyId(query, req.company.id);
const QR_OPTIONS = { width: 640, margin: 2, color: { dark: '#14251d', light: '#ffffff' }, errorCorrectionLevel: 'M' };

/** 解析可选的正整数筛选参数。 */
function optionalId(value) {
  if (value == null || value === '') return undefined;
  const id = Number(value);
  if (!Number.isInteger(id) || id < 1) throw new HttpError(400, '统计筛选参数无效');
  return id;
}

/** 是否强制回源（前端手动刷新）。 */
function forceRefresh(value) {
  return value === '1' || value === 'true';
}

router.get('/', asyncHandler(async (req, res) => {
  const { page, pageSize, offset } = pageParams(req.query);
  // statuses=deleted 查看回收站；未指定时只返回正常二维码（与产品列表口径一致）
  const statusFilter = traceStatusCondition(req.query.statuses);
  const [rows, count] = await Promise.all([
    query(`SELECT t.*,p.model,p.product_name,p.batch_no,p.customer_order_no,p.status,
      COALESCE(v.views,0) AS today_views FROM traces t JOIN products p ON p.id=t.product_id AND p.deleted_at IS NULL
      LEFT JOIN trace_visit_daily v ON v.trace_id=t.id AND v.visit_date=CURDATE()
      WHERE t.company_id=? AND ${statusFilter} ORDER BY t.id DESC LIMIT ? OFFSET ?`, [req.company.id, pageSize, offset]),
    query(`SELECT COUNT(*) AS total FROM traces t WHERE t.company_id=? AND ${statusFilter}`, [req.company.id]),
  ]);
  const { traceOrigin, shortLinkOrigin } = await companyDomains(req);
  res.json({ items: rows.map((row) => ({ ...serializeProduct(row), url: traceUrl(traceOrigin, row.token), meta: parseJson(row.meta, null), ...serializeShortLink(row, req.company.id, shortLinkOrigin) })), total: count[0].total, page, pageSize });
}));

/**
 * 在二维码列表里直接修改追溯值（批次号 / 客户单号 / 型号）：二维码图片和链接保持不变，
 * 公开页按这张二维码显示的维度随之变化。与生成二维码相同，需要发布权限；同一产品同一维度下不允许重复。
 */
router.put('/:id/value', requirePermission('publish'), asyncHandler(async (req, res) => {
  const rows = await query('SELECT id,product_id,type,trace_value FROM traces WHERE id=? AND company_id=? AND deleted_at IS NULL', [req.params.id, req.company.id]);
  if (!rows.length) throw new HttpError(404, '二维码不存在');
  const row = rows[0];
  const traceValue = String(req.body?.traceValue ?? '').trim();
  // 型号是产品身份字段，不允许清空；批次 / 订单是单张二维码的维度值，允许留空以停止覆盖公开档案
  if (!traceValue && ['model', 'serial'].includes(row.type)) throw new HttpError(400, `${DIMENSION_LABEL[row.type]}不能为空`);
  if (traceValue.length > 190) throw new HttpError(400, `${DIMENSION_LABEL[row.type]}不能超过 190 个字符`);
  // 随码字段（批次号、生产日期等）：传了 meta 才更新，没传不动
  const metaProvided = req.body?.meta !== undefined;
  if (traceValue !== row.trace_value) {
    // 留空表示清除这张码的维度值：公开页不再用它覆盖产品快照里的批次号 / 订单号
    if (traceValue) {
      const duplicated = await query('SELECT id FROM traces WHERE product_id=? AND type=? AND trace_value=? AND deleted_at IS NULL AND id<>? LIMIT 1',
        [row.product_id, row.type, traceValue, row.id]);
      if (duplicated.length) throw new HttpError(409, `该产品已存在相同${DIMENSION_LABEL[row.type]}的二维码，可直接在列表中查看`, { traceId: duplicated[0].id });
    }
    await query(`UPDATE traces SET trace_value=?${metaProvided ? ',meta=?' : ''} WHERE id=? AND company_id=?`,
      [traceValue, ...(metaProvided ? [cleanTraceMeta(req.body.meta, row.type)] : []), row.id, req.company.id]);
  } else if (metaProvided) {
    await query('UPDATE traces SET meta=? WHERE id=? AND company_id=?', [cleanTraceMeta(req.body.meta, row.type), row.id, req.company.id]);
  }
  res.json({ message: traceValue ? `${DIMENSION_LABEL[row.type]}已更新，二维码图片和链接不变` : `${DIMENSION_LABEL[row.type]}已清空，公开页不再显示该维度值` });
}));

router.get('/stats', asyncHandler(async (req, res) => {
  const requestedDays = Number(req.query.days || 30);
  const days = [7, 30, 90, 180, 365].includes(requestedDays) ? requestedDays : 30;
  const productId = optionalId(req.query.productId);
  const traceId = optionalId(req.query.traceId);
  const key = visitStatsKey('stats', req.company.id, { days, productId, traceId });
  res.json(await cachedVisitStats(key, () => loadVisitSeries(req.company.id, { days, productId, traceId }), { force: forceRefresh(req.query.refresh) }));
}));

router.get('/stats/regions', asyncHandler(async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 10, 1), 50);
  const productId = optionalId(req.query.productId);
  const traceId = optionalId(req.query.traceId);
  const key = visitStatsKey('regions', req.company.id, { productId, traceId, limit });
  res.json(await cachedVisitStats(key, () => loadRegionStats(req.company.id, { productId, traceId, limit }), { force: forceRefresh(req.query.refresh) }));
}));

/** 某产品某维度的候选追溯值：产品信息默认值 + 历史二维码已用值，便于直接选择或在此基础上输入新值。 */
router.get('/values', asyncHandler(async (req, res) => {
  const productId = Number(req.query.productId);
  if (!Number.isInteger(productId) || productId < 1) throw new HttpError(400, '产品参数无效');
  const type = ['batch', 'model', 'order', 'serial'].includes(req.query.type) ? req.query.type : null;
  if (!type) throw new HttpError(400, '请选择批次、型号、客户单号或序列号维度');
  const products = await query('SELECT * FROM products WHERE id=? AND company_id=? AND deleted_at IS NULL', [productId, req.company.id]);
  if (!products.length) throw new HttpError(404, '产品不存在');
  const rows = await query(
    'SELECT trace_value FROM traces WHERE product_id=? AND type=? AND deleted_at IS NULL GROUP BY trace_value ORDER BY MAX(id) DESC LIMIT 50',
    [productId, type]);
  const values = mergeTraceValues(defaultTraceValues(products[0])[type], rows);
  res.json({ type, values, defaultValue: values[0] || '' });
}));

router.post('/', requirePermission('publish'), asyncHandler(async (req, res) => {
  const products = await query('SELECT * FROM products WHERE id=? AND company_id=? AND deleted_at IS NULL', [req.body.productId, req.company.id]);
  if (!products.length) throw new HttpError(404, '产品不存在');
  const type = ['batch', 'model', 'order', 'serial'].includes(req.body.type) ? req.body.type : null;
  if (!type) throw new HttpError(400, '请选择批次、型号、客户单号或序列号维度');
  const productId = products[0].id;
  // 批次号 / 订单号 / 序列号是「这一张二维码」的属性：同一产品可对应多个批次、多个客户订单、多个序列号，
  // 因此允许直接填写新值，不再强制等于产品信息里的默认值（型号维度固定取产品型号）。
  const traceValue = type === 'model'
    ? defaultTraceValues(products[0]).model
    : String(req.body.traceValue || '').trim();
  if (!traceValue) throw new HttpError(400, `请填写${DIMENSION_LABEL[type]}`);
  if (traceValue.length > 190) throw new HttpError(400, `${DIMENSION_LABEL[type]}不能超过 190 个字符`);
  const duplicated = await query('SELECT id FROM traces WHERE product_id=? AND type=? AND trace_value=? AND deleted_at IS NULL LIMIT 1', [productId, type, traceValue]);
  if (duplicated.length) throw new HttpError(409, `该产品已存在相同${DIMENSION_LABEL[type]}的二维码，可直接在列表中查看`, { traceId: duplicated[0].id });
  // 随码字段（批次号、生产日期等）：随这张二维码保存，公开页覆盖产品档案的共享值
  const meta = cleanTraceMeta(req.body.meta, type);
  const token = randomTraceToken();
  const result = await query('INSERT INTO traces(company_id,product_id,type,trace_value,meta,token,created_by) VALUES(?,?,?,?,?,?,?)',
    [req.company.id, productId, type, traceValue, meta, token, req.user.id]);
  const { traceOrigin } = await companyDomains(req);
  res.status(201).json({ id: result.insertId, token, url: traceUrl(traceOrigin, token), message: '追溯二维码已生成' });
}));

/** 批量签发：一次为多个产品按多个批次号 / 客户单号生成二维码，已存在的值自动跳过。 */
router.post('/batch', requirePermission('publish'), asyncHandler(async (req, res) => {
  const entries = Array.isArray(req.body?.entries) ? req.body.entries : [];
  if (!entries.length) throw new HttpError(400, '请填写需要生成的二维码');
  if (entries.length > 50) throw new HttpError(400, '单次最多提交 50 组生成条件');
  const result = await issueTraces({ companyId: req.company.id, userId: req.user.id, entries });
  res.status(201).json({ ...result, message: `已生成 ${result.created.length} 张二维码${result.skipped.length ? `，跳过 ${result.skipped.length} 张（已存在或无效）` : ''}` });
}));

/** 一键补齐：按产品的型号 / 批次号 / 客户单号补上缺失维度的二维码，草稿产品也可提前补齐。 */
router.post('/ensure', requirePermission('publish'), asyncHandler(async (req, res) => {
  const productIds = Array.isArray(req.body?.productIds) ? req.body.productIds : [];
  if (!productIds.length) throw new HttpError(400, '请先选择产品');
  const result = await ensureTraces({ companyId: req.company.id, userId: req.user.id, productIds });
  res.json({ ...result, message: result.created.length
    ? `已补齐 ${result.created.length} 张二维码，公开内容仍以产品最近一次发布为准`
    : '所选产品的默认二维码已齐全' });
}));

/** 二维码列表缩略图：一次返回多张二维码图片，避免列表逐行请求。 */
router.post('/qrcodes', asyncHandler(async (req, res) => {
  const raw = Array.isArray(req.body?.ids) ? req.body.ids : [];
  const ids = [...new Set(raw.map(Number))]
    .filter((id) => Number.isSafeInteger(id) && id > 0).slice(0, 100);
  if (!ids.length) throw new HttpError(400, '请选择二维码');
  const rows = await query(
    `SELECT id,token FROM traces WHERE company_id=? AND deleted_at IS NULL AND id IN (${ids.map(() => '?').join(',')})`,
    [req.company.id, ...ids]);
  const { traceOrigin } = await companyDomains(req);
  const items = await Promise.all(rows.map(async (row) => {
    const url = traceUrl(traceOrigin, row.token);
    return { id: row.id, url, dataUrl: await QRCode.toDataURL(url, QR_OPTIONS) };
  }));
  res.json({ items });
}));

router.get('/:id/qrcode', asyncHandler(async (req, res) => {
  const rows = await query('SELECT token FROM traces WHERE id=? AND company_id=? AND deleted_at IS NULL', [req.params.id, req.company.id]);
  if (!rows.length) throw new HttpError(404, '二维码不存在');
  const { traceOrigin } = await companyDomains(req);
  const url = traceUrl(traceOrigin, rows[0].token);
  const dataUrl = await QRCode.toDataURL(url, QR_OPTIONS);
  res.json({ dataUrl, url });
}));

/** 纯二维码矢量文件：svg 用于通用激光软件，dxf 用于镭雕机（毫米单位、LWPOLYLINE 矩形）。 */
router.get('/:id/qrcode/vector', asyncHandler(async (req, res) => {
  const format = String(req.query.format || '').toLowerCase();
  if (format !== 'svg' && format !== 'dxf') throw new HttpError(400, '矢量格式仅支持 svg 或 dxf');
  const rows = await query('SELECT token FROM traces WHERE id=? AND company_id=? AND deleted_at IS NULL', [req.params.id, req.company.id]);
  if (!rows.length) throw new HttpError(404, '二维码不存在');
  const { traceOrigin } = await companyDomains(req);
  const url = traceUrl(traceOrigin, rows[0].token);
  const content = format === 'svg' ? await qrSvg(url) : qrDxf(url);
  res.json({ content, format, url });
}));

/**
 * 开关某一张二维码的短链二维码：同一产品的多张二维码（批次 / 客户单号 / 型号）各自独立，
 * 保存后实时生效，无需重新发布。回收站里的二维码不能开关。
 */
router.put('/:id/short-link', requirePermission('publish'), asyncHandler(async (req, res) => {
  const enabled = req.body?.enabled === true;
  const rows = await query('SELECT id,product_id,short_link_enabled FROM traces WHERE id=? AND company_id=? AND deleted_at IS NULL', [req.params.id, req.company.id]);
  if (!rows.length) throw new HttpError(404, '二维码不存在');
  // 值没变化时 affectedRows 为 0，所以开关状态以更新后读回的记录为准
  if (Number(rows[0].short_link_enabled) !== (enabled ? 1 : 0)) {
    await query('UPDATE traces SET short_link_enabled=? WHERE id=? AND company_id=? AND deleted_at IS NULL', [enabled ? 1 : 0, req.params.id, req.company.id]);
    rows[0].short_link_enabled = enabled ? 1 : 0;
  }
  const { shortLinkOrigin } = await companyDomains(req);
  res.json(serializeShortLink(rows[0], req.company.id, shortLinkOrigin));
}));

/**
 * 短链二维码：某一张二维码开启短链接后多出的一张码，编码固定地址 /t/{企业id}/{产品id}/{二维码id}（与普通二维码同一套画法）。
 * format=png 返回 dataUrl；svg / dxf 返回矢量文本。该二维码未开启短链接时视为不存在。
 */
router.get('/:id/short-qrcode', asyncHandler(async (req, res) => {
  const rows = await query('SELECT id,product_id,short_link_enabled FROM traces WHERE id=? AND company_id=? AND deleted_at IS NULL', [req.params.id, req.company.id]);
  if (!rows.length) throw new HttpError(404, '二维码不存在');
  if (Number(rows[0].short_link_enabled) !== 1) throw new HttpError(404, '该二维码未开启短链接');
  const format = String(req.query.format || 'png').toLowerCase();
  const { shortLinkOrigin } = await companyDomains(req);
  const url = shortLinkUrl(req.company.id, rows[0].product_id, rows[0].id, shortLinkOrigin);
  if (format === 'png') { res.json({ dataUrl: await QRCode.toDataURL(url, QR_OPTIONS), url, format }); return; }
  if (format !== 'svg' && format !== 'dxf') throw new HttpError(400, '矢量格式仅支持 svg 或 dxf');
  res.json({ content: format === 'svg' ? await qrSvg(url) : qrDxf(url), url, format });
}));

router.delete('/:id', requirePermission('delete'), asyncHandler(async (req, res) => {
  await softDeleteTraceWithQuery(query, { companyId: req.company.id, traceId: req.params.id, userId: req.user.id });
  res.json({ message: '二维码已移入回收站，原链接立即失效；可在列表筛选「已删除」查看并恢复' });
}));

router.post('/:id/restore', requirePermission('delete'), asyncHandler(async (req, res) => {
  await restoreTraceWithQuery(query, { companyId: req.company.id, traceId: req.params.id });
  res.json({ message: '二维码已恢复，公开链接重新生效' });
}));

export default router;
