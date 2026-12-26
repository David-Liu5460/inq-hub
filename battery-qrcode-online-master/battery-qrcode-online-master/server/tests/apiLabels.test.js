/**
 * 标签排版与产品模板两个模块的接口：增改查、回收站、产品在信息总览里选用标签版式。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createProduct, issueTrace, setupApi } from './helpers/apiServer.js';

test('标签排版与产品模板接口', async (t) => {
  const app = await setupApi(t);
  if (!app) return;
  const { companyId, owner, admin, member } = await app.createWorkspace();
  const ctx = { token: owner.token, companyId };
  const stamp = Date.now();
  const product = await createProduct(app, { ...ctx, productName: '标签测试电池', model: `LB-${stamp}`, batchNo: 'B-LB-01' });

  const elements = [
    { id: 'qr1', type: 'qrcode', x: 10, y: 10, width: 120, height: 120, qrMode: 'trace', traceType: 'model' },
    { id: 't1', type: 'text', x: 140, y: 20, width: 200, text: '{产品型号} / {批次号}', fontSize: 14 },
    { type: '不存在的类型' },
  ];

  let labelId;
  await t.test('标签排版：创建校验、详情、列表与下拉选项', async () => {
    const badSize = await app.request('POST', '/api/labels', { ...ctx, body: { name: '尺寸超限', widthMm: 5, heightMm: 30 } });
    assert.equal(badSize.status, 400);
    const noName = await app.request('POST', '/api/labels', { ...ctx, body: { name: '', widthMm: 50, heightMm: 30 } });
    assert.equal(noName.status, 400);
    assert.equal((await app.request('POST', '/api/labels', { token: member.token, companyId, body: { name: '无权限', widthMm: 50, heightMm: 30 } })).status, 403);

    const created = await app.request('POST', '/api/labels', { ...ctx, body: { name: `标签-${stamp}`, widthMm: 50.555, heightMm: 30, elements } });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    labelId = created.body.id;

    const detail = await app.request('GET', `/api/labels/${labelId}`, ctx);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.name, `标签-${stamp}`);
    assert.equal(detail.body.widthMm, 50.56, '尺寸保留两位小数');
    assert.equal(detail.body.elements.length, 2, '不认识的元素类型被过滤');
    // 是否展示在信息总览由产品决定，版式上不再有开关
    assert.equal('showInOverview' in detail.body, false);

    const list = await app.request('GET', '/api/labels', ctx);
    assert.equal(list.status, 200);
    assert.ok(list.body.items.length >= 1);
    assert.equal(list.body.total, list.body.items.length);
    const row = list.body.items.find((item) => Number(item.id) === Number(labelId));
    assert.equal(row.elementCount, 2);
    assert.equal(row.usedCount, 0, '还没有产品使用它');
    assert.deepEqual(row.usedBy, []);

    const options = await app.request('GET', '/api/labels/options', ctx);
    assert.ok(options.body.some((item) => Number(item.id) === Number(labelId)));

    const company = await app.request('GET', '/api/labels/company', ctx);
    assert.equal(company.status, 200, JSON.stringify(company.body));
    assert.equal(typeof company.body.name, 'string');
    assert.ok(company.body.name.length > 0, '企业信息类占位符取当前企业的公开资料');
  });

  const chooseLabel = (labelTemplateId) => app.request('PUT', `/api/products/${product.id}`, { ...ctx, body: { productName: '标签测试电池', model: `LB-${stamp}`, labelTemplateId } });
  await t.test('标签预览数据：按版式与产品返回元素、尺寸和追溯链接', async () => {
    assert.equal((await app.request('GET', '/api/products/preview/label', ctx)).status, 400, '缺少版式');
    assert.equal((await app.request('GET', '/api/products/preview/label?templateId=abc', ctx)).status, 400);
    assert.equal((await app.request('GET', '/api/products/preview/label?templateId=99999999', ctx)).status, 404);
    // 版式必须属于当前企业：其它企业的版式查不到
    const stranger = await app.createWorkspace();
    assert.equal((await app.request('GET', `/api/products/preview/label?templateId=${labelId}`, { token: stranger.owner.token, companyId: stranger.companyId })).status, 404);
    const preview = await app.request('GET', `/api/products/preview/label?templateId=${labelId}&productId=${product.id}`, ctx);
    assert.equal(preview.status, 200, JSON.stringify(preview.body));
    assert.equal(preview.body.widthMm, 50.56);
    assert.equal(preview.body.heightMm, 30);
    assert.equal(preview.body.elements.length, 2);
    // 产品自动发布时生成的型号码：预览用它拼出「产品追溯链接」
    const [trace] = await app.sql('SELECT token FROM traces WHERE product_id=? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1', [product.id]);
    assert.equal(preview.body.traceUrlById[1], `https://trace.example.test/trace/${trace.token}`);
    assert.equal(preview.body.traceIdByType.model, 1, '型号码在预览数据里的编号');
    // 不带产品：没有追溯链接，预览里不画追溯二维码
    const plain = await app.request('GET', `/api/products/preview/label?templateId=${labelId}`, ctx);
    assert.equal(plain.body.traceUrlById[1], '');
  });
  await t.test('产品在信息总览里选用版式后，标签列表能看到被哪些产品使用；别的企业的版式不生效', async () => {
    const picked = await chooseLabel(labelId);
    assert.equal(picked.status, 200, JSON.stringify(picked.body));
    const list = await app.request('GET', '/api/labels', ctx);
    const row = list.body.items.find((item) => Number(item.id) === Number(labelId));
    assert.equal(row.usedCount, 1);
    assert.equal(row.usedBy.length, 1);
    assert.equal(Number(row.usedBy[0].id), Number(product.id));
    assert.equal(row.usedBy[0].model, `LB-${stamp}`);
    assert.equal(row.usedBy[0].name, '标签测试电池');
    assert.equal(row.usedBy[0].isChild, false);

    // 不是本企业的版式编号：按不展示处理
    const foreignId = 987654321;
    assert.equal((await chooseLabel(foreignId)).status, 200);
    const stored = await app.sql('SELECT label_template_id FROM products WHERE id=?', [product.id]);
    assert.equal(Number(stored[0].label_template_id) || null, null);
    assert.equal((await app.request('GET', '/api/labels', ctx)).body.items.find((item) => Number(item.id) === Number(labelId)).usedCount, 0);
    assert.equal((await chooseLabel(labelId)).status, 200, '重新选上，供后续用例使用');
  });

  await t.test('排版页取数：预览产品、产品的二维码、锁定某张二维码', async () => {
    const products = await app.request('GET', '/api/labels/products', ctx);
    assert.equal(products.status, 200);
    assert.ok(products.body.some((item) => Number(item.id) === Number(product.id)));

    // 新建产品只自动签发型号码；再签发一张批次码，验证排版页能把同一个产品的多张二维码都列出来
    const batchTrace = await issueTrace(app, { ...ctx, productId: product.id, traceValue: 'B-LB-01' });
    assert.equal(batchTrace.status, 201, JSON.stringify(batchTrace.body));
    const traces = await app.request('GET', `/api/labels/products/${product.id}/traces`, ctx);
    assert.equal(traces.status, 200);
    assert.ok(traces.body.length >= 2, '型号码 + 批次码');
    assert.match(traces.body[0].url, /^https:\/\/trace\.example\.test\/trace\//);
    assert.equal((await app.request('GET', '/api/labels/products/abc/traces', ctx)).status, 400);
    assert.equal((await app.request('GET', '/api/labels/products/99999999/traces', ctx)).status, 404);

    assert.ok(traces.body.some((item) => item.type === 'batch'));
    const modelTrace = traces.body.find((item) => item.type === 'model');
    const locked = await app.request('GET', `/api/labels/traces/${modelTrace.id}`, ctx);
    assert.equal(locked.status, 200, JSON.stringify(locked.body));
    // 返回「产品 + 这张二维码」两部分，供排版页的占位符使用
    assert.equal(Number(locked.body.product.id), Number(product.id));
    assert.equal(locked.body.product.model, `LB-${stamp}`);
    assert.equal(locked.body.trace.type, 'model');
    assert.equal(locked.body.trace.traceValue, `LB-${stamp}`);
    assert.match(locked.body.trace.url, /\/trace\//);
    // 打印弹窗需要的数据：所属产品、企业资料，以及这个产品在信息总览里选定的版式（默认打印它）
    assert.equal(typeof locked.body.company.name, 'string');
    assert.equal(Number(locked.body.overviewTemplateId), Number(labelId));
    assert.equal((await app.request('GET', '/api/labels/traces/abc', ctx)).status, 400);
    assert.equal((await app.request('GET', '/api/labels/traces/99999999', ctx)).status, 404);
  });

  await t.test('标签排版：修改、回收站与恢复', async () => {
    // 只换了信息总览的版式不算产品内容改动：不会提示需要重新发布
    const relabel = await app.request('POST', '/api/labels', { ...ctx, body: { name: `标签-${stamp}-二`, widthMm: 60, heightMm: 40, elements } });
    const switched = await chooseLabel(relabel.body.id);
    assert.equal(switched.status, 200, JSON.stringify(switched.body));
    assert.equal((switched.body.changedFields || []).includes('labelTemplateId'), false);
    const renamed = await app.request('PUT', `/api/labels/${labelId}`, { ...ctx, body: { name: `标签-${stamp}-改` } });
    assert.equal(renamed.status, 200);
    assert.equal((await app.request('GET', `/api/labels/${labelId}`, ctx)).body.name, `标签-${stamp}-改`);
    assert.equal((await app.request('PUT', `/api/labels/${labelId}`, { ...ctx, body: {} })).status, 400, '没有可更新的字段');
    assert.equal((await app.request('PUT', `/api/labels/${labelId}`, { ...ctx, body: { widthMm: 9999 } })).status, 400);

    const removed = await app.request('DELETE', `/api/labels/${labelId}`, { ...ctx, body: {} });
    assert.equal(removed.status, 200);
    assert.equal((await app.request('GET', `/api/labels/${labelId}`, ctx)).status, 404, '回收站里的排版不能正常打开');
    assert.ok((await app.request('GET', '/api/labels?statuses=deleted', ctx)).body.items.some((item) => Number(item.id) === Number(labelId)));
    assert.equal((await app.request('DELETE', `/api/labels/${labelId}`, { token: member.token, companyId })).status, 403);

    const restored = await app.request('POST', `/api/labels/${labelId}/restore`, { token: admin.token, companyId, body: {} });
    assert.equal(restored.status, 200);
    assert.equal((await app.request('GET', `/api/labels/${labelId}`, ctx)).status, 200);
    assert.equal((await app.request('POST', '/api/labels/99999999/restore', { ...ctx, body: {} })).status, 404);
  });

  let templateId;
  const payload = { productName: '模板电池', model: `TP-${stamp}`, chemistry: '磷酸铁锂', category: '储能电池' };
  await t.test('产品模板：创建、列表、下拉、详情', async () => {
    const noName = await app.request('POST', '/api/templates', { ...ctx, body: { payload } });
    assert.equal(noName.status, 400);
    assert.equal((await app.request('POST', '/api/templates', { token: member.token, companyId, body: { name: '无权限', payload } })).status, 403);
    const created = await app.request('POST', '/api/templates', { ...ctx, body: { name: `模板-${stamp}`, description: '接口测试用', payload } });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    templateId = created.body.id;

    const detail = await app.request('GET', `/api/templates/${templateId}`, ctx);
    assert.equal(detail.body.name, `模板-${stamp}`);
    assert.equal(detail.body.description, '接口测试用');
    assert.equal(detail.body.payload.model, `TP-${stamp}`);
    assert.equal(detail.body.payload.chemistry, '磷酸铁锂');
    assert.equal((await app.request('GET', '/api/templates/99999999', ctx)).status, 404);

    const list = await app.request('GET', '/api/templates?page=1&pageSize=10', ctx);
    assert.equal(list.status, 200);
    assert.ok(list.body.items.some((item) => Number(item.id) === Number(templateId)));
    assert.ok(Array.isArray(list.body.items[0].payload) === false, '模板内容是对象');
    const options = await app.request('GET', '/api/templates/options', ctx);
    assert.ok(options.body.some((item) => Number(item.id) === Number(templateId)));
  });

  await t.test('产品模板：修改、回收站与恢复，带模板的产品能套用模板', async () => {
    const updated = await app.request('PUT', `/api/templates/${templateId}`, { ...ctx, body: { name: `模板-${stamp}-改`, payload: { ...payload, chemistry: '三元锂' } } });
    assert.equal(updated.status, 200);
    assert.equal((await app.request('GET', `/api/templates/${templateId}`, ctx)).body.payload.chemistry, '三元锂');
    assert.equal((await app.request('PUT', '/api/templates/99999999', { ...ctx, body: { name: 'x', payload } })).status, 404);

    const removed = await app.request('DELETE', `/api/templates/${templateId}`, { ...ctx, body: {} });
    assert.equal(removed.status, 200);
    assert.equal((await app.request('GET', `/api/templates/${templateId}`, ctx)).status, 404);
    assert.equal((await app.request('DELETE', `/api/templates/${templateId}`, { ...ctx, body: {} })).status, 404, '已删除的不能再删一次');
    const restored = await app.request('POST', `/api/templates/${templateId}/restore`, { ...ctx, body: {} });
    assert.equal(restored.status, 200);
    assert.equal((await app.request('POST', `/api/templates/${templateId}/restore`, { ...ctx, body: {} })).status, 404, '不在回收站时恢复失败');

    const product = await app.request('POST', '/api/products', { ...ctx, body: { templateId, productName: '套用模板的产品', model: `TP-USE-${stamp}` } });
    assert.equal(product.status, 201, JSON.stringify(product.body));
    const detail = await app.request('GET', `/api/products/${product.body.id}`, ctx);
    assert.equal(Number(detail.body.templateId), Number(templateId), '产品记住自己用的模板');
  });
});
