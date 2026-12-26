import test from 'node:test';
import assert from 'node:assert/strict';
import { findOverlappingRange, findRangeForSerial, isRangeStatus, rangesOverlap, validateRangeBounds, RANGE_STATUS } from '../../shared/serialRange.js';

test('区间重叠公式：端点相等视为重叠，端点相邻不重叠', () => {
  assert.equal(rangesOverlap({ startNo: 1, endNo: 10 }, { startNo: 5, endNo: 15 }), true);
  assert.equal(rangesOverlap({ startNo: 5, endNo: 15 }, { startNo: 1, endNo: 10 }), true);
  // 端点相等 10：两个区间都包含流水号 10，必须判重叠
  assert.equal(rangesOverlap({ startNo: 1, endNo: 10 }, { startNo: 10, endNo: 20 }), true);
  // 相邻但不共端点：1-10 与 11-20 不重叠
  assert.equal(rangesOverlap({ startNo: 1, endNo: 10 }, { startNo: 11, endNo: 20 }), false);
  assert.equal(rangesOverlap({ startNo: 20, endNo: 30 }, { startNo: 1, endNo: 10 }), false);
});

test('区间重叠公式：非法数值不判重叠', () => {
  assert.equal(rangesOverlap({ startNo: 'x', endNo: 10 }, { startNo: 1, endNo: 5 }), false);
  assert.equal(rangesOverlap(null, { startNo: 1, endNo: 5 }), false);
});

test('新号段与同批次有效号段重叠时返回冲突项，作废号段不参与', () => {
  const existing = [
    { batchNo: 'B1', prefix: '', startNo: 1, endNo: 100, status: RANGE_STATUS.ACTIVE },
    { batchNo: 'B1', prefix: '', startNo: 200, endNo: 300, status: RANGE_STATUS.VOID },
  ];
  const conflict = findOverlappingRange({ batchNo: 'B1', prefix: '', startNo: 90, endNo: 120 }, existing);
  assert.equal(conflict.startNo, 1);
  // 命中的是作废段（200-300）不算冲突
  assert.equal(findOverlappingRange({ batchNo: 'B1', prefix: '', startNo: 250, endNo: 260 }, existing), null);
  // 不同批次不冲突
  assert.equal(findOverlappingRange({ batchNo: 'B2', prefix: '', startNo: 1, endNo: 50 }, existing), null);
});

test('号段边界校验：起止非负整数、start<=end、长度上限', () => {
  assert.deepEqual(validateRangeBounds('1', '10'), { ok: true, start: 1, end: 10 });
  assert.equal(validateRangeBounds('10', '1').ok, false);
  assert.equal(validateRangeBounds('-1', '10').ok, false);
  assert.equal(validateRangeBounds('1.5', '10').ok, false);
  assert.equal(validateRangeBounds('1', String(1000001)).ok, false);
  assert.equal(validateRangeBounds('1', String(1000000)).ok, true);
});

test('流水号归属：批次、前缀、状态与区间同时匹配才命中', () => {
  const ranges = [
    { batchNo: 'B1', prefix: 'LI', startNo: 1, endNo: 100, status: RANGE_STATUS.ACTIVE },
    { batchNo: 'B1', prefix: 'LI', startNo: 200, endNo: 300, status: RANGE_STATUS.VOID },
  ];
  assert.equal(findRangeForSerial({ batchNo: 'B1', prefix: 'li', serialNumber: 50 }, ranges).startNo, 1);
  assert.equal(findRangeForSerial({ batchNo: 'B1', prefix: 'LI', serialNumber: 100 }, ranges).startNo, 1);
  assert.equal(findRangeForSerial({ batchNo: 'B1', prefix: 'LI', serialNumber: 101 }, ranges), null);
  assert.equal(findRangeForSerial({ batchNo: 'B1', prefix: 'LI', serialNumber: 250 }, ranges), null);
  assert.equal(findRangeForSerial({ batchNo: 'B2', prefix: 'LI', serialNumber: 50 }, ranges), null);
  assert.equal(findRangeForSerial({ batchNo: 'B1', prefix: 'LFP', serialNumber: 50 }, ranges), null);
});

test('状态机拒绝非法状态值', () => {
  assert.equal(isRangeStatus(RANGE_STATUS.ACTIVE), true);
  assert.equal(isRangeStatus(RANGE_STATUS.VOID), true);
  assert.equal(isRangeStatus('active '), false);
  assert.equal(isRangeStatus(null), false);
});
