import test from 'node:test';
import assert from 'node:assert/strict';
import { buildChineseRepairPayload } from '../src/services/productRepair.js';

const product = {
  productName: '电池', model: 'M-1', chargeCurrent: '0.5C',
  hazardousSubstances: [
    { name: '物质 A', formula: 'A', result: '含有' },
    { name: '物质 B', formula: 'B', result: '未检出' },
  ],
  rawMaterials: [{ name: '锂', percentage: 3.2 }],
  translations: {
    en: { chargeCurrent: '0.2C', hazardousSubstances: [{ name: 'Old', formula: 'old' }] },
    de: { productName: 'Veraltet' },
  },
};

test('批量纠错以中文重建全部语言并清除旧共享值和缺失条目', async () => {
  let request = null;
  const { data, warnings } = await buildChineseRepairPayload(product, async (input) => {
    request = input;
    return {
      translations: {
        en: {
          productName: 'Battery',
          hazardousSubstances: input.fields.hazardousSubstances.map((item) => ({ ...item, name: `Translated ${item.name}` })),
          rawMaterials: [{ name: 'Lithium', percentage: 3.2 }],
        },
      },
      warnings: [],
    };
  });
  assert.equal(request.overwrite, true);
  assert.deepEqual(request.existing, {});
  assert.equal(request.targetLanguages.length, 25);
  assert.equal(request.fields.chargeCurrent, undefined);
  const translations = JSON.parse(data.translations);
  assert.deepEqual(Object.keys(translations), ['en']);
  assert.equal(translations.en.chargeCurrent, undefined);
  assert.equal(translations.en.hazardousSubstances.length, 2);
  assert.equal(translations.en.hazardousSubstances[0].formula, 'A');
  assert.equal(translations.de, undefined);
  assert.equal(data.product_name_en, 'Battery');
  assert.equal(data.charge_current, '0.5C');
  assert.deepEqual(warnings, []);
});

test('所有语言翻译失败时拒绝生成纠错负载，避免清空现有数据', async () => {
  await assert.rejects(
    () => buildChineseRepairPayload(product, async () => ({ translations: {}, warnings: ['服务不可用'] })),
    /本产品未修改/,
  );
});

test('中文没有可翻译内容时清空全部旧译文且不调用翻译服务', async () => {
  let called = false;
  const { data } = await buildChineseRepairPayload({
    productName: '', model: 'M-1', translations: product.translations,
  }, async () => { called = true; throw new Error('不应调用'); });
  assert.equal(called, false);
  assert.deepEqual(JSON.parse(data.translations), {});
  assert.equal(data.product_name_en, null);
});
