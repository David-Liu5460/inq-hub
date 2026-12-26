/**
 * 解析「关联标签」提交的排版：只接受本企业的排版。
 * 排版已被删除（或不属于本企业）时视为不关联，而不是报错：
 * 正在操作的用户不应该因为标签被他人删除而存不了盘。
 *
 * @param executor 查询函数（query，或事务里的 tx.query）
 * @returns {Promise<number|null>} 排版 id；未引用或无效时为 null
 */
export async function resolveLabelTemplateId(executor, companyId, raw) {
  const id = Number(raw);
  if (raw == null || raw === '' || !Number.isSafeInteger(id) || id <= 0) return null;
  const rows = await executor('SELECT id FROM label_templates WHERE id=? AND company_id=? AND deleted_at IS NULL', [id, companyId]);
  return rows.length ? id : null;
}
