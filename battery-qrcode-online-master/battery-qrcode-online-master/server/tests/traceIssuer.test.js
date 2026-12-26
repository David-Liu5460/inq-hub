import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultTraceValues, issueTracesWithQuery, ensureTracesWithQuery } from '../src/services/traceIssuer.js';

const publishedRow = (overrides = {}) => ({
  id: 9, company_id: 3, product_name: '电池', model: 'M-1', batch_no: 'B-001',
  customer_order_no: 'PO-001', status: 'published', published_payload: null, ...overrides,
});

/** 按 SQL 前缀模拟事务查询，记录所有写库参数。 */
function mockQuery({ row = publishedRow(), existing = [], traceTypes = [] } = {}) {
  const calls = [];
  const runQuery = async (sql, params) => {
    calls.push({ sql, params });
    if (sql.startsWith('SELECT * FROM products')) return row ? [row] : [];
    if (sql.startsWith('SELECT type FROM traces')) return traceTypes.map((type) => ({ type }));
    if (sql.startsWith('SELECT id,token FROM traces')) {
      return existing.filter((item) => item.type === params[1] && item.trace_value === params[2])
        .map((item) => ({ id: item.id, token: item.token }));
    }
    if (sql.startsWith('INSERT INTO traces')) return { insertId: 100 + calls.length };
    return [];
  };
  const inserts = () => calls.filter(({ sql }) => sql.startsWith('INSERT INTO traces'));
  return { runQuery, calls, inserts };
}

test('默认追溯值优先取最近一次发布快照，产品内容更新后默认值随之变化', () => {
  assert.deepEqual(defaultTraceValues(publishedRow()), { model: 'M-1', batch: 'B-001', order: 'PO-001', serial: '' });
  const snapshot = JSON.stringify({ product: { model: 'M-2', batchNo: 'B-002', customerOrderNo: 'PO-002', serialNo: 'SN-002' } });
  assert.deepEqual(defaultTraceValues(publishedRow({ published_payload: snapshot })), { model: 'M-2', batch: 'B-002', order: 'PO-002', serial: 'SN-002' });
});

test('批量签发一次生成多个批次二维码，过滤空值、重复值与超长值', async () => {
  const { runQuery, inserts } = mockQuery();
  const result = await issueTracesWithQuery(runQuery, {
    companyId: 3, userId: 5,
    entries: [{ productId: 9, type: 'batch', traceValues: ['B-002', 'B-003', 'B-002', '  ', 'x'.repeat(191)] }],
  });
  assert.equal(result.created.length, 2);
  assert.deepEqual(inserts().map(({ params }) => params[3]), ['B-002', 'B-003']);
  assert.equal(result.skipped.length, 0);
  for (const { params } of inserts()) {
    assert.equal(params[4], null, '没有随码字段时 meta 为空');
    assert.match(params[5], /^[a-z0-9]{24}$/);
    assert.doesNotMatch(params[5], /[012ilo]/);
  }
});

test('已存在相同维度值时幂等跳过，不产生重复二维码', async () => {
  const { runQuery, inserts } = mockQuery({
    existing: [{ id: 41, token: 'old-token', type: 'batch', trace_value: 'B-002' }],
  });
  const result = await issueTracesWithQuery(runQuery, {
    companyId: 3, userId: 5,
    entries: [{ productId: 9, type: 'batch', traceValues: ['B-002', 'B-003'] }],
  });
  assert.equal(result.created.length, 1);
  assert.deepEqual(inserts().map(({ params }) => params[3]), ['B-003']);
  assert.equal(result.skipped[0].reason, '已存在');
  assert.match(result.skipped[0].url, /old-token/);
});

test('型号维度固定取产品型号，忽略传入的追溯值', async () => {
  const { runQuery, inserts } = mockQuery();
  await issueTracesWithQuery(runQuery, {
    companyId: 3, userId: 5,
    entries: [{ productId: 9, type: 'model', traceValues: ['手输错误型号'] }],
  });
  assert.equal(inserts()[0].params[2], 'model');
  assert.equal(inserts()[0].params[3], 'M-1');
});

test('一键补齐按快照补上缺失的型号 / 批次 / 订单三个维度', async () => {
  const { runQuery, inserts } = mockQuery();
  const result = await ensureTracesWithQuery(runQuery, { companyId: 3, userId: 5, productIds: [9, 9] });
  assert.equal(result.created.length, 3);
  assert.deepEqual(inserts().map(({ params }) => [params[2], params[3]]),
    [['model', 'M-1'], ['batch', 'B-001'], ['order', 'PO-001']]);
});

test('某维度已有任意二维码时不再塞回产品默认值', async () => {
  const { runQuery, inserts } = mockQuery({ traceTypes: ['batch'] });
  const result = await ensureTracesWithQuery(runQuery, { companyId: 3, userId: 5, productIds: [9] });
  assert.deepEqual(inserts().map(({ params }) => params[2]), ['model', 'order']);
});

test('首次发布场景：已有任意二维码的产品不再自动生成型号码', async () => {
  const { runQuery, inserts } = mockQuery({ traceTypes: ['order'] });
  const result = await ensureTracesWithQuery(runQuery, {
    companyId: 3, userId: 5, productIds: [9], types: ['model'], onlyEmptyProducts: true,
  });
  assert.equal(result.created.length, 0);
  assert.equal(inserts().length, 0);
  assert.equal(result.skipped[0].reason, '已有二维码');
});

test('产品不存在时不签发二维码', async () => {
  const { runQuery, inserts } = mockQuery({ row: null });
  const result = await issueTracesWithQuery(runQuery, {
    companyId: 3, userId: 5, entries: [{ productId: 9, type: 'model', traceValues: ['M-1'] }],
  });
  assert.equal(result.created.length, 0);
  assert.equal(result.skipped[0].reason, '产品不存在');
  assert.equal(inserts().length, 0);
});

test('草稿产品可以提前签发二维码，追溯值取当前内容', async () => {
  const { runQuery, inserts } = mockQuery({ row: publishedRow({ status: 'draft', published_payload: null }) });
  const result = await issueTracesWithQuery(runQuery, {
    companyId: 3, userId: 5, entries: [{ productId: 9, type: 'model', traceValues: [] }],
  });
  assert.equal(result.created.length, 1);
  assert.deepEqual(inserts().map(({ params }) => [params[2], params[3]]), [['model', 'M-1']]);
});

test('一键补齐同样覆盖草稿产品', async () => {
  const { runQuery, inserts } = mockQuery({ row: publishedRow({ status: 'draft', published_payload: null }) });
  const result = await ensureTracesWithQuery(runQuery, { companyId: 3, userId: 5, productIds: [9] });
  assert.equal(result.created.length, 3);
  assert.equal(inserts().length, 3);
});
