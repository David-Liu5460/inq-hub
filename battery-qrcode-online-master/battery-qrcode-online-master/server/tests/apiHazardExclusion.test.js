import assert from 'node:assert/strict';
import test from 'node:test';

import { createProduct, createWorkspace, issueTrace, setupApi } from './helpers/apiServer.js';

test('企业资料：有害物质标题括号说明开关，保存后公开页下发', async (t) => {
  const app = await setupApi(t);
  if (!app) return;
  const { companyId, owner, member } = await createWorkspace(app);

  const profile = await app.request('GET', '/api/companies', { token: owner.token });
  const detail = profile.body.find((item) => item.id === companyId);
  assert.equal(detail.hazard_exclusion_note, 1, '默认显示（除镉铅汞外）');

  const product = await createProduct(app, { token: owner.token, companyId, productName: '产品', model: `HZ-${Date.now().toString(36)}` });
  const trace = await issueTrace(app, { token: owner.token, companyId, productId: product.id, type: 'batch', traceValue: 'B-HZ-01' });
  assert.equal(trace.status, 201, JSON.stringify(trace.body));

  const pub = await app.request('GET', `/api/public/trace/${trace.body.token}`);
  assert.equal(pub.body.company.hazardExclusionNote, true, '公开页默认带开关且为开启');

  // 无企业资料权限的成员不能修改
  const denied = await app.request('PUT', `/api/companies/${companyId}`, {
    token: member.token, companyId, body: { name: detail.name, hazardExclusionNote: false },
  });
  assert.equal(denied.status, 403);

  // 关闭后公开页开关变为 false（标题去括号由前端处理）
  const closed = await app.request('PUT', `/api/companies/${companyId}`, {
    token: owner.token, companyId, body: { name: detail.name, hazardExclusionNote: false },
  });
  assert.equal(closed.status, 200, JSON.stringify(closed.body));
  const pub2 = await app.request('GET', `/api/public/trace/${trace.body.token}`);
  assert.equal(pub2.body.company.hazardExclusionNote, false);

  // 不传该字段的资料保存不应覆盖开关
  const other = await app.request('PUT', `/api/companies/${companyId}`, {
    token: owner.token, companyId, body: { name: detail.name, brand: 'TEST-BRAND' },
  });
  assert.equal(other.status, 200);
  const pub3 = await app.request('GET', `/api/public/trace/${trace.body.token}`);
  assert.equal(pub3.body.company.hazardExclusionNote, false, '未提交开关时保持原值');

  // 重新打开
  await app.request('PUT', `/api/companies/${companyId}`, {
    token: owner.token, companyId, body: { name: detail.name, hazardExclusionNote: true },
  });
  const pub4 = await app.request('GET', `/api/public/trace/${trace.body.token}`);
  assert.equal(pub4.body.company.hazardExclusionNote, true);

  // /auth/me 下发开关，编辑产品页据此显示对应标题
  await app.request('PUT', `/api/companies/${companyId}`, {
    token: owner.token, companyId, body: { name: detail.name, hazardExclusionNote: false },
  });
  const me = await app.request('GET', '/api/auth/me', { token: owner.token });
  assert.equal(me.status, 200, JSON.stringify(me.body));
  const meCompany = me.body.companies.find((item) => item.id === companyId);
  assert.equal(meCompany.hazardExclusionNote, false);
});
