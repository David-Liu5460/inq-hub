import { HttpError, maskEmail, maskName } from '../utils.js';

/**
 * 按企业名称查重（去首尾空格、忽略大小写）。executor 为 (sql, params) => rows，
 * 便于创建接口复用事务内的 tx.query，也便于单测注入。
 */
export async function findCompanyByName(executor, name) {
  const normalized = String(name || '').trim();
  if (!normalized) return null;
  const rows = await executor(
    `SELECT c.id,c.name,c.created_by,u.name AS creator_name,u.email AS creator_email
     FROM companies c LEFT JOIN users u ON u.id=c.created_by
     WHERE LOWER(TRIM(c.name))=LOWER(?) ORDER BY c.id LIMIT 1`, [normalized]);
  return rows.length ? rows[0] : null;
}

/** 对外只暴露企业名称与打码后的创建人信息，不返回完整姓名、邮箱等联系方式。 */
export function serializeDuplicateCompany(existing, currentUserId) {
  return {
    exists: true,
    company: { id: Number(existing.id), name: existing.name },
    creator: {
      name: maskName(existing.creator_name),
      email: maskEmail(existing.creator_email),
    },
    isSelfCreated: Number(existing.created_by) === Number(currentUserId),
  };
}

/** 创建企业的服务端兜底校验：同名命中即 409，并带回可展示的打码创建人信息。 */
export async function assertUniqueCompanyName(executor, name, currentUserId) {
  const existing = await findCompanyByName(executor, name);
  if (!existing) return;
  throw new HttpError(409,
    `企业「${existing.name}」已存在，请勿重复创建；请联系创建人在「成员与企业」中邀请您加入。`,
    { duplicateCompany: serializeDuplicateCompany(existing, currentUserId) });
}
