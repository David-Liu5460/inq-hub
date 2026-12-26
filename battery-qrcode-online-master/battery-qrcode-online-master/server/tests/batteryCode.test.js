import test from 'node:test';
import assert from 'node:assert/strict';
import { formatBatteryCode, normalizeBatteryCode, parseBatteryCode, serialNoToNumber } from '../../shared/batteryCode.js';

test('明码按电池类型+企业号+批次号+流水号生成', () => {
  assert.equal(
    formatBatteryCode({ batteryType: 'li', enterpriseCode: 'national12345', batchNo: 'batch2401', serialNo: '000017' }),
    'LI-NATIONAL12345-BATCH2401-000017',
  );
});

test('明码拒绝未知类型码、缺段、超长与含分隔符的段', () => {
  assert.equal(formatBatteryCode({ batteryType: 'XX', enterpriseCode: 'E1', batchNo: 'B1', serialNo: '1' }), null);
  assert.equal(formatBatteryCode({ batteryType: 'LI', enterpriseCode: '', batchNo: 'B1', serialNo: '1' }), null);
  assert.equal(formatBatteryCode({ batteryType: 'LI', enterpriseCode: 'E-1', batchNo: 'B1', serialNo: '1' }), null);
  // 超长批次号必须拒绝（CODE_LIMITS.batchNo = 80）
  assert.equal(formatBatteryCode({ batteryType: 'LI', enterpriseCode: 'E1', batchNo: 'B'.repeat(81), serialNo: '1' }), null);
});

test('明码解析容错：大小写、连续短横线与首尾空白', () => {
  assert.deepEqual(parseBatteryCode('  li--national12345-batch2401-000017 '), {
    batteryType: 'LI', enterpriseCode: 'NATIONAL12345', batchNo: 'BATCH2401', serialNo: '000017',
  });
});

test('明码解析拒绝段数不符、空段与非法类型', () => {
  assert.equal(parseBatteryCode('LI-NATIONAL-BATCH'), null);
  assert.equal(parseBatteryCode('XX-NATIONAL-BATCH-1'), null);
  assert.equal(parseBatteryCode(''), null);
  assert.equal(parseBatteryCode(null), null);
});

test('normalizeBatteryCode 合并连续分隔符但保留段顺序', () => {
  assert.equal(normalizeBatteryCode('LI---E1--B1-2'), 'LI-E1-B1-2');
});

test('流水号数值化仅接受纯数字，前导零不影响数值', () => {
  assert.equal(serialNoToNumber('000017'), 17);
  assert.equal(serialNoToNumber('0'), 0);
  assert.equal(serialNoToNumber('A17'), null);
  assert.equal(serialNoToNumber(''), null);
});
