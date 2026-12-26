import { Router } from 'express';
import { query, transaction } from '../db.js';
import { authenticate, companyContext, requireActiveSubscription, requirePermission } from '../middleware/auth.js';
import { listProductOptions } from '../services/products.js';
import { normalizeDynamicRecord, normalizeDynamicRecords, RECORD_STATUS, RECORD_TYPES, summarizeDynamicRecords } from '../../../shared/dynamicRecords.js';
import { asyncHandler, HttpError, pageParams } from '../utils.js';

const router = Router();
router.use(authenticate, companyContext);
router.use((req, res, next) => (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)
  ? requireActiveSubscription(req, res, next)
  : next()));

function serializeRecord(row) {
  return {
    id: row.id,
    productId: row.product_id,
    serialNo: row.serial_no || null,
    batchNo: row.batch_no || null,
    type: row.type,
    value: row.value === null || row.value === undefined ? null : Number(row.value),
    content: row.content || null,
    occurredAt: row.occurred_at,
    source: row.source,
    status: row.status,
    createdAt: row.created_at,
  };
}

async function assertOwnProduct(productId, companyId) {
  const rows = await query('SELECT id FROM products WHERE id=? AND company_id=? AND deleted_at IS NULL', [productId, companyId]);
  if (!rows.length) throw new HttpError(404, '产品不存在');
}

router.get('/options', asyncHandler(async (req, res) => {
  res.json({ recordTypes: RECORD_TYPES, products: await listProductOptions(req.company.id) });
}));

router.get('/', asyncHandler(async (req, res) => {
  const { page, pageSize, offset } = pageParams(req.query);
  const conditions = ['r.company_id=?', "r.status='active'"];
  const params = [req.company.id];
  const productId = Number(req.query.productId);
  if (productId) { conditions.push('r.product_id=?'); params.push(productId); }
  const serialNo = String(req.query.serialNo || '').trim();
  if (serialNo) { conditions.push('r.serial_no=?'); params.push(serialNo); }
  const batchNo = String(req.query.batchNo || '').trim();
  if (batchNo) { conditions.push('r.batch_no=?'); params.push(batchNo); }
  if (req.query.type) { conditions.push('r.type=?'); params.push(String(req.query.type)); }
  const where = `WHERE ${conditions.join(' AND ')}`;
  const [list, count] = await Promise.all([
    query(`SELECT r.* FROM product_dynamic_records r ${where} ORDER BY r.occurred_at DESC, r.id DESC LIMIT ? OFFSET ?`, [...params, pageSize, offset]),
    query(`SELECT COUNT(*) AS total FROM product_dynamic_records r ${where}`, params),
  ]);
  res.json({ items: list.map(serializeRecord), total: count[0].total, page, pageSize });
}));

/** 汇总看板：只统计有效记录；按产品过滤时附带各序列号最新 SoH 便于快速筛查。 */
router.get('/summary', asyncHandler(async (req, res) => {
  const productId = Number(req.query.productId);
  const conditions = ["company_id=?", "status='active'"];
  const params = [req.company.id];
  if (productId) { conditions.push('product_id=?'); params.push(productId); }
  const rows = await query(`SELECT * FROM product_dynamic_records WHERE ${conditions.join(' AND ')} ORDER BY occurred_at DESC LIMIT 5000`, params);
  res.json({ ...summarizeDynamicRecords(rows), scope: productId ? { productId } : null });
}));

router.post('/', requirePermission('edit'), asyncHandler(async (req, res) => {
  const result = normalizeDynamicRecord({ ...req.body, source: 'manual' });
  if (!result.ok) throw new HttpError(400, result.error);
  await assertOwnProduct(result.values.productId, req.company.id);
  const v = result.values;
  const inserted = await query(
    `INSERT INTO product_dynamic_records(company_id,product_id,serial_no,batch_no,type,value,content,occurred_at,source,status,created_by)
     VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
    [req.company.id, v.productId, v.serialNo, v.batchNo, v.type, v.value, v.content, v.occurredAt, 'manual', RECORD_STATUS.ACTIVE, req.user.id]);
  const rows = await query('SELECT * FROM product_dynamic_records WHERE id=?', [inserted.insertId]);
  res.status(201).json({ ...serializeRecord(rows[0]), message: '记录已登记' });
}));

/** 批量导入：整批事务写入，任一条校验失败则整批不写入。 */
router.post('/batch', requirePermission('edit'), asyncHandler(async (req, res) => {
  const result = normalizeDynamicRecords(req.body?.records);
  if (!result.ok) throw new HttpError(400, result.error);
  const productIds = [...new Set(result.values.map((item) => item.productId))];
  const owned = await query(`SELECT id FROM products WHERE company_id=? AND deleted_at IS NULL AND id IN (${productIds.map(() => '?').join(',')})`, [req.company.id, ...productIds]);
  if (owned.length !== productIds.length) throw new HttpError(404, '存在不属于本企业的产品');
  const inserted = await transaction(async (tx) => {
    let count = 0;
    for (const v of result.values) {
      await tx.query(
        `INSERT INTO product_dynamic_records(company_id,product_id,serial_no,batch_no,type,value,content,occurred_at,source,status,created_by)
         VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
        [req.company.id, v.productId, v.serialNo, v.batchNo, v.type, v.value, v.content, v.occurredAt, v.source === 'api' ? 'api' : 'import', RECORD_STATUS.ACTIVE, req.user.id]);
      count += 1;
    }
    return count;
  });
  res.status(201).json({ inserted, message: `已导入 ${inserted} 条记录` });
}));

/** 作废记录：更正通过「作废 + 新记录」实现，不物理删除，保留审计链。 */
router.put('/:id/void', requirePermission('edit'), asyncHandler(async (req, res) => {
  const rows = await query('SELECT id,status FROM product_dynamic_records WHERE id=? AND company_id=?', [req.params.id, req.company.id]);
  if (!rows.length) throw new HttpError(404, '记录不存在');
  if (rows[0].status === RECORD_STATUS.VOID) throw new HttpError(400, '该记录已作废');
  await query('UPDATE product_dynamic_records SET status=? WHERE id=? AND company_id=?', [RECORD_STATUS.VOID, req.params.id, req.company.id]);
  res.json({ message: '记录已作废' });
}));

export default router;
