import { HttpError } from '../utils.js';
import { DIMENSION_LABEL } from './traceDimension.js';

/**
 * 状态筛选条件：默认只看正常记录，deleted 可单独查看回收站。
 * alias 用于适配不同查询的表别名（二维码 t、子产品 / 附件等按实际别名传）。
 */
export function traceStatusCondition(statuses, alias = 't') {
  const requested = [...new Set(String(statuses || '').split(',').map((item) => item.trim()).filter(Boolean))];
  if (!requested.length) return `${alias}.deleted_at IS NULL`;
  const active = requested.includes('active');
  const deleted = requested.includes('deleted');
  if (active && deleted) return '1=1';
  return deleted ? `${alias}.deleted_at IS NOT NULL` : `${alias}.deleted_at IS NULL`;
}

/** 移入回收站：只改软删除标记，保留二维码、标签关联与访问统计；重复调用视为成功。 */
export async function softDeleteTraceWithQuery(runQuery, { companyId, traceId, userId }) {
  const result = await runQuery(
    'UPDATE traces SET deleted_at=NOW(),deleted_by=? WHERE id=? AND company_id=? AND deleted_at IS NULL',
    [userId, traceId, companyId]);
  if (!result.affectedRows) {
    const rows = await runQuery('SELECT id FROM traces WHERE id=? AND company_id=?', [traceId, companyId]);
    if (!rows.length) throw new HttpError(404, '二维码不存在');
    // 已在回收站，重复删除按成功处理
  }
  return true;
}

/** 从回收站恢复：同产品同维度已有正常二维码时拒绝，避免公开页出现两张同维度的码。 */
export async function restoreTraceWithQuery(runQuery, { companyId, traceId }) {
  const rows = await runQuery(
    'SELECT id,product_id,type,trace_value FROM traces WHERE id=? AND company_id=? AND deleted_at IS NOT NULL',
    [traceId, companyId]);
  if (!rows.length) throw new HttpError(404, '回收站中没有这张二维码');
  const trace = rows[0];
  const duplicated = await runQuery(
    'SELECT id FROM traces WHERE product_id=? AND type=? AND trace_value=? AND deleted_at IS NULL AND id<>? LIMIT 1',
    [trace.product_id, trace.type, trace.trace_value, traceId]);
  if (duplicated.length) {
    throw new HttpError(409, `该产品已存在相同${DIMENSION_LABEL[trace.type]}的二维码，请先删除现有的二维码再恢复`);
  }
  await runQuery(
    'UPDATE traces SET deleted_at=NULL,deleted_by=NULL WHERE id=? AND company_id=? AND deleted_at IS NOT NULL',
    [traceId, companyId]);
  return trace;
}
