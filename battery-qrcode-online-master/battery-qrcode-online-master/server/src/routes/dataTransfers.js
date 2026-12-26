import { Router } from 'express';
import { query } from '../db.js';
import { authenticate, companyContext, requireActiveSubscription, requirePermission } from '../middleware/auth.js';
import { serializeProduct, listProductOptions } from '../services/products.js';
import { PASSPORT_FIELDS } from '../../../shared/passportFields.js';
import {
  authorizationStatus, fieldsForTransfer, normalizeAuthorization, parseFieldList,
} from '../../../shared/dataTransfer.js';
import { asyncHandler, HttpError, pageParams } from '../utils.js';

const router = Router();
router.use(authenticate, companyContext);
router.use((req, res, next) => (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)
  ? requireActiveSubscription(req, res, next)
  : next()));

function serializeAuthorization(row) {
  return {
    id: row.id,
    purpose: row.purpose,
    recipient: row.recipient,
    recipientRegion: row.recipient_region || null,
    legalBasis: row.legal_basis,
    fields: parseFieldList(row.fields),
    fieldLabels: parseFieldList(row.fields).map((key) => PASSPORT_FIELDS.find((field) => field.key === key)?.label || key),
    expiresAt: row.expires_at ? String(row.expires_at).slice(0, 10) : null,
    remark: row.remark || null,
    status: authorizationStatus(row),
    createdAt: row.created_at,
  };
}

/** 表单元数据：可授权字段（排除 restricted）及其默认是否已在公开白名单内；附带产品下拉供导出预览。 */
router.get('/options', asyncHandler(async (req, res) => {
  res.json({
    fields: PASSPORT_FIELDS
      .filter((field) => field.visibility !== 'restricted')
      .map((field) => ({ key: field.key, label: field.label, visibility: field.visibility, publicByDefault: field.visibility === 'public' })),
    products: await listProductOptions(req.company.id),
  });
}));

router.get('/', asyncHandler(async (req, res) => {
  const { page, pageSize, offset } = pageParams(req.query);
  const [list, count] = await Promise.all([
    query('SELECT * FROM data_transfer_authorizations WHERE company_id=? ORDER BY id DESC LIMIT ? OFFSET ?', [req.company.id, pageSize, offset]),
    query('SELECT COUNT(*) AS total FROM data_transfer_authorizations WHERE company_id=?', [req.company.id]),
  ]);
  res.json({ items: list.map(serializeAuthorization), total: count[0].total, page, pageSize });
}));

/**
 * 导出预览：给定授权与本企业某产品，返回实际会出境的字段集合，供企业导出前核对。
 * 只读，不产生任何对外传输。
 */
router.get('/:id/preview', asyncHandler(async (req, res) => {
  const auths = await query('SELECT * FROM data_transfer_authorizations WHERE id=? AND company_id=?', [req.params.id, req.company.id]);
  if (!auths.length) throw new HttpError(404, '授权记录不存在');
  const productId = Number(req.query.productId);
  if (!Number.isSafeInteger(productId) || productId < 1) throw new HttpError(400, '请选择产品');
  const products = await query('SELECT * FROM products WHERE id=? AND company_id=? AND deleted_at IS NULL', [productId, req.company.id]);
  if (!products.length) throw new HttpError(404, '产品不存在');
  const result = fieldsForTransfer(serializeProduct(products[0]), auths[0]);
  res.json({
    ...result,
    fieldLabels: Object.fromEntries(Object.keys(result.fields).map((key) => [key, PASSPORT_FIELDS.find((field) => field.key === key)?.label || key])),
  });
}));

router.post('/', requirePermission('edit'), asyncHandler(async (req, res) => {
  const result = normalizeAuthorization(req.body);
  if (!result.ok) throw new HttpError(400, result.error);
  const v = result.values;
  const inserted = await query(
    `INSERT INTO data_transfer_authorizations(company_id,purpose,recipient,recipient_region,legal_basis,fields,expires_at,remark,created_by)
     VALUES(?,?,?,?,?,?,?,?,?)`,
    [req.company.id, v.purpose, v.recipient, v.recipientRegion, v.legalBasis, JSON.stringify(v.fields), v.expiresAt, v.remark, req.user.id]);
  const rows = await query('SELECT * FROM data_transfer_authorizations WHERE id=?', [inserted.insertId]);
  res.status(201).json({ ...serializeAuthorization(rows[0]), message: '授权记录已登记' });
}));

/** 撤销授权：撤销后该授权不能再追加任何字段，仅保留记录供审计。 */
router.put('/:id/revoke', requirePermission('edit'), asyncHandler(async (req, res) => {
  const rows = await query('SELECT id,revoked_at FROM data_transfer_authorizations WHERE id=? AND company_id=?', [req.params.id, req.company.id]);
  if (!rows.length) throw new HttpError(404, '授权记录不存在');
  if (rows[0].revoked_at) throw new HttpError(400, '该授权已撤销');
  await query('UPDATE data_transfer_authorizations SET revoked_at=NOW() WHERE id=? AND company_id=?', [req.params.id, req.company.id]);
  res.json({ message: '授权已撤销' });
}));

export default router;
