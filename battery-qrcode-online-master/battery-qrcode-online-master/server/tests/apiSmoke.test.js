/**
 * 接口冒烟：注册 → 登录 → 创建企业 → 新建产品 → 生成二维码 → 展开面板 → 导出。
 * 这条链路是后台最常用的操作，任何一环返回「服务器异常」都会在这里暴露。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { PASSWORD, createCompany, registerUser, setupApi, uniqueEmail } from './helpers/apiServer.js';

test('接口冒烟：从注册到导出的主链路', async (t) => {
  const app = await setupApi(t);
  if (!app) return;

  await t.test('健康检查与未知接口', async () => {
    const health = await app.request('GET', '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.body.service, 'battery-qrcode-online');
    const missing = await app.request('GET', '/api/not-exists');
    assert.equal(missing.status, 404);
  });

  let email = uniqueEmail('smoke');
  const password = PASSWORD;
  let token;
  let companyId;
  let productId;
  let childId;

  await t.test('未登录不能访问后台接口', async () => {
    const response = await app.request('GET', '/api/products');
    assert.equal(response.status, 401);
  });

  await t.test('注册：验证码错误被拒绝，正确后创建成功并自动登录', async () => {
    const wrongCode = await registerUser(app, { email, extra: { code: '000000' } });
    assert.equal(wrongCode.status, 400, '验证码错误不能注册');
    const registered = await registerUser(app, { email, name: '冒烟测试' });
    assert.equal(registered.status, 201, JSON.stringify(registered.body));
    assert.ok(registered.body.user.id > 0);
    assert.ok(registered.body.token);
    token = registered.body.token;
    const me = await app.request('GET', '/api/auth/me', { token });
    assert.equal(me.status, 200);
    assert.equal(me.body.user.email, email);
    assert.equal(me.body.companies.length, 0, '刚注册时还没有企业');
  });

  await t.test('登录：密码错误 401，正确后返回令牌', async () => {
    const bad = await app.request('POST', '/api/auth/login', { body: { email, password: 'wrong-pass-1' } });
    assert.equal(bad.status, 401);
    const ok = await app.request('POST', '/api/auth/login', { body: { email, password } });
    assert.equal(ok.status, 200);
    assert.ok(ok.body.token);
    assert.match(String(ok.headers.get('set-cookie')), /bp_token=/, '登录令牌通过 HttpOnly Cookie 下发');
  });

  await t.test('创建企业：创建人成为 owner，同名企业不能重复创建', async () => {
    const name = `冒烟企业 ${Date.now()}`;
    const taken = await createCompany(app, token, name);
    assert.equal(taken.status, 201, JSON.stringify(taken.body));
    companyId = taken.body.id;
    const duplicate = await createCompany(app, token, name);
    assert.equal(duplicate.status, 409, '同名企业不能重复创建');
    const check = await app.request('GET', `/api/companies/check-name?name=${encodeURIComponent(name)}`, { token });
    assert.equal(check.body.exists, true);
    const me = await app.request('GET', '/api/auth/me', { token });
    assert.equal(me.body.companies[0].role, 'owner');
    assert.equal(me.body.companies[0].id, companyId);
  });

  await t.test('新建主产品：自动发布首版并生成型号二维码', async () => {
    const response = await app.request('POST', '/api/products', {
      token, companyId, body: { productName: '冒烟电池', model: `SMOKE-${Date.now()}`, chemistry: '磷酸铁锂' },
    });
    assert.equal(response.status, 201, JSON.stringify(response.body));
    productId = response.body.id;
    assert.equal(response.body.autoPublished, true);
    const family = await app.request('GET', `/api/products/${productId}/family`, { token, companyId });
    assert.equal(family.status, 200, JSON.stringify(family.body));
    assert.equal(family.body.traces.length, 1);
    assert.equal(family.body.traces[0].type, 'model');
    assert.match(family.body.traces[0].url, /^https:\/\/trace\.example\.test\/trace\/[A-Za-z0-9_-]+$/, '二维码链接使用平台域名');
  });

  await t.test('添加子产品并生成批次二维码', async () => {
    const child = await app.request('POST', `/api/products/${productId}/children`, {
      token, companyId, body: { internalName: '客户 A · 欧盟版' },
    });
    assert.equal(child.status, 201, JSON.stringify(child.body));
    childId = child.body.id ?? child.body.child?.id ?? child.body.product?.id;
    assert.ok(childId, `应返回子产品编号：${JSON.stringify(child.body)}`);
    const issued = await app.request('POST', '/api/traces/batch', {
      token, companyId, body: { entries: [{ productId: childId, type: 'batch', traceValues: ['B20261210', 'B20261211'] }] },
    });
    assert.equal(issued.status, 201, JSON.stringify(issued.body));
    assert.equal(issued.body.created.length, 2);
  });

  await t.test('二维码列表与单张二维码图片', async () => {
    const list = await app.request('GET', '/api/traces?page=1&pageSize=20', { token, companyId });
    assert.equal(list.status, 200, JSON.stringify(list.body));
    assert.ok(list.body.items.length >= 3);
    const first = list.body.items[0];
    const qrcode = await app.request('GET', `/api/traces/${first.id}/qrcode`, { token, companyId });
    assert.equal(qrcode.status, 200);
    assert.match(qrcode.body.dataUrl, /^data:image\/png;base64,/);
    const svg = await app.request('GET', `/api/traces/${first.id}/qrcode/vector?format=svg`, { token, companyId });
    assert.equal(svg.status, 200);
    assert.match(svg.body.content, /<svg/);
  });

  await t.test('展开面板：父产品与子产品的二维码都在', async () => {
    const family = await app.request('GET', `/api/products/${productId}/family`, { token, companyId });
    assert.equal(family.status, 200, JSON.stringify(family.body));
    assert.equal(family.body.children.length, 1);
    assert.equal(family.body.traces.filter((item) => Number(item.productId) === Number(productId)).length, 1);
    assert.equal(family.body.traces.filter((item) => Number(item.productId) === Number(childId)).length, 2);
  });

  await t.test('批量导出：Excel 可解析，主产品与子产品各占一行，二维码明细齐全', async () => {
    const exported = await app.request('GET', `/api/products/export?ids=${productId}`, { token, companyId });
    assert.equal(exported.status, 200, JSON.stringify(exported.body));
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(exported.buffer);
    const summary = workbook.getWorksheet('产品清单');
    const detail = workbook.getWorksheet('二维码明细');
    // 按列号取值：row.values 是稀疏数组，中间有空单元格时下标会错位
    const cells = (row, columns) => columns.map((column) => row.getCell(column).value);
    const summaryRows = summary.getRows(2, summary.rowCount - 1).map((row) => cells(row, [10, 11, 12]));
    const detailRows = detail.getRows(2, detail.rowCount - 1).map((row) => cells(row, [1, 9]));
    assert.equal(summaryRows.length, 2, '主产品与子产品共两行');
    assert.equal(summaryRows[0][1], '主产品', '第一行是主产品');
    assert.equal(summaryRows[1][1], '子产品', '第二行是它的子产品');
    assert.match(String(summaryRows[1][2]), /^SMOKE-.+ · 冒烟电池$/, '子产品行标明所属主产品的型号与名称');
    assert.equal(summaryRows[1][0], '客户 A · 欧盟版', '子产品行带对内命名');
    assert.equal(detailRows.length, 3, '型号码 1 张 + 批次码 2 张');
    assert.equal(detailRows.filter((row) => row[1] === '子产品').length, 2, '子产品的两张批次码都在明细里');
    assert.ok(summary.getImages().length >= 1, '产品清单带二维码图片');
    assert.ok(detail.getImages().length >= 3, '二维码明细每行带图片');
  });

  await t.test('退出登录', async () => {
    const response = await app.request('POST', '/api/auth/logout', { token });
    assert.equal(response.status, 204);
  });
});
