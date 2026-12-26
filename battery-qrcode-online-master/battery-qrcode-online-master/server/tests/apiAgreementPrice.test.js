import assert from 'node:assert/strict';
import test from 'node:test';

import { createWorkspace, insertUser, loginUser, setupApi } from './helpers/apiServer.js';

/** 管理员修改已签协议的套餐价格：客户填错价格时改正，正文里的费用同步更新。 */
test('修改协议套餐价格', async (t) => {
  const app = await setupApi(t);
  if (!app) return;
  const { companyId, owner } = await createWorkspace(app);
  const superuser = await insertUser(app, { email: `sv.${Math.random().toString(36).slice(2, 8)}@example.com`, superuser: true });
  const superToken = (await loginUser(app, superuser.email)).body.token;

  const insertAgreement = async (price, unit = '1 个月', status = 'pending') => {
    const result = await app.sql(
      `INSERT INTO company_agreements(company_id,plan_code,plan_name,plan_price,plan_unit,agreement_no,content,signer_name,signed_by,signed_at,review_status)
       VALUES(?,?,?,?,?,?,?,?,?,NOW(),?)`,
      [companyId, 'monthly', '包月会员', price, unit, `SA-TEST-${Math.random().toString(36).slice(2, 8)}`,
        `<h2>服务购买协议</h2><p>套餐费用为人民币 ${Number(price).toLocaleString('zh-CN')} 元（含税）。</p>`,
        '张三', owner.id, status]);
    return result.insertId;
  };

  // 非超级管理员不能用管理接口
  const denied = await app.request('PUT', `/api/admin/agreements/${await insertAgreement(400)}/price`, { token: owner.token, body: { price: 500 } });
  assert.equal(denied.status, 403);

  // 价格与正文里的费用同步更新
  const id = await insertAgreement(400);
  const updated = await app.request('PUT', `/api/admin/agreements/${id}/price`, { token: superToken, body: { price: 5000 } });
  assert.equal(updated.status, 200, JSON.stringify(updated.body));
  assert.equal(updated.body.planPrice, 5000);
  assert.equal(updated.body.previousPrice, 400);
  assert.equal(updated.body.contentUpdated, true);
  const [row] = await app.sql('SELECT plan_price,content FROM company_agreements WHERE id=?', [id]);
  assert.equal(Number(row.plan_price), 5000);
  assert.ok(row.content.includes('人民币 5,000 元（含税）'), row.content);
  assert.ok(!row.content.includes('人民币 400 元（含税）'));

  // 价格没变化、价格不合法、协议不存在
  const noChange = await app.request('PUT', `/api/admin/agreements/${id}/price`, { token: superToken, body: { price: 5000 } });
  assert.equal(noChange.status, 409);
  const badPrice = await app.request('PUT', `/api/admin/agreements/${id}/price`, { token: superToken, body: { price: -1 } });
  assert.equal(badPrice.status, 400);
  const missing = await app.request('PUT', '/api/admin/agreements/999999/price', { token: superToken, body: { price: 500 } });
  assert.equal(missing.status, 404);

  // 已通过审核的协议也可以改正（客户填错、管理员确认后修改）
  const approvedId = await insertAgreement(12000, '5 年', 'approved');
  const approved = await app.request('PUT', `/api/admin/agreements/${approvedId}/price`, { token: superToken, body: { price: 5000 } });
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  const [approvedRow] = await app.sql('SELECT plan_price,content FROM company_agreements WHERE id=?', [approvedId]);
  assert.equal(Number(approvedRow.plan_price), 5000);
  assert.ok(approvedRow.content.includes('人民币 5,000 元（含税）'));
});
