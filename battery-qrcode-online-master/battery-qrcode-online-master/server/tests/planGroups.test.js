import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describePlanGroup, leavePlanGroup, setPlanGroupPrimary, sharePlanWith, syncPlanToGroup } from '../src/services/planGroups.js';

/** 内存版 companies / company_plan_groups：只实现 planGroups 用到的 SQL。 */
function fakeDb(companies) {
  const rows = new Map(companies.map((row) => [row.id, { plan_group_id: null, plan_code: 'trial', plan_expires_at: '2026-12-07', premium_expires_at: null, status: 'active', ...row }]));
  const groups = new Map();
  let nextGroupId = 1;
  const members = (groupId) => [...rows.values()].filter((row) => row.plan_group_id === groupId);
  const executor = async (sql, params = []) => {
    if (sql.startsWith('SELECT plan_group_id,plan_code,plan_expires_at,premium_expires_at FROM companies WHERE id=?')) {
      const row = rows.get(params[0]);
      return row ? [row] : [];
    }
    if (sql.startsWith('SELECT plan_group_id FROM companies WHERE id=?')) {
      const row = rows.get(params[0]);
      return row ? [{ plan_group_id: row.plan_group_id }] : [];
    }
    if (sql.startsWith('SELECT id,primary_company_id,created_at FROM company_plan_groups WHERE id=?')) {
      const group = groups.get(params[0]);
      return group ? [{ ...group }] : [];
    }
    if (sql.startsWith('SELECT c.id,c.name,c.name_en,c.status,c.plan_code,c.plan_expires_at,c.premium_expires_at FROM companies c WHERE c.plan_group_id=?')) {
      return members(params[0]).map((row) => ({ ...row }));
    }
    if (sql.startsWith('UPDATE companies SET plan_code=?,plan_expires_at=?,premium_expires_at=? WHERE plan_group_id=? AND id<>?')) {
      const [code, expiresAt, premium, groupId, excludeId] = params;
      const targets = members(groupId).filter((row) => row.id !== excludeId);
      targets.forEach((row) => Object.assign(row, { plan_code: code, plan_expires_at: expiresAt, premium_expires_at: premium }));
      return { affectedRows: targets.length };
    }
    if (sql.startsWith('SELECT id,name,status,plan_group_id FROM companies WHERE id IN (?,?) FOR UPDATE')) {
      return params.map((id) => rows.get(id)).filter(Boolean).map((row) => ({ ...row }));
    }
    if (sql.startsWith('INSERT INTO company_plan_groups')) {
      const id = nextGroupId++;
      groups.set(id, { id, primary_company_id: params[0], created_by: params[1], created_at: '2026-12-01' });
      return { insertId: id };
    }
    if (sql.startsWith('UPDATE companies SET plan_group_id=? WHERE id=?')) {
      Object.assign(rows.get(params[1]), { plan_group_id: params[0] });
      return { affectedRows: 1 };
    }
    if (sql.startsWith('UPDATE companies SET plan_group_id=NULL WHERE id=?')) {
      Object.assign(rows.get(params[0]), { plan_group_id: null });
      return { affectedRows: 1 };
    }
    if (sql.startsWith('DELETE FROM company_plan_groups WHERE id=?')) {
      groups.delete(params[0]);
      return { affectedRows: 1 };
    }
    if (sql.startsWith('UPDATE company_plan_groups SET primary_company_id=? WHERE id=?')) {
      Object.assign(groups.get(params[1]), { primary_company_id: params[0] });
      return { affectedRows: 1 };
    }
    if (sql.startsWith('SELECT id FROM company_plan_groups WHERE id=? FOR UPDATE')) {
      return groups.has(params[0]) ? [{ id: params[0] }] : [];
    }
    if (sql.startsWith('SELECT id FROM companies WHERE id=? AND plan_group_id=?')) {
      const row = rows.get(params[0]);
      return row && row.plan_group_id === params[1] ? [{ id: row.id }] : [];
    }
    if (sql.startsWith('SELECT id,name,name_en,plan_code,plan_expires_at,premium_expires_at FROM companies')) {
      return [...rows.values()].filter((row) => row.id !== params[0] && row.status === 'active' && !row.plan_group_id && (row.name || '').includes(params[1].replaceAll('%', ''))).map((row) => ({ ...row }));
    }
    throw new Error(`未覆盖的 SQL：${sql}`);
  };
  return { executor, rows, groups };
}

