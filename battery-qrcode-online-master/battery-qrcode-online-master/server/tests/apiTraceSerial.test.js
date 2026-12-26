import assert from 'node:assert/strict';
import test from 'node:test';

import { createProduct, createWorkspace, setupApi } from './helpers/apiServer.js';

/** 序列号维度二维码：一张码一个序列号，随码带批次号、生产日期，公开页展示这张码自己的值。 */
test('序列号二维码与随码字段', async (t) => {
  const app = await setupApi(t);
  if (!app) return;
  const { companyId, owner } = await createWorkspace(app);
  const ctx = { token: owner.token, companyId };
  const product = await createProduct(app, { ...ctx, productName: '产品', model: `SER-${Date.now().toString(36)}`, batchNo: 'B-DEFAULT', serialNo: 'SN-DEFAULT', manufacturingDate: '2026-01-01' });

  // 批量生成：每行一个序列号，可带自己的批次号、生产日期
  const created = await app.request('POST', '/api/traces/batch', {
    ...ctx,
    body: {
      entries: [{
        productId: product.id,
        type: 'serial',
        lines: [
          { serialNo: 'SN-001', batchNo: 'B-A', manufacturingDate: '2026-12-20' },
          { serialNo: 'SN-002' },
          { serialNo: 'SN-001', batchNo: 'B-DUP' },
        ],
      }],
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.created.length, 2, '同一提交里的重复序列号只生成一张码');
  assert.equal(created.body.skipped.length, 0);

  const [a, b] = created.body.created;
  // 公开页：序列号、批次号、生产日期都是这张码自己的值
  const pageA = await app.request('GET', `/api/public/trace/${a.token}`);
  assert.equal(pageA.status, 200, JSON.stringify(pageA.body));
  assert.equal(pageA.body.product.serialNo, 'SN-001');
  assert.equal(pageA.body.product.batchNo, 'B-A');
  assert.equal(pageA.body.product.manufacturingDate, '2026-12-20');
  // 没带随码字段的码：序列号覆盖，批次号、生产日期取产品档案默认值
  const pageB = await app.request('GET', `/api/public/trace/${b.token}`);
  assert.equal(pageB.body.product.serialNo, 'SN-002');
  assert.equal(pageB.body.product.batchNo, 'B-DEFAULT');
  assert.equal(pageB.body.product.manufacturingDate, '2026-01-01');

  // 型号 / 批次码不受影响
  const batchCode = await app.request('POST', '/api/traces', { ...ctx, body: { productId: product.id, type: 'batch', traceValue: 'B-X' } });
  assert.equal(batchCode.status, 201);
  const pageX = await app.request('GET', `/api/public/trace/${batchCode.body.token}`);
  assert.equal(pageX.body.product.batchNo, 'B-X');
  assert.equal(pageX.body.product.serialNo, 'SN-DEFAULT');

  // 列表带随码字段
  const list = await app.request('GET', '/api/traces', ctx);
  const serialRow = list.body.items.find((item) => item.type === 'serial' && item.traceValue === 'SN-001');
  assert.deepEqual(serialRow.meta, { batchNo: 'B-A', manufacturingDate: '2026-12-20' });

  // 修改随码字段：二维码链接不变，公开页立即更新
  const updated = await app.request('PUT', `/api/traces/${a.id}/value`, { ...ctx, body: { traceValue: 'SN-001', meta: { batchNo: 'B-A2', manufacturingDate: '2026-12-21' } } });
  assert.equal(updated.status, 200, JSON.stringify(updated.body));
  const pageA2 = await app.request('GET', `/api/public/trace/${a.token}`);
  assert.equal(pageA2.body.product.batchNo, 'B-A2');
  assert.equal(pageA2.body.product.manufacturingDate, '2026-12-21');

  // 序列号不能留空；同一产品同序列号不重复
  const empty = await app.request('POST', '/api/traces', { ...ctx, body: { productId: product.id, type: 'serial', traceValue: '' } });
  assert.equal(empty.status, 400);
  const dup = await app.request('POST', '/api/traces', { ...ctx, body: { productId: product.id, type: 'serial', traceValue: 'SN-001' } });
  assert.equal(dup.status, 409);
});
