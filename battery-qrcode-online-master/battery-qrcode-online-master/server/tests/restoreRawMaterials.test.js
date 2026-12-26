import assert from 'node:assert/strict';
import test from 'node:test';

import { applyRawMaterialsToPayload, applyRawMaterialsToTranslations } from '../database/restore-raw-materials.mjs';

test('发布快照：只补回 rawMaterials，保留镉铅汞与其它字段', () => {
  const live = JSON.stringify({
    product: {
      id: 1, hazardousSubstances: [{ name: '铅', result: '未检出', formula: 'Pb' }],
      rawMaterials: [],
      translations: { en: { hazardousSubstances: [{ name: 'Lead', result: 'Not detected', formula: 'Pb' }], rawMaterials: [] } },
    },
    attachments: [], publishedAt: '2026-12-22',
  });
  const backup = {
    rawMaterials: [{ name: '钴酸锂', percentage: 32 }],
    translations: { en: [{ name: 'Lithium cobalt oxide', percentage: 32 }] },
  };
  const out = applyRawMaterialsToPayload(live, backup);
  assert.equal(out.changed, true);
  const p = JSON.parse(out.value);
  assert.deepEqual(p.product.rawMaterials, backup.rawMaterials);
  assert.deepEqual(p.product.translations.en.rawMaterials, backup.translations.en);
  assert.equal(p.product.hazardousSubstances[0].formula, 'Pb', '镉铅汞补回不受影响');
  assert.equal(p.product.translations.en.hazardousSubstances[0].name, 'Lead');
  assert.equal(p.publishedAt, '2026-12-22');
  // 幂等
  assert.equal(applyRawMaterialsToPayload(out.value, backup).changed, false);
});

test('译文字典：只补缺失语言的 rawMaterials', () => {
  const live = JSON.stringify({ en: { productName: 'Battery', rawMaterials: [] }, de: {} });
  const out = applyRawMaterialsToTranslations(live, { en: [{ name: 'LCO' }], de: [{ name: 'LCO-de' }] });
  assert.equal(out.changed, true);
  const obj = JSON.parse(out.value);
  assert.equal(obj.en.productName, 'Battery');
  assert.deepEqual(obj.en.rawMaterials, [{ name: 'LCO' }]);
  assert.deepEqual(obj.de.rawMaterials, [{ name: 'LCO-de' }]);
});

test('线上已有原材料时不覆盖', () => {
  const live = JSON.stringify({ product: { id: 1, rawMaterials: [{ name: '石墨' }] } });
  assert.equal(applyRawMaterialsToPayload(live, { rawMaterials: [{ name: '钴酸锂' }], translations: {} }).changed, false);
});
