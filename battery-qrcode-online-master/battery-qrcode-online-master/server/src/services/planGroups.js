import { HttpError } from '../utils.js';

const memberColumns = 'c.id,c.name,c.name_en,c.status,c.plan_code,c.plan_expires_at,c.premium_expires_at';

/** 取某公司的共享组信息；不在任何组里时返回 null。 */
export async function describePlanGroup(executor, companyId) {
  const [company] = await executor('SELECT plan_group_id FROM companies WHERE id=?', [companyId]);
  if (!company) throw new HttpError(404, '企业不存在');
  if (!company.plan_group_id) return null;
  const [group] = await executor('SELECT id,primary_company_id,created_at FROM company_plan_groups WHERE id=?', [company.plan_group_id]);
  if (!group) return null;
  const members = await executor(
    `SELECT ${memberColumns} FROM companies c WHERE c.plan_group_id=? ORDER BY c.id`, [group.id]);
  return {
    id: Number(group.id),
    primaryCompanyId: Number(group.primary_company_id),
    members: members.map((row) => ({
      id: Number(row.id), name: row.name, nameEn: row.name_en, status: row.status,
      planCode: row.plan_code, planExpiresAt: row.plan_expires_at, premiumExpiresAt: row.premium_expires_at,
      isPrimary: Number(row.id) === Number(group.primary_company_id),
    })),
  };
}

/**
 * 把某公司的套餐同步到组内其它公司。改套餐 / 续期 / 凭证审核通过后调用；
 * 组内任何一家公司更新套餐都会同步（共享的是同一份会员状态）。返回同步的公司数。
 */
export async function syncPlanToGroup(executor, companyId) {
  const [source] = await executor('SELECT plan_group_id,plan_code,plan_expires_at,premium_expires_at FROM companies WHERE id=?', [companyId]);
  if (!source?.plan_group_id) return 0;
  const result = await executor(
    'UPDATE companies SET plan_code=?,plan_expires_at=?,premium_expires_at=? WHERE plan_group_id=? AND id<>?',
    [source.plan_code, source.plan_expires_at, source.premium_expires_at, source.plan_group_id, companyId]);
  return result.affectedRows || 0;
}

/**
 * 把 companyId 加入 primaryCompanyId 所在的共享组（主公司还没有组时新建，主公司即 primaryCompanyId）。
 * 加入后立即把主公司的套餐复制给 companyId；两家都不能已在其它组里（一家公司只属于一个组）。组内公司数不设上限。
 */
export async function sharePlanWith(executor, { companyId, primaryCompanyId, userId }) {
  if (Number(companyId) === Number(primaryCompanyId)) throw new HttpError(400, '不能与本公司共享');
  const companies = await executor(
    'SELECT id,name,status,plan_group_id FROM companies WHERE id IN (?,?) FOR UPDATE', [companyId, primaryCompanyId]);
  if (companies.length !== 2) throw new HttpError(404, '企业不存在');
  const target = companies.find((row) => Number(row.id) === Number(companyId));
  const primary = companies.find((row) => Number(row.id) === Number(primaryCompanyId));
  if (target.status !== 'active') throw new HttpError(400, '封禁企业不能加入套餐共享');
  if (target.plan_group_id) throw new HttpError(400, `${target.name} 已在其它套餐共享组里，请先解除再共享`);
  let groupId = primary.plan_group_id;
  if (!groupId) {
    const created = await executor('INSERT INTO company_plan_groups(primary_company_id,created_by) VALUES(?,?)', [primaryCompanyId, userId]);
    groupId = created.insertId;
    await executor('UPDATE companies SET plan_group_id=? WHERE id=?', [groupId, primaryCompanyId]);
  }
  await executor('UPDATE companies SET plan_group_id=? WHERE id=?', [groupId, companyId]);
  const synced = await syncPlanToGroup(executor, primaryCompanyId);
  return { groupId: Number(groupId), synced };
}

/** 公司退出共享组：保留当前套餐与到期时间，不再跟随同步。主公司退出时把最早加入的成员提升为主公司。 */
export async function leavePlanGroup(executor, companyId) {
  const group = await describePlanGroup(executor, companyId);
  if (!group) throw new HttpError(400, '该公司没有加入套餐共享组');
  await executor('UPDATE companies SET plan_group_id=NULL WHERE id=?', [companyId]);
  const remaining = group.members.filter((item) => item.id !== Number(companyId));
  if (group.primaryCompanyId === Number(companyId)) {
    if (!remaining.length) {
      await executor('DELETE FROM company_plan_groups WHERE id=?', [group.id]);
    } else {
      await executor('UPDATE company_plan_groups SET primary_company_id=? WHERE id=?', [remaining[0].id, group.id]);
    }
  } else if (!remaining.length) {
    await executor('DELETE FROM company_plan_groups WHERE id=?', [group.id]);
  }
  return { removed: true, remaining: remaining.map((item) => ({ id: item.id, name: item.name, isPrimary: item.id === remaining[0]?.id })) };
}

/** 指定组内某家公司为主公司。组内各公司套餐本就一致，无需再同步。 */
export async function setPlanGroupPrimary(executor, { groupId, companyId }) {
  const [group] = await executor('SELECT id FROM company_plan_groups WHERE id=? FOR UPDATE', [groupId]);
  if (!group) throw new HttpError(404, '套餐共享组不存在');
  const [member] = await executor('SELECT id FROM companies WHERE id=? AND plan_group_id=?', [companyId, groupId]);
  if (!member) throw new HttpError(400, '该公司不在该共享组里');
  await executor('UPDATE company_plan_groups SET primary_company_id=? WHERE id=?', [companyId, groupId]);
  return describePlanGroup(executor, companyId);
}

/** 可加入某公司共享组的候选：未加入任何组、状态正常、不是自己的公司，按名称关键字筛选。 */
export async function listPlanGroupCandidates(executor, { companyId, keyword = '' }) {
  const text = `%${String(keyword).trim().slice(0, 50)}%`;
  const rows = await executor(
    `SELECT id,name,name_en,plan_code,plan_expires_at,premium_expires_at FROM companies
     WHERE id<>? AND status='active' AND plan_group_id IS NULL AND (name LIKE ? OR name_en LIKE ?)
     ORDER BY id DESC LIMIT 30`, [companyId, text, text]);
  return rows.map((row) => ({
    id: Number(row.id), name: row.name, nameEn: row.name_en,
    planCode: row.plan_code, planExpiresAt: row.plan_expires_at, premiumExpiresAt: row.premium_expires_at,
  }));
}
