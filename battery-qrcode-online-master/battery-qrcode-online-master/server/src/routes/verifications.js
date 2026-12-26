import { Router } from 'express';
import { query } from '../db.js';
import { authenticate, companyContext, requireActiveSubscription, requirePermission } from '../middleware/auth.js';
import { listProductOptions } from '../services/products.js';
import { PASSPORT_FIELDS } from '../../../shared/passportFields.js';
import { normalizeVerification, parseScope, sortVerifications, VERIFIER_TYPES, verificationStatus } from '../../../shared/verifications.js';
import { asyncHandler, HttpError, pageParams } from '../utils.js';

const router = Router();
router.use(authenticate, companyContext);
// 核验留痕属于产品合规数据，订阅到期后只读
router.use((req, res, next) => (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)
  ? requireActiveSubscription(req, res, next)
  : next()));

/** 后台视图：完整字段 + 推导状态；公开视图另用 publicVerificationSummary 做白名单投影。 */
function serializeVerification(row) {
  return {
    id: row.id,
    productId: row.product_id,
    verifierName: row.verifier_name,
    verifierType: row.verifier_type,
    reportNo: row.report_no,
    standard: row.standard || null,
    scope: parseScope(row.scope),
    verifiedAt: row.verified_at ? String(row.verified_at).slice(0, 10) : null,
    validUntil: row.valid_until ? String(row.valid_until).slice(0, 10) : null,
    attachmentId: row.attachment_id ? Number(row.attachment_id) : null,
    remark: row.remark || null,
    status: verificationStatus(row),
    createdAt: row.created_at,
  };
}

async function assertOwnProduct(productId, companyId) {
  const rows = await query('SELECT id FROM products WHERE id=? AND company_id=? AND deleted_at IS NULL', [productId, companyId]);
  if (!rows.length) throw new HttpError(404, '产品不存在');
}

/** 表单元数据：机构类型与可作为核验范围的护照字段。 */
router.get('/options', asyncHandler(async (req, res) => {
  res.json({
    verifierTypes: VERIFIER_TYPES,
    fields: PASSPORT_FIELDS.map((field) => ({ key: field.key, label: field.label, visibility: field.visibility })),
    products: await listProductOptions(req.company.id),
  });
}));

router.get('/', asyncHandler(async (req, res) => {
  const { page, pageSize, offset } = pageParams(req.query);
  const productId = Number(req.query.productId) || null;
  const where = productId ? 'WHERE company_id=? AND product_id=?' : 'WHERE company_id=?';
  const params = productId ? [req.company.id, productId] : [req.company.id];
  const [list, count] = await Promise.all([
    query(`SELECT * FROM product_verifications ${where} ORDER BY id DESC LIMIT ? OFFSET ?`, [...params, pageSize, offset]),
    query(`SELECT COUNT(*) AS total FROM product_verifications ${where}`, params),
  ]);
  res.json({ items: sortVerifications(list).map(serializeVerification), total: count[0].total, page, pageSize });
}));

router.post('/', requirePermission('edit'), asyncHandler(async (req, res) => {
  const productId = Number(req.body?.productId);
  if (!Number.isSafeInteger(productId) || productId < 1) throw new HttpError(400, '请选择产品');
  await assertOwnProduct(productId, req.company.id);
  const result = normalizeVerification(req.body);
  if (!result.ok) throw new HttpError(400, result.error);
  const v = result.values;
  if (v.attachmentId) {
    // 附件必须属于同一企业的同一产品，防止把别家企业的文件挂到自己的核验记录上
    const attachments = await query('SELECT id FROM attachments WHERE id=? AND company_id=? AND product_id=? AND deleted_at IS NULL', [v.attachmentId, req.company.id, productId]);
    if (!attachments.length) throw new HttpError(400, '核验报告附件不存在或不属于该产品');
  }
  const inserted = await query(
    `INSERT INTO product_verifications(company_id,product_id,verifier_name,verifier_type,report_no,standard,scope,verified_at,valid_until,attachment_id,remark,created_by)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
    [req.company.id, productId, v.verifierName, v.verifierType, v.reportNo, v.standard, JSON.stringify(v.scope),
      v.verifiedAt, v.validUntil, v.attachmentId, v.remark, req.user.id]);
  const rows = await query('SELECT * FROM product_verifications WHERE id=?', [inserted.insertId]);
  res.status(201).json({ ...serializeVerification(rows[0]), message: '核验记录已登记' });
}));

/** 撤销核验：仅写撤销时间，记录保留以供审计；公开视图立即显示为已撤销。 */
router.put('/:id/revoke', requirePermission('edit'), asyncHandler(async (req, res) => {
  const rows = await query('SELECT id,revoked_at FROM product_verifications WHERE id=? AND company_id=?', [req.params.id, req.company.id]);
  if (!rows.length) throw new HttpError(404, '核验记录不存在');
  if (rows[0].revoked_at) throw new HttpError(400, '该记录已撤销');
  await query('UPDATE product_verifications SET revoked_at=NOW() WHERE id=? AND company_id=?', [req.params.id, req.company.id]);
  res.json({ message: '核验记录已撤销，公开页将不再显示为有效核验' });
}));

export default router;
