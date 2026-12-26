import { Router } from 'express';
import { query } from '../db.js';
import { authenticate, companyContext, requirePermission } from '../middleware/auth.js';
import { productFields, productPayload, serializeProduct } from '../services/products.js';
import { traceStatusCondition } from '../services/traceRecycleBin.js';
import { asyncHandler, HttpError, pageParams, parseJson, required } from '../utils.js';

const router = Router();
router.use(authenticate, companyContext);

router.get('/', asyncHandler(async (req, res) => {
  const { page, pageSize, offset } = pageParams(req.query);
  const filter = traceStatusCondition(req.query.statuses, 'pt');
  const [rows, count] = await Promise.all([
    query(`SELECT pt.* FROM product_templates pt WHERE pt.company_id=? AND ${filter} ORDER BY pt.updated_at DESC,pt.id DESC LIMIT ? OFFSET ?`,
      [req.company.id, pageSize, offset]),
    query(`SELECT COUNT(*) AS total FROM product_templates pt WHERE pt.company_id=? AND ${filter}`, [req.company.id]),
  ]);
  res.json({ items: rows.map((row) => ({ ...serializeProduct(row), payload: parseJson(row.payload, {}) })), total: count[0].total, page, pageSize });
}));

router.get('/options', asyncHandler(async (req, res) => {
  const rows = await query('SELECT id,name,description FROM product_templates WHERE company_id=? AND deleted_at IS NULL ORDER BY name LIMIT 1000', [req.company.id]);
  res.json(rows); // 非分页模板选项，最多 1000 条
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const rows = await query('SELECT * FROM product_templates WHERE id=? AND company_id=? AND deleted_at IS NULL', [req.params.id, req.company.id]);
  if (!rows.length) throw new HttpError(404, '模板不存在');
  res.json({ ...serializeProduct(rows[0]), payload: parseJson(rows[0].payload, {}) });
}));

router.post('/', requirePermission('edit'), asyncHandler(async (req, res) => {
  const name = required(req.body.name, '请输入模板名称');
  const source = req.body.payload || {};
  productPayload(source, false);
  const payload = Object.fromEntries(Object.keys(productFields).map((key) => [key, source[key] ?? null]));
  const result = await query('INSERT INTO product_templates(company_id,name,description,payload,created_by) VALUES(?,?,?,?,?)',
    [req.company.id, name, req.body.description || null, JSON.stringify(payload), req.user.id]);
  res.status(201).json({ id: result.insertId, message: '产品模板已创建' });
}));

router.put('/:id', requirePermission('edit'), asyncHandler(async (req, res) => {
  const name = required(req.body.name, '请输入模板名称');
  const source = req.body.payload || {};
  productPayload(source, false);
  const payload = Object.fromEntries(Object.keys(productFields).map((key) => [key, source[key] ?? null]));
  const result = await query('UPDATE product_templates SET name=?,description=?,payload=? WHERE id=? AND company_id=? AND deleted_at IS NULL',
    [name, req.body.description || null, JSON.stringify(payload), req.params.id, req.company.id]);
  if (!result.affectedRows) throw new HttpError(404, '模板不存在');
  res.json({ message: '产品模板已更新' });
}));

router.delete('/:id', requirePermission('delete'), asyncHandler(async (req, res) => {
  const result = await query('UPDATE product_templates SET deleted_at=NOW(),deleted_by=? WHERE id=? AND company_id=? AND deleted_at IS NULL',
    [req.user.id, req.params.id, req.company.id]);
  if (!result.affectedRows) throw new HttpError(404, '模板不存在');
  res.json({ message: '模板已移入回收站，可在列表筛选「已删除」恢复' });
}));

router.post('/:id/restore', requirePermission('delete'), asyncHandler(async (req, res) => {
  const result = await query(
    'UPDATE product_templates SET deleted_at=NULL,deleted_by=NULL WHERE id=? AND company_id=? AND deleted_at IS NOT NULL',
    [req.params.id, req.company.id]);
  if (!result.affectedRows) throw new HttpError(404, '回收站中没有这个模板');
  res.json({ message: '模板已恢复，新建产品时可再次选用' });
}));

export default router;
