import assert from 'node:assert/strict';
import test from 'node:test';

import { addMember, createProduct, createWorkspace, insertUser, setupApi } from './helpers/apiServer.js';

/** 批量修改产品信息（仅超级管理员）：统一设置 / 清空字段，含子产品，多语言字段清旧译文。 */
test('批量修改产品信息：权限、覆盖范围、译文清理与版本快照', async (t) => {
  const app = await setupApi(t);
  if (!app) return;
  const { companyId, admin } = await createWorkspace(app);
  // 超级管理员：加入企业成为成员（真实用法是超级管理员免登企业账号，同样视为超级管理员）
  const superuser = await addMember(app, companyId, await insertUser(app, { email: `sv.${Math.random().toString(36).slice(2, 8)}@example.com`, superuser: true }), 'admin');

  const parent = await createProduct(app, {
    token: admin.token, companyId,
    productName: '圆柱锂离子电芯', model: 'INR18650-TEST', productType: '锂离子电芯',
    batchNo: 'B-2026-001', overview: { mode: 'html', html: '<p>错误的旧文案</p>' },
  });
  await app.sql("UPDATE products SET translations=? WHERE id=?",
    [JSON.stringify({ en: { productType: 'Old type', category: 'Portable battery' }, fr: { productType: 'Ancien' } }), parent.id]);
  const child = await app.request('POST', `/api/products/${parent.id}/children`, {
    token: admin.token, companyId, body: { internalName: '客户 A' },
  });
  assert.equal(child.status, 201, `新建子产品：${JSON.stringify(child.body)}`);
  const childId = child.body.id;

  // 普通管理员（非超级管理员）不能用
  const denied = await app.request('POST', '/api/products/batch-update', {
    token: admin.token, companyId,
    body: { productIds: [parent.id], operations: [{ field: 'batchNo', action: 'set', value: 'X' }] },
  });
  assert.equal(denied.status, 403, JSON.stringify(denied.body));

  // 超级管理员：统一设批次文案、清信息总览、统一设产品类型（多语言字段），包含子产品
  const genericBatch = 'Marked on the battery sleeve in YYYYMMDD format';
  const result = await app.request('POST', '/api/products/batch-update', {
    token: superuser.token, companyId,
    body: {
      productIds: [parent.id],
      includeChildren: true,
      operations: [
        { field: 'batchNo', action: 'set', value: genericBatch },
        { field: 'overview', action: 'clear' },
        { field: 'productType', action: 'set', value: '圆柱锂离子电芯' },
      ],
    },
  });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.deepEqual(result.body.failed, []);
  const updatedIds = result.body.updated.map((item) => Number(item.id)).sort((a, b) => a - b);
  assert.deepEqual(updatedIds, [parent.id, childId].sort((a, b) => a - b), '主产品和子产品都被修改');

  const [saved] = await app.sql('SELECT batch_no,product_type,overview,translations,review_status,status FROM products WHERE id=?', [parent.id]);
  assert.equal(saved.batch_no, genericBatch);
  assert.equal(saved.product_type, '圆柱锂离子电芯');
  assert.equal(saved.overview, null, '信息总览已清空');
  // mysql2 会把 JSON 列解析成对象
  const translations = typeof saved.translations === 'string' ? JSON.parse(saved.translations) : (saved.translations || {});
  assert.deepEqual(translations.en, { category: 'Portable battery' }, '英文里被统一修改的字段译文已移除');
  assert.deepEqual(translations.fr, {}, '法文里被统一修改的字段译文已移除');
  // 已发布产品被修改后重新进入未审核
  assert.equal(saved.status, 'published');
  assert.equal(saved.review_status, 'unreviewed');

  const [childSaved] = await app.sql('SELECT batch_no,overview FROM products WHERE id=?', [childId]);
  assert.equal(childSaved.batch_no, genericBatch);
  assert.equal(childSaved.overview, null);

  // 版本快照留下本次内容（含统一后的批次文案）
  const versions = await app.sql('SELECT payload,source,changed_fields FROM product_revisions WHERE product_id=? ORDER BY id DESC LIMIT 1', [parent.id]);
  assert.ok(versions.length, '修改后应有版本快照');
  assert.equal(versions[0].source, 'batch-edit');
  assert.ok(String(versions[0].changed_fields).includes('batchNo'));
  const snapshot = typeof versions[0].payload === 'string' ? JSON.parse(versions[0].payload) : versions[0].payload;
  assert.equal(snapshot.batchNo, genericBatch, `版本快照里有统一后的内容：${String(versions[0].payload).slice(0, 300)}`);

  // 未勾的子产品排除参数：只改主产品
  const onlyParent = await app.request('POST', '/api/products/batch-update', {
    token: superuser.token, companyId,
    body: { productIds: [parent.id], includeChildren: false, operations: [{ field: 'serialNo', action: 'set', value: 'SN-ONLY-PARENT' }] },
  });
  assert.equal(onlyParent.status, 200, JSON.stringify(onlyParent.body));
  assert.deepEqual(onlyParent.body.updated.map((item) => Number(item.id)), [parent.id]);

  // 已有二维码不受批量修改影响
  const [traceRow] = await app.sql('SELECT trace_value FROM traces WHERE product_id=? AND type=? LIMIT 1', [parent.id, 'model']);
  assert.equal(traceRow.trace_value, 'INR18650-TEST');

  // ---- 参数校验 ----
  const product = await createProduct(app, { token: admin.token, companyId, productName: '产品', model: 'INR18650-VAL' });
  const cases = [
    [{ productIds: [], operations: [{ field: 'batchNo', action: 'set', value: 'A' }] }, '请先勾选需要修改的产品'],
    [{ productIds: [product.id], operations: [] }, '请选择需要统一修改的字段'],
    [{ productIds: [product.id], operations: [{ field: 'model', action: 'set', value: 'X' }] }, '不支持统一修改的字段'],
    [{ productIds: [product.id], operations: [{ field: 'productName', action: 'clear' }] }, '不支持清空'],
    [{ productIds: [product.id], operations: [{ field: 'hazardousSubstances', action: 'set', value: [] }] }, '只能批量清空'],
    [{ productIds: [product.id], operations: [{ field: 'brandMode', action: 'set', value: 'custom' }] }, '需要同时统一设置自定义品牌名称'],
    [{ productIds: [product.id], operations: [{ field: 'docSignatureId', action: 'set', value: 999999 }] }, null],
  ];
  for (const [body, messagePart] of cases) {
    const response = await app.request('POST', '/api/products/batch-update', { token: superuser.token, companyId, body });
    assert.ok(response.status === 400 || response.status === 404, `${JSON.stringify(body)} → ${response.status}`);
    if (messagePart) assert.ok(String(response.body?.message || '').includes(messagePart), JSON.stringify(response.body));
  }

  // 统一设为同一内容时不会再重复改动
  const noop = await app.request('POST', '/api/products/batch-update', {
    token: superuser.token, companyId,
    body: { productIds: [product.id], operations: [{ field: "brandMode", action: "set", value: "company" }] },
  });
  assert.equal(noop.status, 200);
  assert.deepEqual(noop.body.updated, [], '内容与目标一致时不重复改动');
  assert.deepEqual(noop.body.unchanged, [product.id]);
});
