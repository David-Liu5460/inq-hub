import assert from 'node:assert/strict';
import test from 'node:test';

import { createProduct, createWorkspace, issueTrace, setupApi } from './helpers/apiServer.js';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(96, 0x20)]);

const uploadLogo = (app, token, companyId, buffer = PNG, filename = 'logo.png') => {
  const body = new FormData();
  body.append('file', new Blob([buffer], { type: 'image/png' }), filename);
  return app.request('POST', '/api/uploads/company-logo', { token, companyId, body });
};

test('企业 Logo：上传、保存、公开页展示', async (t) => {
  const app = await setupApi(t);
  if (!app) return;
  const { companyId, owner, member } = await createWorkspace(app);

  // 没有企业资料权限的成员不能上传
  const denied = await uploadLogo(app, member.token, companyId);
  assert.equal(denied.status, 403, JSON.stringify(denied.body));

  // 内容不是图片的文件会被拒绝
  const bad = await uploadLogo(app, owner.token, companyId, Buffer.from('not a png'), 'logo.png');
  assert.equal(bad.status, 400, JSON.stringify(bad.body));

  const uploaded = await uploadLogo(app, owner.token, companyId);
  assert.equal(uploaded.status, 201, JSON.stringify(uploaded.body));
  const logoUrl = uploaded.body.url;
  assert.ok(logoUrl, '返回了可访问地址');

  // 保存企业资料带上 Logo
  const profile = await app.request('GET', '/api/companies', { token: owner.token });
  const detail = profile.body.find((item) => item.id === companyId);
  const saved = await app.request('PUT', `/api/companies/${companyId}`, {
    token: owner.token, companyId,
    body: { name: detail.name, logoUrl },
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));

  // 外部图片地址会被拒绝
  const external = await app.request('PUT', `/api/companies/${companyId}`, {
    token: owner.token, companyId,
    body: { name: detail.name, logoUrl: 'https://evil.example.com/logo.png' },
  });
  assert.equal(external.status, 400);

  // 公开追溯页数据里带 logoUrl
  const product = await createProduct(app, { token: owner.token, companyId, productName: '产品', model: `LOGO-${Date.now().toString(36)}` });
  const trace = await issueTrace(app, { token: owner.token, companyId, productId: product.id, type: 'batch', traceValue: 'B-LOGO-01' });
  assert.equal(trace.status, 201, JSON.stringify(trace.body));
  const pub = await app.request('GET', `/api/public/trace/${trace.body.token}`);
  assert.equal(pub.status, 200, JSON.stringify(pub.body));
  assert.equal(pub.body.company.logoUrl, logoUrl, '公开页数据带企业 Logo');

  // 移除 Logo 后公开页不再带
  await app.request('PUT', `/api/companies/${companyId}`, { token: owner.token, companyId, body: { name: detail.name, logoUrl: '' } });
  const pub2 = await app.request('GET', `/api/public/trace/${trace.body.token}`);
  assert.equal(pub2.body.company.logoUrl || null, null);
});
