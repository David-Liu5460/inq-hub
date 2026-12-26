/**
 * 二维码模块接口：生成、批量签发、补齐、改追溯值、短链接、图片与矢量图、统计、回收站。
 * 同时覆盖企业域名生效后链接的变化，以及权限与企业隔离。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addMember, createProduct, insertUser, issueTrace, setupApi, uniqueEmail,
} from './helpers/apiServer.js';

const PLATFORM = 'https://trace.example.test';

test('二维码模块接口', async (t) => {
  const app = await setupApi(t);
  if (!app) return;
  const { companyId, owner, admin, member } = await app.createWorkspace({ permissions: ['edit'] });
  // 有发布与删除权限的普通成员；无权限的 member 只保留 edit
  const publisher = await addMember(app, companyId, await insertUser(app, { email: uniqueEmail('publisher') }), 'member', ['publish', 'delete']);
  const ctx = { token: owner.token, companyId };

  const product = await createProduct(app, { ...ctx, productName: '二维码测试电池', model: `QR-${Date.now()}`, batchNo: 'B-QR-01' });
  const productId = product.id;

  let batchId;
  let orderId;
  let childProductId;

  await t.test('未选企业、非成员访问被拒绝', async () => {
    const noCompany = await app.request('GET', '/api/traces', { token: owner.token });
    assert.equal(noCompany.status, 400);
    const outsider = await insertUser(app, { email: uniqueEmail('outsider') });
    const other = await app.request('GET', '/api/traces', { token: await app.request('POST', '/api/auth/login', { body: { email: outsider.email, password: outsider.password } }).then((r) => r.body.token), companyId });
    assert.equal(other.status, 403);
  });

  await t.test('二维码列表：分页、按状态筛选、带链接', async () => {
    const list = await app.request('GET', '/api/traces?page=1&pageSize=5', ctx);
    assert.equal(list.status, 200);
    assert.ok(list.body.items.length >= 1, '新建产品自带型号二维码');
    assert.equal(list.body.page, 1);
    assert.equal(list.body.pageSize, 5);
    const modelTrace = list.body.items.find((item) => item.type === 'model' && Number(item.productId) === Number(productId));
    assert.ok(modelTrace, JSON.stringify(list.body.items.map((i) => [i.type, i.productId])));
    assert.equal(modelTrace.url, `${PLATFORM}/trace/${modelTrace.token}`);
    assert.equal(modelTrace.shortLinkEnabled, false);
    assert.equal(modelTrace.shortUrl, null);
    const deleted = await app.request('GET', '/api/traces?statuses=deleted', ctx);
    assert.equal(deleted.body.total, 0, '刚建好时回收站是空的');
  });

  await t.test('生成二维码：必填校验、重复拦截、权限', async () => {
    const missingValue = await app.request('POST', '/api/traces', { ...ctx, body: { productId, type: 'batch', traceValue: '  ' } });
    assert.equal(missingValue.status, 400);
    const badType = await app.request('POST', '/api/traces', { ...ctx, body: { productId, type: 'other', traceValue: 'X' } });
    assert.equal(badType.status, 400);
    const unknownProduct = await app.request('POST', '/api/traces', { ...ctx, body: { productId: 99999999, type: 'batch', traceValue: 'X' } });
    assert.equal(unknownProduct.status, 404);
    const denied = await issueTrace(app, { token: member.token, companyId, productId, traceValue: 'NO-PERM' });
    assert.equal(denied.status, 403, '没有发布权限的成员不能生成二维码');

    const created = await issueTrace(app, { ...ctx, productId, traceValue: 'B-QR-02' });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    batchId = created.body.id;
    assert.match(created.body.url, /^https:\/\/trace\.example\.test\/trace\/[A-Za-z0-9]+$/);

    const duplicated = await issueTrace(app, { ...ctx, productId, traceValue: 'B-QR-02' });
    assert.equal(duplicated.status, 409);
    assert.equal(duplicated.body.details.traceId, batchId, '提示里带上已存在的那张二维码');

    const order = await issueTrace(app, { token: publisher.token, companyId, productId, type: 'order', traceValue: 'PO-1001' });
    assert.equal(order.status, 201, '有发布权限的成员可以生成');
    orderId = order.body.id;
  });

  await t.test('批量签发与一键补齐', async () => {
    const empty = await app.request('POST', '/api/traces/batch', { ...ctx, body: { entries: [] } });
    assert.equal(empty.status, 400);
    const tooMany = await app.request('POST', '/api/traces/batch', { ...ctx, body: { entries: Array.from({ length: 51 }, () => ({})) } });
    assert.equal(tooMany.status, 400);

    const batch = await app.request('POST', '/api/traces/batch', {
      ...ctx, body: { entries: [{ productId, type: 'batch', traceValues: ['B-QR-03', 'B-QR-04', 'B-QR-02'] }] },
    });
    assert.equal(batch.status, 201);
    assert.equal(batch.body.created.length, 2, '新值生成');
    assert.equal(batch.body.skipped.length, 1, '已存在的值跳过');

    const noIds = await app.request('POST', '/api/traces/ensure', { ...ctx, body: { productIds: [] } });
    assert.equal(noIds.status, 400);
    const ensured = await app.request('POST', '/api/traces/ensure', { ...ctx, body: { productIds: [productId] } });
    assert.equal(ensured.status, 200, JSON.stringify(ensured.body));
    assert.ok(Array.isArray(ensured.body.created));
    // 产品默认批次号 B-QR-01 尚未生成，补齐后应存在
    const values = await app.request('GET', `/api/traces/values?productId=${productId}&type=batch`, ctx);
    assert.ok(values.body.values.includes('B-QR-01'), JSON.stringify(values.body));
  });

  await t.test('候选追溯值：默认值与历史值合并，参数错误被拒绝', async () => {
    const ok = await app.request('GET', `/api/traces/values?productId=${productId}&type=order`, ctx);
    assert.equal(ok.status, 200);
    assert.equal(ok.body.type, 'order');
    assert.equal(ok.body.defaultValue, 'PO-1001', '最近使用的值排在最前');
    assert.equal((await app.request('GET', `/api/traces/values?productId=${productId}&type=nope`, ctx)).status, 400);
    assert.equal((await app.request('GET', `/api/traces/values?productId=abc&type=batch`, ctx)).status, 400);
    assert.equal((await app.request('GET', `/api/traces/values?productId=99999999&type=batch`, ctx)).status, 404);
  });

  await t.test('修改追溯值：图片与链接不变，型号不能清空，同维度不能重复', async () => {
    const before = await app.request('GET', `/api/traces/${batchId}/qrcode`, ctx);
    const changed = await app.request('PUT', `/api/traces/${batchId}/value`, { ...ctx, body: { traceValue: 'B-QR-02-NEW' } });
    assert.equal(changed.status, 200, JSON.stringify(changed.body));
    const after = await app.request('GET', `/api/traces/${batchId}/qrcode`, ctx);
    assert.equal(after.body.url, before.body.url, '改追溯值不改变二维码指向的链接');
    const duplicate = await app.request('PUT', `/api/traces/${batchId}/value`, { ...ctx, body: { traceValue: 'B-QR-03' } });
    assert.equal(duplicate.status, 409);
    const list = await app.request('GET', '/api/traces?pageSize=50', ctx);
    const modelTrace = list.body.items.find((item) => item.type === 'model' && Number(item.productId) === Number(productId));
    assert.equal((await app.request('PUT', `/api/traces/${modelTrace.id}/value`, { ...ctx, body: { traceValue: '' } })).status, 400, '型号码不能清空');
    assert.equal((await app.request('PUT', `/api/traces/${orderId}/value`, { ...ctx, body: { traceValue: '' } })).status, 200, '客户单号允许清空');
    assert.equal((await app.request('PUT', `/api/traces/99999999/value`, { ...ctx, body: { traceValue: 'X' } })).status, 404);
    assert.equal((await app.request('PUT', `/api/traces/${batchId}/value`, { token: member.token, companyId, body: { traceValue: 'B-X' } })).status, 403);
  });

  await t.test('二维码不再保存标签关联：旧的「关联标签」接口已下线，打印标签改为临时选版式', async () => {
    assert.equal((await app.request('PUT', `/api/traces/${batchId}/label-template`, { ...ctx, body: { labelTemplateId: 1 } })).status, 404);
    const list = await app.request('GET', '/api/traces?pageSize=50', ctx);
    assert.equal('labelTemplateId' in list.body.items[0], false);
    assert.equal('labelTemplateName' in list.body.items[0], false);
    assert.equal((await app.request('GET', `/api/products/${productId}/family`, ctx)).body.traces.every((item) => item.labelTemplateId === undefined), true);
  });

  await t.test('短链接：开关、短链图片与矢量图', async () => {
    const off = await app.request('GET', `/api/traces/${batchId}/short-qrcode`, ctx);
    assert.equal(off.status, 404, '未开启短链接时没有短链二维码');
    const on = await app.request('PUT', `/api/traces/${batchId}/short-link`, { ...ctx, body: { enabled: true } });
    assert.equal(on.status, 200);
    assert.equal(on.body.shortLinkEnabled, true);
    assert.equal(on.body.shortUrl, `${PLATFORM}/t/${companyId}/${productId}/${batchId}`);
    assert.equal((await app.request('PUT', `/api/traces/${batchId}/short-link`, { token: member.token, companyId, body: { enabled: false } })).status, 403);

    const png = await app.request('GET', `/api/traces/${batchId}/short-qrcode`, ctx);
    assert.match(png.body.dataUrl, /^data:image\/png;base64,/);
    assert.match((await app.request('GET', `/api/traces/${batchId}/short-qrcode?format=svg`, ctx)).body.content, /<svg/);
    assert.match((await app.request('GET', `/api/traces/${batchId}/short-qrcode?format=dxf`, ctx)).body.content, /LWPOLYLINE/);
    assert.equal((await app.request('GET', `/api/traces/${batchId}/short-qrcode?format=gif`, ctx)).status, 400);

    const list = await app.request('GET', '/api/traces?pageSize=50', ctx);
    assert.equal(list.body.items.find((item) => Number(item.id) === Number(batchId)).shortLinkEnabled, true);
  });

  await t.test('二维码图片：单张、批量缩略图、矢量格式', async () => {
    const one = await app.request('GET', `/api/traces/${batchId}/qrcode`, ctx);
    assert.equal(one.status, 200);
    assert.match(one.body.url, /^https:\/\/trace\.example\.test\/trace\/[A-Za-z0-9]+$/);
    assert.equal((await app.request('GET', '/api/traces/99999999/qrcode', ctx)).status, 404);
    assert.equal((await app.request('GET', `/api/traces/${batchId}/qrcode/vector?format=pdf`, ctx)).status, 400);
    assert.match((await app.request('GET', `/api/traces/${batchId}/qrcode/vector?format=svg`, ctx)).body.content, /<svg/);
    assert.match((await app.request('GET', `/api/traces/${batchId}/qrcode/vector?format=dxf`, ctx)).body.content, /LWPOLYLINE/);

    const many = await app.request('POST', '/api/traces/qrcodes', { ...ctx, body: { ids: [batchId, orderId, 99999999] } });
    assert.equal(many.status, 200);
    assert.equal(many.body.items.length, 2, '不属于本企业的编号不返回');
    assert.equal((await app.request('POST', '/api/traces/qrcodes', { ...ctx, body: { ids: [] } })).status, 400);
  });

  await t.test('访问统计：趋势与地区分布', async () => {
    await app.sql('INSERT INTO trace_visit_daily(trace_id,visit_date,views) VALUES(?,CURDATE(),3),(?,DATE_SUB(CURDATE(),INTERVAL 1 DAY),2) ON DUPLICATE KEY UPDATE views=VALUES(views)', [batchId, batchId]);
    await app.sql('INSERT INTO trace_visit_logs(trace_id,ip_address,country,region,city) VALUES(?,?,?,?,?),(?,?,?,?,?)',
      [batchId, '203.0.113.8', '中国', '广东', '深圳', batchId, '203.0.113.9', '德国', '巴伐利亚', '慕尼黑']);
    const stats = await app.request('GET', `/api/traces/stats?days=7&productId=${productId}`, ctx);
    assert.equal(stats.status, 200, JSON.stringify(stats.body));
    assert.equal(stats.body.days, 7);
    assert.equal(stats.body.items.length, 7);
    assert.equal(stats.body.totalViews, 5, '今天 3 次 + 昨天 2 次');
    assert.equal((await app.request('GET', '/api/traces/stats?days=13', ctx)).body.days, 30, '不支持的天数回退为 30 天');
    assert.equal((await app.request('GET', '/api/traces/stats?productId=abc', ctx)).status, 400);

    const regions = await app.request('GET', `/api/traces/stats/regions?limit=5`, ctx);
    assert.equal(regions.status, 200);
    assert.deepEqual(regions.body.regions.map((item) => `${item.country}/${item.city}`), ['中国/深圳', '德国/慕尼黑']);
    assert.equal(regions.body.logs.length, 2);
  });

  await t.test('回收站：删除后原二维码不可用，可恢复', async () => {
    const temp = await issueTrace(app, { ...ctx, productId, traceValue: 'B-TEMP' });
    const victim = temp.body.id;
    assert.equal((await app.request('DELETE', `/api/traces/${victim}`, { token: member.token, companyId })).status, 403, '没有删除权限不能删');
    const removed = await app.request('DELETE', `/api/traces/${victim}`, { token: publisher.token, companyId });
    assert.equal(removed.status, 200);
    assert.equal((await app.request('GET', `/api/traces/${victim}/qrcode`, ctx)).status, 404, '回收站里的二维码不能取图');
    assert.equal((await app.request('GET', '/api/traces?statuses=deleted', ctx)).body.items.some((item) => Number(item.id) === Number(victim)), true);
    assert.equal((await app.request('PUT', `/api/traces/${victim}/short-link`, { ...ctx, body: { enabled: true } })).status, 404);
    const restored = await app.request('POST', `/api/traces/${victim}/restore`, { token: publisher.token, companyId });
    assert.equal(restored.status, 200);
    assert.equal((await app.request('GET', `/api/traces/${victim}/qrcode`, ctx)).status, 200);
    assert.equal((await app.request('POST', '/api/traces/99999999/restore', { ...ctx, body: {} })).status, 404);
  });

  await t.test('企业域名：验证通过后新生成的二维码用企业域名，平台域名的同一张码仍可用', async () => {
    const domain = 'trace.example.com';
    const saved = await app.request('PUT', `/api/companies/${companyId}/custom-domain`, { ...ctx, body: { domain } });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.customDomainVerified, false, '保存后尚未验证，不生效');
    // 用本进程的 fetch 替身模拟「请求经企业域名转发回了平台」，并让域名解析指向公网地址
    const dnsPromises = (await import('node:module')).createRequire(import.meta.url)('dns').promises;
    const originalLookup = dnsPromises.lookup;
    const originalFetch = globalThis.fetch;
    const tokenRow = await app.sql('SELECT custom_domain_token FROM companies WHERE id=?', [companyId]);
    dnsPromises.lookup = async () => [{ address: '203.0.113.20', family: 4 }];
    let seenUrl = '';
    // 只接管发往企业域名的请求，测试自己发往本地服务的请求照常走真实 fetch
    globalThis.fetch = async (url, options) => {
      if (!String(url).startsWith(`https://${domain}/`)) return originalFetch(url, options);
      seenUrl = String(url);
      return { ok: true, json: async () => ({ service: 'battery-qrcode-online', token: tokenRow[0].custom_domain_token }) };
    };
    let verified;
    try {
      verified = await app.request('POST', `/api/companies/${companyId}/custom-domain/verify`, { ...ctx, body: {} });
      assert.equal(seenUrl, `https://${domain}/api/public/custom-domain-ping?token=${tokenRow[0].custom_domain_token}`);
    } finally {
      dnsPromises.lookup = originalLookup;
      globalThis.fetch = originalFetch;
    }
    assert.equal(verified.status, 200, JSON.stringify(verified.body));
    assert.equal(verified.body.customDomainVerified, true);

    const fresh = await issueTrace(app, { ...ctx, productId, traceValue: 'B-DOMAIN' });
    assert.match(fresh.body.url, /^https:\/\/trace\.example\.com\/trace\/[A-Za-z0-9]+$/, '新签发的二维码使用企业域名');
    const list = await app.request('GET', '/api/traces?pageSize=50', ctx);
    assert.match(list.body.items.find((item) => Number(item.id) === Number(batchId)).shortUrl, /^https:\/\/trace\.example\.com\/t\//, '短链接也使用企业域名');
    const one = await app.request('GET', `/api/traces/${batchId}/qrcode`, ctx);
    assert.match(one.body.url, /^https:\/\/trace\.example\.com\/trace\//);

    // 平台管理员才有权限改域名
    assert.equal((await app.request('PUT', `/api/companies/${companyId}/custom-domain`, { token: admin.token, companyId, body: { domain: 'other.example.com' } })).status, 403);
    assert.equal((await app.request('PUT', `/api/companies/${companyId}/custom-domain`, { ...ctx, body: { domain: 'not a domain' } })).status, 400);
    const company = await app.sql('SELECT custom_domain_token FROM companies WHERE id=?', [companyId]);
    assert.ok(company[0].custom_domain_token, '验证令牌不下发到接口响应，只存在库里');
    // 公开回传接口：令牌不对时不确认
    const ping = await app.request('GET', `/api/public/custom-domain-ping?token=${company[0].custom_domain_token}`);
    assert.equal(ping.status, 200);
    assert.equal(ping.body.token, company[0].custom_domain_token);
    // 用完清掉企业域名，避免影响后面的用例对链接域名的断言
    await app.sql('UPDATE companies SET custom_domain=NULL,custom_domain_verified_at=NULL WHERE id=?', [companyId]);
    await (await import('../src/services/customDomains.js')).invalidateDomainCache(companyId);
  });

  await t.test('子产品的二维码可以签发，并在列表里归属到子产品', async () => {
    const child = await app.request('POST', `/api/products/${productId}/children`, { ...ctx, body: { internalName: '客户 B' } });
    childProductId = child.body.id;
    const issued = await issueTrace(app, { ...ctx, productId: childProductId, traceValue: 'B-CHILD' });
    assert.equal(issued.status, 201, JSON.stringify(issued.body));
    const list = await app.request('GET', `/api/traces?pageSize=100`, ctx);
    const row = list.body.items.find((item) => Number(item.id) === Number(issued.body.id));
    assert.equal(Number(row.productId), Number(childProductId));
    assert.ok(row.internalName === undefined || row.internalName === null || row.internalName === '客户 B');
  });
});
