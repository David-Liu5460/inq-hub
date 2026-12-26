import { transaction } from '../db.js';
import { buildPublishedPayload } from './products.js';
import { ensureFirstPublishTraces } from './traceIssuer.js';

/** 新建主产品是否自动发布首版：需具备发布权限且订阅有效，避免绕过权限与付费墙。 */
export function canAutoPublishFirstVersion(company) {
  if (!company || company.subscriptionExpired) return false;
  return company.role === 'owner' || company.role === 'admin'
    || (Array.isArray(company.permissions) && company.permissions.includes('publish'));
}

/** 可直接注入事务查询函数，便于单个与批量发布复用及回归测试。 */
export async function publishProductWithQuery(runQuery, { companyId, productId, userId, description = null, createModelQrcode = true }) {
  const result = await runQuery(
    `UPDATE products SET status='published',review_status='approved',reviewed_by=?,reviewed_at=NOW(),review_comment=NULL,
     published_at=NOW(),offline_by=NULL,offline_at=NULL,offline_reason=NULL,updated_by=?
     WHERE id=? AND company_id=? AND deleted_at IS NULL AND status IN ('draft','pending','published')
       AND NOT (status='published' AND review_status='approved')`,
    [userId, userId, productId, companyId]);
  // 产品不存在 / 已删除，或已是发布且审核通过的最新版（没有未发布修改）：都不生成新版本。
  // 否则重复点一次发布就多出一个内容相同的版本，版本历史和「回退公开版本」的列表会被这些重复版本塞满。
  if (!result.affectedRows) return null;
  const rows = await runQuery('SELECT * FROM products WHERE id=? AND company_id=? AND deleted_at IS NULL', [productId, companyId]);
  const attachments = await runQuery('SELECT * FROM attachments WHERE product_id=? AND company_id=? AND deleted_at IS NULL ORDER BY id DESC', [productId, companyId]);
  const payload = buildPublishedPayload(rows[0], attachments);
  const versions = await runQuery('SELECT COALESCE(MAX(version_no),0)+1 AS next_version FROM product_versions WHERE product_id=?', [productId]);
  const versionNo = versions[0].next_version;
  await runQuery(
    'INSERT INTO product_versions(company_id,product_id,version_no,payload,description,created_by) VALUES(?,?,?,?,?,?)',
    [companyId, productId, versionNo, payload, description, userId]);
  await runQuery('UPDATE products SET published_payload=?,published_version_no=? WHERE id=? AND company_id=?',
    [payload, versionNo, productId, companyId]);
  const history = await runQuery('SELECT id FROM product_versions WHERE product_id=? ORDER BY version_no DESC', [productId]);
  const staleIds = history.slice(3).map((item) => item.id);
  if (staleIds.length) {
    await runQuery(`DELETE FROM product_versions WHERE product_id=? AND id IN (${staleIds.map(() => '?').join(',')})`, [productId, ...staleIds]);
  }
  const traces = await ensureFirstPublishTraces(runQuery, { companyId, productId, userId, enabled: createModelQrcode });
  return { versionNo, payload, traces };
}

/** 直接发布当前产品内容，生成公开快照与发布版本，不经过审核状态。 */
export async function publishProduct(input) {
  return transaction(async (tx) => publishProductWithQuery(tx.query, input));
}
