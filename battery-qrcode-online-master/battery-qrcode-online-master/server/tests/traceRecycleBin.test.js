import test from 'node:test';
import assert from 'node:assert/strict';
import { restoreTraceWithQuery, softDeleteTraceWithQuery, traceStatusCondition } from '../src/services/traceRecycleBin.js';
import { ensureTracesWithQuery, issueTracesWithQuery } from '../src/services/traceIssuer.js';

test('二维码状态筛选：默认排除回收站，deleted 只看回收站，两者都传看全部', () => {
  assert.equal(traceStatusCondition(), 't.deleted_at IS NULL');
  assert.equal(traceStatusCondition('deleted'), 't.deleted_at IS NOT NULL');
  assert.equal(traceStatusCondition('active,deleted'), '1=1');
  assert.equal(traceStatusCondition('unknown'), 't.deleted_at IS NULL');
  // 子产品 / 附件等查询使用自己的表别名
  assert.equal(traceStatusCondition('deleted', 'p'), 'p.deleted_at IS NOT NULL');
  assert.equal(traceStatusCondition('', 'a'), 'a.deleted_at IS NULL');
});

test('移入回收站只写删除标记，保留二维码与访问统计', async () => {
  const calls = [];
  await softDeleteTraceWithQuery(async (sql, params) => {
    calls.push({ sql, params });
    return { affectedRows: 1 };
  }, { companyId: 1, traceId: 2, userId: 3 });
  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /UPDATE traces SET deleted_at=NOW\(\),deleted_by=\?/);
  assert.match(calls[0].sql, /deleted_at IS NULL/);
  assert.deepEqual(calls[0].params, [3, 2, 1]);
});

test('重复移入回收站按成功处理，不存在的二维码报 404', async () => {
  let selectRows = [{ id: 2 }];
  const runQuery = async (sql) => (sql.startsWith('UPDATE') ? { affectedRows: 0 } : selectRows);
  await assert.doesNotReject(softDeleteTraceWithQuery(runQuery, { companyId: 1, traceId: 2, userId: 3 }));
  selectRows = [];
  await assert.rejects(
    softDeleteTraceWithQuery(runQuery, { companyId: 1, traceId: 2, userId: 3 }),
    (error) => error.status === 404,
  );
});

test('恢复二维码：从回收站取出并清空删除标记', async () => {
  const calls = [];
  const runQuery = async (sql, params) => {
    calls.push({ sql, params });
    if (sql.startsWith('SELECT') && sql.includes('deleted_at IS NOT NULL')) {
      return [{ id: 2, product_id: 9, type: 'batch', trace_value: 'B-001' }];
    }
    if (sql.startsWith('SELECT')) return [];
    return { affectedRows: 1 };
  };
  const restored = await restoreTraceWithQuery(runQuery, { companyId: 1, traceId: 2 });
  assert.equal(restored.trace_value, 'B-001');
  const update = calls.find((call) => call.sql.startsWith('UPDATE'));
  assert.match(update.sql, /SET deleted_at=NULL,deleted_by=NULL/);
  assert.match(update.sql, /deleted_at IS NOT NULL/);
});

test('恢复二维码时同维度已有正常码则拒绝，避免链接重复', async () => {
  const runQuery = async (sql) => {
    if (sql.startsWith('SELECT') && sql.includes('deleted_at IS NOT NULL')) {
      return [{ id: 2, product_id: 9, type: 'batch', trace_value: 'B-001' }];
    }
    if (sql.startsWith('SELECT')) return [{ id: 7 }];
    return { affectedRows: 1 };
  };
  await assert.rejects(
    restoreTraceWithQuery(runQuery, { companyId: 1, traceId: 2 }),
    (error) => error.status === 409 && /已存在相同/.test(error.message),
  );
});

test('批量签发与一键补齐都不把回收站里的二维码当作已存在', async () => {
  // 模拟库里只有回收站的同维度码：不带 deleted_at IS NULL 的查询都会命中，导致误判为「已存在」
  const runQuery = async (sql, params) => {
    if (sql.includes('FROM products')) return [{ id: 9, model: 'M-1', batch_no: 'B-001', customer_order_no: '' }];
    if (sql.includes('FROM traces')) {
      assert.match(sql, /deleted_at IS NULL/);
      return [];
    }
    if (sql.startsWith('INSERT INTO traces')) return { insertId: 42 };
    return [];
  };
  const input = { companyId: 1, userId: 3, entries: [{ productId: 9, type: 'batch', traceValues: ['B-001'] }] };
  const issued = await issueTracesWithQuery(runQuery, input);
  assert.equal(issued.created.length, 1);
  assert.equal(issued.skipped.length, 0);

  const ensured = await ensureTracesWithQuery(runQuery, { companyId: 1, userId: 3, productIds: [9] });
  assert.equal(ensured.created.length, 2, '型号与批次两个缺失维度都应补发');
});
