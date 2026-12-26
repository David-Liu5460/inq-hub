import test from 'node:test';
import assert from 'node:assert/strict';
import { canAutoPublishFirstVersion, publishProductWithQuery } from '../src/services/productPublisher.js';

test('新建主产品自动发布首版需具备发布权限且订阅有效', () => {
  assert.equal(canAutoPublishFirstVersion({ role: 'owner', permissions: [], subscriptionExpired: false }), true);
  assert.equal(canAutoPublishFirstVersion({ role: 'admin', permissions: [], subscriptionExpired: false }), true);
  assert.equal(canAutoPublishFirstVersion({ role: 'member', permissions: ['publish'], subscriptionExpired: false }), true);
  assert.equal(canAutoPublishFirstVersion({ role: 'member', permissions: ['edit'], subscriptionExpired: false }), false);
  assert.equal(canAutoPublishFirstVersion({ role: 'owner', permissions: [], subscriptionExpired: true }), false);
  assert.equal(canAutoPublishFirstVersion(null), false);
});

/** 模拟发布事务：记录每条 SQL，按前缀返回与真实查询同形的结果。 */
function publishMock({ traceTypes = [] } = {}) {
  const calls = [];
  const runQuery = async (sql, params) => {
    calls.push({ sql, params });
    if (sql.includes("SET status='published'")) return { affectedRows: 1 };
    if (sql.startsWith('SELECT * FROM products')) return [{ id: 9, company_id: 3, product_name: '电池', model: 'M-1', status: 'published' }];
    if (sql.startsWith('SELECT * FROM attachments')) return [];
    if (sql.includes('MAX(version_no)')) return [{ next_version: 2 }];
    if (sql.startsWith('SELECT id FROM product_versions')) return [{ id: 14 }, { id: 13 }, { id: 12 }, { id: 11 }];
    if (sql.startsWith('SELECT type FROM traces')) return traceTypes.map((type) => ({ type }));
    if (sql.startsWith('SELECT id,token FROM traces')) return [];
    if (sql.startsWith('INSERT INTO traces')) return { insertId: 77 };
    return { affectedRows: 1 };
  };
  const inserts = () => calls.filter(({ sql }) => sql.startsWith('INSERT INTO traces'));
  return { runQuery, calls, inserts };
}

test('直接发布生成公开快照与新版本，并只保留最近三个版本', async () => {
  const { runQuery, calls } = publishMock();
  const result = await publishProductWithQuery(runQuery, {
    companyId: 3, productId: 9, userId: 5, description: '直接发布',
  });
  assert.equal(result.versionNo, 2);
  assert.equal(JSON.parse(result.payload).product.companyId, 3);
  const insert = calls.find(({ sql }) => sql.startsWith('INSERT INTO product_versions'));
  assert.equal(insert.params[2], 2);
  assert.equal(insert.params[4], '直接发布');
  const cleanup = calls.find(({ sql }) => sql.startsWith('DELETE FROM product_versions'));
  assert.deepEqual(cleanup.params, [9, 11]);
});

test('首次发布在事务内自动按型号生成一张二维码', async () => {
  const { runQuery, inserts } = publishMock();
  const result = await publishProductWithQuery(runQuery, { companyId: 3, productId: 9, userId: 5 });
  assert.equal(result.traces.created.length, 1);
  assert.equal(inserts().length, 1);
  assert.equal(inserts()[0].params[2], 'model');
  assert.equal(inserts()[0].params[3], 'M-1');
});

test('关闭开关或已有二维码时，发布不再额外生成型号码', async () => {
  const disabled = publishMock();
  const off = await publishProductWithQuery(disabled.runQuery, { companyId: 3, productId: 9, userId: 5, createModelQrcode: false });
  assert.equal(off.traces.created.length, 0);
  assert.equal(disabled.inserts().length, 0);

  const existing = publishMock({ traceTypes: ['batch'] });
  const republish = await publishProductWithQuery(existing.runQuery, { companyId: 3, productId: 9, userId: 5 });
  assert.equal(republish.traces.created.length, 0);
  assert.equal(existing.inserts().length, 0);
});

test('产品不存在或状态不可发布时不生成版本', async () => {
  let count = 0;
  const result = await publishProductWithQuery(async () => { count += 1; return { affectedRows: 0 }; }, {
    companyId: 3, productId: 99, userId: 5,
  });
  assert.equal(result, null);
  assert.equal(count, 1);
});
