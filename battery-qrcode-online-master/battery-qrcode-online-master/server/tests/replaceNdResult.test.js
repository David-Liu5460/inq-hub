import test from 'node:test';
import assert from 'node:assert/strict';
import { replaceNDInHazardous, replaceNDInTranslations, replaceNDInPayload, TARGET } from '../database/replace-nd-result.mjs';

test('精确替换 N.D 与 N.D.，保留其它检测结果', () => {
  const input = [
    { name: '六价铬', formula: 'Cr(VI)', result: 'N.D' },
    { name: '六价铬', formula: 'Cr(VI)', result: 'N.D.' },
    { name: '铅', formula: 'Lead(Pb)', result: '未检出' },
    { name: '镉', formula: 'Cadmium(Cd）', result: 'Not detected' },
  ];
  const { list, count } = replaceNDInHazardous(input);
  assert.equal(count, 2);
  assert.equal(list[0].result, TARGET);
  assert.equal(list[1].result, TARGET);
  assert.equal(list[0].name, '六价铬');
  assert.equal(list[2].result, '未检出');
  // 幂等
  assert.equal(replaceNDInHazardous(list).count, 0);
});

test('translations 逐语言替换且不动其它字段', () => {
  const tr = {
    en: { hazardousSubstances: [{ result: 'N.D' }], safetyWarnings: 'N.D' },
    de: { hazardousSubstances: [{ result: 'N.D.' }] },
    zh: {},
  };
  const { translations, count } = replaceNDInTranslations(tr);
  assert.equal(count, 2);
  assert.equal(translations.en.hazardousSubstances[0].result, TARGET);
  assert.equal(translations.en.safetyWarnings, 'N.D');
  assert.equal(translations.de.hazardousSubstances[0].result, TARGET);
  assert.equal(replaceNDInTranslations(translations).count, 0);
});

test('published_payload 同步 product 与各语言译文', () => {
  const payload = { product: { hazardousSubstances: [{ result: 'N.D' }], translations: { en: { hazardousSubstances: [{ result: 'N.D' }] } } } };
  const r = replaceNDInPayload(payload);
  assert.equal(r.count, 2);
  assert.equal(r.payload.product.hazardousSubstances[0].result, TARGET);
  assert.equal(r.payload.product.translations.en.hazardousSubstances[0].result, TARGET);
  assert.equal(replaceNDInPayload(r.payload).count, 0);
});
