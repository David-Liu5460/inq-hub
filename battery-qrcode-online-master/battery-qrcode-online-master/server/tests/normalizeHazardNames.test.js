import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTemplate } from '../database/fill-hazard-from-reference.mjs';
import { normalizeList, normalizeTranslations, normalizePayload } from '../database/normalize-hazard-names.mjs';

const template = buildTemplate({
  hs: [
    { name: '铅', result: '未检出', formula: 'Lead(Pb)' },
    { name: '镉', result: '未检出', formula: 'Cadmium(Cd）' },
    { name: '汞', result: '未检出', formula: 'Mercury(Hg）' },
  ],
  tr: {
    en: { hazardousSubstances: [
      { name: 'Lead', result: 'Not detected', formula: 'Lead(Pb)' },
      { name: 'Cadmium', result: 'Not detected', formula: 'Cadmium(Cd）' },
      { name: 'Mercury', result: 'Not detected', formula: 'Mercury(Hg）' },
    ] },
  },
});

test('normalizeList 修正错误名称/结果/化学式，保留六价铬且幂等', () => {
  const dirty = [
    { name: '铝', result: 'N.D', formula: 'Pb' },
    { name: '锅', result: 'N.D', formula: 'cd' },
    { name: '汞', result: 'N.D', formula: 'Hg' },
    { name: '六价铬', result: 'N.D', formula: 'Cr⁶⁺' },
  ];
  const { list, changed } = normalizeList(dirty, template.zh);
  assert.equal(changed, true);
  assert.deepEqual(list[0], { name: '铅', result: '未检出', formula: 'Lead(Pb)' });
  assert.deepEqual(list[1], { name: '镉', result: '未检出', formula: 'Cadmium(Cd）' });
  assert.deepEqual(list[2], { name: '汞', result: '未检出', formula: 'Mercury(Hg）' });
  assert.deepEqual(list[3], { name: '六价铬', result: 'N.D', formula: 'Cr⁶⁺' });
  assert.equal(normalizeList(list, template.zh).changed, false);
});

test('normalizeTranslations 按语言修正译文并保持幂等', () => {
  const tr = { en: { hazardousSubstances: [
    { name: 'Aluminium', result: 'N.D', formula: 'Pb' },
    { name: 'Cadmium', result: 'N.D', formula: 'Cd' },
    { name: 'Mercury', result: 'N.D', formula: 'Hg' },
    { name: 'Hexavalent chromium', result: 'N.D', formula: 'Cr⁶⁺' },
  ] } };
  const { value, changed } = normalizeTranslations(tr, template);
  assert.equal(changed, true);
  assert.equal(value.en.hazardousSubstances[0].name, 'Lead');
  assert.equal(value.en.hazardousSubstances[0].result, 'Not detected');
  assert.equal(value.en.hazardousSubstances[3].name, 'Hexavalent chromium');
  assert.equal(normalizeTranslations(value, template).changed, false);
});

test('normalizePayload 修正主表+译文且保持其它字段', () => {
  const raw = JSON.stringify({ product: {
    model: 'X',
    hazardousSubstances: [{ name: '铝', result: 'N.D', formula: 'Pb' }],
    translations: { en: { hazardousSubstances: [{ name: 'Aluminium', result: 'N.D', formula: 'Pb' }] } },
  }, publishedAt: '2026-01-01' });
  const { value, changed } = normalizePayload(raw, template);
  assert.equal(changed, true);
  const obj = JSON.parse(value);
  assert.equal(obj.publishedAt, '2026-01-01');
  assert.equal(obj.product.hazardousSubstances[0].name, '铅');
  assert.equal(obj.product.translations.en.hazardousSubstances[0].name, 'Lead');
  assert.equal(normalizePayload(value, template).changed, false);
});
