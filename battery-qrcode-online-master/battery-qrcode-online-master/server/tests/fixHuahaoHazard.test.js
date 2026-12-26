import assert from 'node:assert/strict';
import test from 'node:test';

import { mergeHazardousSubstances, patchTranslations, patchPayload } from '../database/fix-huahao-hazard.mjs';

test('补回镉铅汞：中文主数据三项齐全、检测结果「未检出」', () => {
  const { list, added } = mergeHazardousSubstances([{ name: '六氟磷酸锂', result: '含有', formula: 'LiPF₆' }], 'zh');
  assert.deepEqual(added, ['铅(Pb)', '镉(Cd)', '汞(Hg)']);
  assert.deepEqual(list, [
    { name: '六氟磷酸锂', result: '含有', formula: 'LiPF₆' },
    { name: '铅', result: '未检出', formula: 'Pb' },
    { name: '镉', result: '未检出', formula: 'Cd' },
    { name: '汞', result: '未检出', formula: 'Hg' },
  ]);
  // 幂等：再补一次不重复
  const again = mergeHazardousSubstances(list, 'zh');
  assert.deepEqual(again.added, []);
  assert.equal(again.list.length, 4);
});

test('已有部分金属时不覆盖原有检测结果，只补缺失项', () => {
  const { list, added } = mergeHazardousSubstances([{ name: '铅', result: '在限值内', formula: 'Pb' }], 'zh');
  assert.deepEqual(added, ['镉(Cd)', '汞(Hg)']);
  assert.equal(list[0].result, '在限值内');
  assert.equal(list.length, 3);
});

test('多语言译文按对应语言补名称与「未检出」', () => {
  const tr = { en: { hazardousSubstances: [{ name: 'Lithium hexafluorophosphate', result: 'Present', formula: 'LiPF₆' }] }, de: {} };
  const patched = patchTranslations(tr);
  assert.deepEqual(patched.value.en.hazardousSubstances.slice(1), [
    { name: 'Lead', result: 'Not detected', formula: 'Pb' },
    { name: 'Cadmium', result: 'Not detected', formula: 'Cd' },
    { name: 'Mercury', result: 'Not detected', formula: 'Hg' },
  ]);
  assert.deepEqual(patched.value.de.hazardousSubstances.map((item) => item.name), ['Blei', 'Cadmium', 'Quecksilber']);
  assert.equal(patched.value.de.hazardousSubstances[0].result, 'Nicht nachgewiesen');
  // 其它字段不动
  assert.deepEqual(patchTranslations(patchTranslations(tr).value).added, [], '译文幂等');
});

test('发布快照：中文主数据与各语言译文同步补，幂等', () => {
  const payload = JSON.stringify({
    product: { id: 1, hazardousSubstances: [{ name: '六氟磷酸锂', result: '含有', formula: 'LiPF₆' }], translations: { en: { hazardousSubstances: [] } } },
    attachments: [], publishedAt: '2026-01-01',
  });
  const first = patchPayload(payload);
  assert.ok(first.added.length >= 6);
  const parsed = JSON.parse(first.value);
  assert.equal(parsed.product.hazardousSubstances.length, 4);
  assert.equal(parsed.product.translations.en.hazardousSubstances.length, 3);
  assert.equal(parsed.publishedAt, '2026-01-01');
  assert.deepEqual(patchPayload(first.value).added, [], '快照幂等');
});
