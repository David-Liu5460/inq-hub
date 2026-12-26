import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeDynamicRecord, normalizeDynamicRecords, RECORD_STATUS, summarizeDynamicRecords } from '../../shared/dynamicRecords.js';

const base = { productId: 5, type: 'soh', serialNo: 'CELL-000017', occurredAt: '2026-11-01' };

test('动态记录：必须能定位到序列号或批次，数值类型必须填数值', () => {
  const ok = normalizeDynamicRecord({ ...base, value: '92.456', content: '例行检测' });
  assert.equal(ok.ok, true);
  assert.equal(ok.values.value, 92.46);
  assert.equal(ok.values.source, 'manual');

  assert.equal(normalizeDynamicRecord({ ...base, serialNo: '', batchNo: '' }).ok, false);
  assert.equal(normalizeDynamicRecord({ ...base, type: 'teleport' }).ok, false);
  assert.equal(normalizeDynamicRecord({ ...base, occurredAt: '2026-13-01' }).ok, false);
  assert.equal(normalizeDynamicRecord({ ...base, value: '' }).ok, false, 'SoH 不能没有数值');
  assert.equal(normalizeDynamicRecord({ ...base, value: '120' }).ok, false);
  assert.equal(normalizeDynamicRecord({ ...base, type: 'cycle_count', value: '3.5' }).ok, false);
  assert.equal(normalizeDynamicRecord({ ...base, type: 'cycle_count', value: '-1' }).ok, false);
  assert.equal(normalizeDynamicRecord({ productId: 5, type: 'recycling', batchNo: 'B2401', occurredAt: '2026-11-01 09:30', content: '进入回收网点' }).ok, true);
  assert.equal(normalizeDynamicRecord({ ...base, occurredAt: '2026-11-01 25:00' }).ok, false);
});

test('批量清洗：任一条失败整批失败并带序号；上限 500 条', () => {
  const ok = normalizeDynamicRecords([{ ...base, value: 90 }, { ...base, type: 'cycle_count', value: 120 }]);
  assert.equal(ok.ok, true);
  assert.equal(ok.values.length, 2);

  const bad = normalizeDynamicRecords([{ ...base, value: 90 }, { ...base, value: 120 }]);
  assert.equal(bad.ok, false);
  assert.match(bad.error, /第 2 条/);
  assert.equal(normalizeDynamicRecords([]).ok, false);
  assert.equal(normalizeDynamicRecords(new Array(501).fill({ ...base, value: 90 })).ok, false);
});

test('汇总：排除作废记录，SoH 取各序列号最新值平均，循环次数取最新值求和', () => {
  const records = [
    { type: 'soh', serial_no: 'A', value: 95, occurred_at: '2026-01-01' },
    { type: 'soh', serial_no: 'A', value: 90, occurred_at: '2026-06-01' },
    { type: 'soh', serial_no: 'B', value: 80, occurred_at: '2026-03-01' },
    { type: 'soh', serial_no: 'C', value: 10, occurred_at: '2026-07-01', status: RECORD_STATUS.VOID },
    { type: 'cycle_count', serial_no: 'A', value: 300, occurred_at: '2026-06-01' },
    { type: 'repair', serial_no: null, batch_no: 'B1', content: '更换外壳', occurred_at: '2026-02-01' },
  ];
  const summary = summarizeDynamicRecords(records);
  assert.equal(summary.total, 5);
  assert.equal(summary.serialCount, 2);
  assert.equal(summary.latestSohAverage, 85);
  assert.equal(summary.cycleCountSum, 300);
  // byType 统计的是记录条数（A 有两条 SoH 记录），不是序列号个数
  assert.deepEqual(summary.byType, { soh: 3, cycle_count: 1, repair: 1 });
  assert.deepEqual(summarizeDynamicRecords([]).byType, {});
});