test('共享套餐：加入组后立即同步主公司套餐，改任一成员套餐同步到全组，组内公司数不设上限', async () => {
  const { executor, rows } = fakeDb([
    { id: 1, name: '主公司', plan_code: 'yearly', plan_expires_at: '2027-12-01', premium_expires_at: '2028-01-01' },
    { id: 2, name: '公司乙' }, { id: 3, name: '公司丙' }, { id: 4, name: '公司丁' }, { id: 5, name: '公司戊' }, { id: 6, name: '公司己' },
  ]);
  assert.equal(await describePlanGroup(executor, 1), null);
  const joined = await sharePlanWith(executor, { companyId: 2, primaryCompanyId: 1, userId: 9 });
  assert.equal(joined.synced, 1);
  assert.deepEqual(
    { code: rows.get(2).plan_code, exp: rows.get(2).plan_expires_at, premium: rows.get(2).premium_expires_at },
    { code: 'yearly', exp: '2027-12-01', premium: '2028-01-01' });
  const group = await describePlanGroup(executor, 2);
  assert.equal(group.primaryCompanyId, 1);
  assert.deepEqual(group.members.map((item) => [item.id, item.isPrimary]), [[1, true], [2, false]]);
  assert.equal('maxMembers' in group, false, '不再返回人数上限');

  // 第三、四、五家依次加入，超过原来的 3 家也能继续加
  for (const id of [3, 4, 5]) await sharePlanWith(executor, { companyId: id, primaryCompanyId: 1, userId: 9 });
  assert.deepEqual((await describePlanGroup(executor, 1)).members.map((item) => item.id), [1, 2, 3, 4, 5]);
  for (const id of [2, 3, 4, 5]) assert.equal(rows.get(id).plan_code, 'yearly', `公司 ${id} 已同步主公司套餐`);
  // 已在组里的公司不能再加入别的组
  await assert.rejects(sharePlanWith(executor, { companyId: 3, primaryCompanyId: 6, userId: 9 }), /已在其它套餐共享组里/);
  await assert.rejects(sharePlanWith(executor, { companyId: 1, primaryCompanyId: 1, userId: 9 }), /不能与本公司共享/);

  // 组内任一成员改套餐（如付费凭证通过）同步到全组
  rows.get(3).plan_code = 'five_year';
  rows.get(3).plan_expires_at = '2031-12-01';
  assert.equal(await syncPlanToGroup(executor, 3), 4);
  assert.deepEqual([1, 2, 4, 5].map((id) => rows.get(id).plan_code), ['five_year', 'five_year', 'five_year', 'five_year']);
  assert.equal(rows.get(6).plan_code, 'trial');
  // 不在组里的公司：不同步
  assert.equal(await syncPlanToGroup(executor, 6), 0);
});

test('共享套餐：设主公司与退出共享组（主公司退出由最早加入者接任，组空则删除）', async () => {
  const { executor, rows, groups } = fakeDb([{ id: 1, name: '甲' }, { id: 2, name: '乙' }, { id: 3, name: '丙' }]);
  await sharePlanWith(executor, { companyId: 2, primaryCompanyId: 1, userId: 9 });
  await sharePlanWith(executor, { companyId: 3, primaryCompanyId: 1, userId: 9 });
  await setPlanGroupPrimary(executor, { groupId: 1, companyId: 3 });
  assert.equal((await describePlanGroup(executor, 1)).primaryCompanyId, 3);
  await assert.rejects(setPlanGroupPrimary(executor, { groupId: 1, companyId: 99 }), /不在该共享组里/);

  // 主公司 3 退出：最早加入的 1 接任
  const left = await leavePlanGroup(executor, 3);
  assert.equal(rows.get(3).plan_group_id, null);
  assert.equal(rows.get(3).plan_code, 'trial'); // 退出后保留当前套餐
  assert.equal((await describePlanGroup(executor, 1)).primaryCompanyId, 1);
  assert.equal(left.remaining.length, 2);

  await leavePlanGroup(executor, 1);
  await leavePlanGroup(executor, 2);
  assert.equal(groups.size, 0);
  assert.equal(await describePlanGroup(executor, 2), null);
  await assert.rejects(leavePlanGroup(executor, 2), /没有加入套餐共享组/);
});

test('共享套餐候选：排除自己、已封禁与已在组里的公司', async () => {
  const { executor } = fakeDb([
    { id: 1, name: '甲公司' }, { id: 2, name: '甲乙公司', plan_group_id: 5 }, { id: 3, name: '甲丙公司', status: 'banned' }, { id: 4, name: '甲丁公司' },
  ]);
  const items = await (await import('../src/services/planGroups.js')).listPlanGroupCandidates(executor, { companyId: 1, keyword: '甲' });
  assert.deepEqual(items.map((item) => item.id), [4]);
});
