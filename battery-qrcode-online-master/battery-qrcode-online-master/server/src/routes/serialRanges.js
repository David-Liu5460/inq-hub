import { Router } from 'express';
import { query, transaction } from '../db.js';
import { authenticate, companyContext, requireActiveSubscription, requirePermission } from '../middleware/auth.js';
import { BATTERY_TYPE_CODES, formatBatteryCode } from '../../../shared/batteryCode.js';
import { findOverlappingRange, isRangeStatus, RANGE_STATUS, validateRangeBounds } from '../../../shared/serialRange.js';
import { listProductOptions } from '../services/products.js';
import { asyncHandler, HttpError, pageParams } from '../utils.js';

const router = Router();
router.use(authenticate, companyContext);
// 号段属于产品数据，订阅到期后只读，写操作统一拦截
router.use((req, res, next) => (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)
  ? requireActiveSubscription(req, res, next)
  : next()));

/** 序列化号段行：数值列转数字，附带完整明码便于后台核对。 */
function serializeRange(row, enterpriseCode) {
  const code = formatBatteryCode({
    batteryType: row.battery_type,
    enterpriseCode,
    batchNo: row.batch_no,
    serialNo: row.start_no,
  });
  return {
    id: row.id,
    productId: row.product_id,
    batteryType: row.battery_type,
    batchNo: row.batch_no,
    prefix: row.prefix || '',
    startNo: row.start_no,
    endNo: row.end_no,
    status: row.status,
    createdAt: row.created_at,
    // 明码示例用起始流水号拼装，企业号缺失时不给示例，避免生成半截编码
    sampleCode: enterpriseCode ? code : null,
  };
}

/** 读取当前企业的国家溯源平台编码，缺失时为空串。 */
async function enterpriseCodeOf(companyId) {
  const rows = await query('SELECT national_code FROM companies WHERE id=?', [companyId]);
  return String(rows[0]?.national_code || '').trim().toUpperCase();
}

/** 校验产品属于本企业且未删除。 */
async function assertOwnProduct(productId, companyId) {
  const rows = await query('SELECT id FROM products WHERE id=? AND company_id=? AND deleted_at IS NULL', [productId, companyId]);
  if (!rows.length) throw new HttpError(404, '产品不存在');
  return rows[0];
}

/** 号段页的产品下拉：复用产品选项服务，不受列表每页 10 条限制。 */
router.get('/products', asyncHandler(async (req, res) => {
  res.json({ items: await listProductOptions(req.company.id) });
}));

router.get('/', asyncHandler(async (req, res) => {
  const { page, pageSize, offset } = pageParams(req.query);
  const productId = Number(req.query.productId) || null;
  const where = productId ? 'WHERE company_id=? AND product_id=?' : 'WHERE company_id=?';
  const params = productId ? [req.company.id, productId] : [req.company.id];
  const [list, count, enterpriseCode] = await Promise.all([
    query(`SELECT * FROM product_serial_ranges ${where} ORDER BY id DESC LIMIT ? OFFSET ?`,
      [...params, pageSize, offset]),
    // 总数必须沿用产品筛选条件，否则按产品筛选时分页会按全企业的数量计算
    query(`SELECT COUNT(*) AS total FROM product_serial_ranges ${where}`, params),
    enterpriseCodeOf(req.company.id),
  ]);
  res.json({
    items: list.map((row) => serializeRange(row, enterpriseCode)),
    total: count[0].total, page, pageSize,
  });
}));

router.post('/', requirePermission('edit'), asyncHandler(async (req, res) => {
  const productId = Number(req.body?.productId);
  if (!Number.isSafeInteger(productId) || productId < 1) throw new HttpError(400, '请选择产品');
  await assertOwnProduct(productId, req.company.id);
  const batteryType = String(req.body?.batteryType || '').trim().toUpperCase();
  if (!BATTERY_TYPE_CODES.includes(batteryType)) throw new HttpError(400, '请选择有效的电池类型');
  // 批次号统一按大写登记：数据库按不区分大小写匹配、明码与验真也都按大写比对，
  // 若保留大小写差异，「b001」与「B001」会被当成两个批次而绕过重叠校验
  const batchNo = String(req.body?.batchNo || '').trim().toUpperCase();
  if (!batchNo || batchNo.length > 120) throw new HttpError(400, '请填写批次号（不超过 120 字符）');
  const prefix = String(req.body?.prefix || '').trim().toUpperCase().slice(0, 40);
  const bounds = validateRangeBounds(req.body?.startNo, req.body?.endNo);
  if (!bounds.ok) throw new HttpError(400, bounds.error);

  const result = await transaction(async (tx) => {
    // 事务内读取同批次所有有效号段并做重叠校验，避免并发登记出交叉号段
    const existing = await tx.query(
      'SELECT batch_no,prefix,start_num,end_num,status FROM product_serial_ranges WHERE company_id=? AND product_id=? AND batch_no=?',
      [req.company.id, productId, batchNo]);
    const candidate = { batchNo, prefix, startNo: bounds.start, endNo: bounds.end, status: RANGE_STATUS.ACTIVE };
    const conflict = findOverlappingRange(candidate, existing.map((row) => ({
      batchNo: row.batch_no, prefix: row.prefix, startNo: row.start_num, endNo: row.end_num, status: row.status,
    })));
    if (conflict) {
      throw new HttpError(409, `号段与已有区间 ${conflict.startNo}-${conflict.endNo} 重叠，请调整`, {
        conflict: { startNo: conflict.startNo, endNo: conflict.endNo },
      });
    }
    const inserted = await tx.query(
      `INSERT INTO product_serial_ranges(company_id,product_id,battery_type,batch_no,prefix,start_no,end_no,start_num,end_num,status,created_by)
       VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
      [req.company.id, productId, batteryType, batchNo, prefix,
        String(req.body.startNo).trim(), String(req.body.endNo).trim(), bounds.start, bounds.end,
        RANGE_STATUS.ACTIVE, req.user.id]);
    return inserted.insertId;
  });
  const rows = await query('SELECT * FROM product_serial_ranges WHERE id=?', [result]);
  res.status(201).json({ ...serializeRange(rows[0], await enterpriseCodeOf(req.company.id)), message: '号段已登记' });
}));

/** 作废号段：仅改状态，不物理删除，历史验真结论仍可追溯。 */
router.put('/:id/void', requirePermission('edit'), asyncHandler(async (req, res) => {
  const rows = await query('SELECT id,status FROM product_serial_ranges WHERE id=? AND company_id=?', [req.params.id, req.company.id]);
  if (!rows.length) throw new HttpError(404, '号段不存在');
  if (rows[0].status === RANGE_STATUS.VOID) throw new HttpError(400, '该号段已作废');
  await query('UPDATE product_serial_ranges SET status=? WHERE id=? AND company_id=?',
    [RANGE_STATUS.VOID, req.params.id, req.company.id]);
  res.json({ message: '号段已作废，后续验真将不再命中该区间' });
}));

export default router;
