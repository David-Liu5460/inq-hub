import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyTraceDimension, cleanTraceMeta, mergeTraceValues } from '../src/services/traceDimension.js';

test('批次二维码的公开档案展示该二维码批次号', () => {
  const product = { id: 1, model: 'M1', batchNo: 'B-001', customerOrderNo: 'PO-001' };
  const result = applyTraceDimension(product, 'batch', 'B-002');
  assert.equal(result.batchNo, 'B-002');
  assert.equal(result.model, 'M1');
  assert.equal(result.customerOrderNo, 'PO-001');
  // 不修改原对象
  assert.equal(product.batchNo, 'B-001');
});

test('订单二维码只覆盖订单号，批次号保持产品默认值', () => {
  const result = applyTraceDimension({ model: 'M1', batchNo: 'B-001', customerOrderNo: 'PO-001' }, 'order', 'PO-002');
  assert.equal(result.customerOrderNo, 'PO-002');
  assert.equal(result.batchNo, 'B-001');
});

test('覆盖维度值时清理同名字段翻译，避免公开页被旧翻译覆盖', () => {
  const product = {
    batchNo: 'B-001',
    translations: { en: { batchNo: 'B-001-EN', productName: 'Battery' }, de: { batchNo: 'B-001-DE' } },
  };
  const result = applyTraceDimension(product, 'batch', 'B-002');
  assert.equal(result.batchNo, 'B-002');
  assert.equal(result.translations.en.batchNo, undefined);
  assert.equal(result.translations.en.productName, 'Battery');
  assert.equal(result.translations.de.batchNo, undefined);
});

test('型号二维码不覆盖公开档案型号，改型号重新发布后展示新快照型号', () => {
  const snapshot = {
    id: 1, model: 'M-NEW', batchNo: 'B-001', customerOrderNo: 'PO-001',
    translations: { en: { model: 'M-NEW', productName: 'Battery' } },
  };
  const result = applyTraceDimension(snapshot, 'model', 'M-OLD');
  assert.equal(result.model, 'M-NEW');
  assert.equal(result.batchNo, 'B-001');
  assert.equal(result.translations.en.model, 'M-NEW');
  assert.equal(result, snapshot, '型号维度无需拷贝或改写公开档案');
});

test('无维度或空值时原样返回', () => {
  const product = { model: 'M1', batchNo: 'B-001' };
  assert.equal(applyTraceDimension(product, null, 'B-002'), product);
  assert.equal(applyTraceDimension(product, 'batch', ''), product);
  assert.equal(applyTraceDimension(product, 'unknown', 'B-002'), product);
});

test('序列号二维码：追溯值覆盖序列号，随码字段覆盖批次号、生产日期', () => {
  const product = { model: 'M1', batchNo: 'B-001', serialNo: 'SN-OLD', manufacturingDate: '2026-01-01', customerOrderNo: 'PO-001' };
  const meta = JSON.stringify({ batchNo: 'B-002', manufacturingDate: '2026-12-22' });
  const result = applyTraceDimension(product, 'serial', 'SN-001', meta);
  assert.equal(result.serialNo, 'SN-001');
  assert.equal(result.batchNo, 'B-002');
  assert.equal(result.manufacturingDate, '2026-12-22');
  assert.equal(result.customerOrderNo, 'PO-001');
  assert.equal(product.batchNo, 'B-001', '不修改原对象');
});

test('随码制造日期：这张码自带日期时显示该日期，不带时保留产品说明文字的译文', () => {
  const product = {
    model: 'M1', manufacturingDate: '详见实物',
    translations: { en: { manufacturingDate: 'See the actual product' }, de: { productName: 'Batterie' } },
  };
  // 这张码自带具体日期：覆盖产品默认值，并清掉说明文字的译文，各语言都显示这张码的日期
  const own = applyTraceDimension(product, 'model', 'M1', JSON.stringify({ manufacturingDate: '2026-12-22' }));
  assert.equal(own.manufacturingDate, '2026-12-22');
  assert.equal(own.translations.en.manufacturingDate, undefined);
  assert.equal(own.translations.de.productName, 'Batterie', '其它字段的译文不受影响');
  // 随码填的与产品默认值相同：不算覆盖，保留译文
  const same = applyTraceDimension(product, 'model', 'M1', JSON.stringify({ manufacturingDate: '详见实物' }));
  assert.equal(same.translations.en.manufacturingDate, 'See the actual product');
  // 不带随码字段：沿用产品默认值及其译文
  const untouched = applyTraceDimension(product, 'model', 'M1');
  assert.equal(untouched.translations.en.manufacturingDate, 'See the actual product');
});

test('随码字段清洗：维度自身的字段不重复存，空值与非法值丢弃', () => {
  // 序列号码的序列号由 trace_value 覆盖，meta 里的 serialNo 忽略
  assert.equal(cleanTraceMeta({ batchNo: 'B-1', manufacturingDate: '2026-12-22', serialNo: 'SN-X' }, 'serial'), JSON.stringify({ batchNo: 'B-1', manufacturingDate: '2026-12-22' }));
  assert.equal(cleanTraceMeta({ batchNo: 'B-1' }, 'batch'), null, '批次码的批次号由追溯值覆盖，meta 为空');
  assert.equal(cleanTraceMeta({ batchNo: 'B-1', manufacturingDate: '2026-12-22', serialNo: 'SN0001~SN0010' }, 'batch'),
    JSON.stringify({ manufacturingDate: '2026-12-22', serialNo: 'SN0001~SN0010' }), '批次码也可带自己的序列号范围和生产日期');
  const batchPage = applyTraceDimension({ batchNo: 'B-OLD', serialNo: 'SN-OLD', manufacturingDate: '2026-01-01' },
    'batch', 'B-1', JSON.stringify({ manufacturingDate: '2026-12-22', serialNo: 'SN0001~SN0010' }));
  assert.equal(batchPage.batchNo, 'B-1');
  assert.equal(batchPage.serialNo, 'SN0001~SN0010');
  assert.equal(batchPage.manufacturingDate, '2026-12-22');
  assert.equal(cleanTraceMeta({ batchNo: '  ' }, 'serial'), null);
  assert.equal(cleanTraceMeta('not json', 'serial'), null);
  assert.equal(cleanTraceMeta(null, 'serial'), null);
  // 没有 meta 时公开页不受影响
  const product = { serialNo: 'SN-OLD', manufacturingDate: '2026-01-01' };
  const result = applyTraceDimension(product, 'serial', 'SN-001');
  assert.equal(result.manufacturingDate, '2026-01-01');
});

test('候选追溯值：默认值在前，历史值去重且保持顺序', () => {
  const values = mergeTraceValues('B-001', [
    { trace_value: 'B-003' },
    { trace_value: 'B-001' },
    { trace_value: 'B-002' },
    { trace_value: ' ' },
  ]);
  assert.deepEqual(values, ['B-001', 'B-003', 'B-002']);
});

test('候选追溯值：默认值为空时只返回历史值，支持字符串行', () => {
  assert.deepEqual(mergeTraceValues('', ['PO-002', 'PO-001']), ['PO-002', 'PO-001']);
  assert.deepEqual(mergeTraceValues(null, []), []);
});
