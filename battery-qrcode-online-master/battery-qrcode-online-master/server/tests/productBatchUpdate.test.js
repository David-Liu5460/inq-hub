import assert from 'node:assert/strict';
import test from 'node:test';

import { normalizeBatchOperations, stripTranslationsForFields, translatableKeysOf } from '../src/services/productBatchUpdate.js';

test('批量修改操作清洗：不设为 / 清空 / 统一设为，未提交的字段不会出现', () => {
  const ops = normalizeBatchOperations([
    { field: 'batchNo', action: 'set', value: 'Marked on the battery sleeve in YYYYMMDD format' },
    { field: 'overview', action: 'clear' },
    { field: 'docEnabled', action: 'set', value: true },
  ]);
  assert.equal(ops.length, 3);
  assert.equal(ops[0].cleaned, 'Marked on the battery sleeve in YYYYMMDD format');
  assert.deepEqual(ops[1], { key: 'overview', label: '信息总览', action: 'clear', column: 'overview', cleaned: null, translatable: false });
  assert.equal(ops[2].cleaned, 1);
  assert.deepEqual(translatableKeysOf(ops), []);
});

test('多语言字段被统一修改时出现在 translatableKeys', () => {
  const ops = normalizeBatchOperations([
    { field: 'productType', action: 'set', value: '锂离子电芯' },
    { field: 'manufacturePlace', action: 'clear' },
    { field: 'chemistry', action: 'set', value: 'LFP' },
  ]);
  assert.deepEqual(translatableKeysOf(ops).sort(), ['manufacturePlace', 'productType']);
});

test('不允许的操作会拦截', () => {
  assert.throws(() => normalizeBatchOperations([]), /请选择需要统一修改的字段/);
  assert.throws(() => normalizeBatchOperations([{ field: 'model', action: 'set', value: 'X' }]), /不支持统一修改的字段/);
  assert.throws(() => normalizeBatchOperations([{ field: 'productName', action: 'set', value: '' }]), /统一设为空是不允许的/);
  assert.throws(() => normalizeBatchOperations([{ field: 'productName', action: 'clear' }]), /不支持清空/);
  assert.throws(() => normalizeBatchOperations([{ field: 'hazardousSubstances', action: 'set', value: [] }]), /只能批量清空/);
  assert.throws(() => normalizeBatchOperations([{ field: 'brandMode', action: 'set', value: 'custom' }]), /需要同时统一设置自定义品牌名称/);
  assert.throws(() => normalizeBatchOperations([
    { field: 'batchNo', action: 'set', value: 'A' },
    { field: 'batchNo', action: 'clear' },
  ]), /重复/);
});

test('合规板块引用方式：company 为全部引用，custom 为本产品自定义', () => {
  const [company] = normalizeBatchOperations([{ field: 'inheritedFields', action: 'set', value: 'company' }]);
  assert.deepEqual(JSON.parse(company.cleaned), ['safetyWarnings', 'wasteManagement', 'environmentalImpact', 'carbonFootprintNote', 'complianceStatement']);
  const [custom] = normalizeBatchOperations([{ field: 'inheritedFields', action: 'set', value: 'custom' }]);
  assert.equal(custom.cleaned, '[]');
});

test('统一修改多语言字段后移除各语言里对应的旧译文，其他译文保留', () => {
  const translations = JSON.stringify({
    en: { productType: 'Old type', category: 'Portable battery', productName: 'Battery' },
    fr: { productType: 'Ancien', manufacturePlace: 'Jiangxi' },
    zh: { productType: '锂离子电芯' },
  });
  const result = JSON.parse(stripTranslationsForFields(translations, ['productType', 'manufacturePlace']));
  assert.deepEqual(result.en, { category: 'Portable battery', productName: 'Battery' });
  assert.deepEqual(result.fr, {});
  assert.deepEqual(result.zh, { productType: '锂离子电芯' });
  // 没有涉及多语言字段时不改
  assert.equal(stripTranslationsForFields(translations, []), null);
});
