import test from 'node:test';
import assert from 'node:assert/strict';
import { elementOf, buildTemplate, mergeList, patchTranslations, patchPayload } from '../database/fill-hazard-from-reference.mjs';

const REFERENCE = {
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
    de: { hazardousSubstances: [
      { name: 'Blei', result: 'Nicht nachgewiesen', formula: 'Lead(Pb)' },
      { name: 'Cadmium', result: 'Nicht nachgewiesen', formula: 'Cadmium(Cd）' },
      { name: 'Quecksilber', result: 'Nicht nachgewiesen', formula: 'Mercury(Hg）' },
    ] },
  },
};

const template = buildTemplate(REFERENCE);

test('elementOf 兼容长/短化学式，六价铬不误判', () => {
  assert.equal(elementOf({ formula: 'Lead(Pb)' }), 'Pb');
  assert.equal(elementOf({ formula: 'Pb' }), 'Pb');
  assert.equal(elementOf({ formula: 'Cadmium(Cd）' }), 'Cd');
  assert.equal(elementOf({ formula: 'cd' }), 'Cd');
  assert.equal(elementOf({ formula: 'Mercury(Hg）' }), 'Hg');
  assert.equal(elementOf({ formula: 'Cr⁶⁺' }), null);
  assert.equal(elementOf({ formula: 'Cr(VI)' }), null);
});

test('buildTemplate 抽出三项中文与各语言模板', () => {
  assert.equal(template.zh.Pb.name, '铅');
  assert.equal(template.zh.Cd.formula, 'Cadmium(Cd）');
  assert.equal(template.byLang.en.Hg.name, 'Mercury');
  assert.equal(template.byLang.de.Pb.name, 'Blei');
});

test('空列表补齐三项，且二次执行幂等', () => {
  const first = mergeList([], template.zh);
  assert.equal(first.list.length, 3);
  assert.equal(first.added.length, 3);
  const second = mergeList(first.list, template.zh);
  assert.equal(second.added.length, 0);
});

test('已有六价铬保留，补上缺失的三项', () => {
  const cr = [{ name: '六价铬', result: '在限值内', formula: 'Cr⁶⁺' }];
  const merged = mergeList(cr, template.zh);
  assert.equal(merged.list.length, 4);
  assert.equal(merged.list[0].formula, 'Cr⁶⁺');
  assert.deepEqual(merged.added, ['铅(Lead(Pb))', '镉(Cadmium(Cd）)', '汞(Mercury(Hg）)']);
});

test('已有简写 Pb/Cd/Hg 的产品视为齐全，不重复补、不覆盖', () => {
  const existing = [
    { name: '铝', result: 'N.D', formula: 'Pb' },
    { name: '镉', result: 'N.D', formula: 'Cd' },
    { name: '汞', result: 'N.D', formula: 'Hg' },
    { name: '六价铬', result: 'N.D', formula: 'Cr⁶⁺' },
  ];
  const merged = mergeList(existing, template.zh);
  assert.equal(merged.added.length, 0);
  assert.deepEqual(merged.list, existing);
});

test('patchTranslations 按语言补对应译文并保留已有项', () => {
  const tr = {
    en: { hazardousSubstances: [{ name: 'Hexavalent chromium', result: 'Within limit', formula: 'Cr⁶⁺' }] },
    de: { hazardousSubstances: null },
  };
  const { value, added } = patchTranslations(tr, template);
  assert.equal(value.en.hazardousSubstances.length, 4);
  assert.equal(value.en.hazardousSubstances[1].name, 'Lead');
  assert.equal(value.de.hazardousSubstances.length, 3);
  assert.equal(value.de.hazardousSubstances[0].name, 'Blei');
  assert.equal(added.length, 6);
  // 幂等
  assert.equal(patchTranslations(value, template).added.length, 0);
});

test('patchPayload 补主表 + 译文，保持其它字段', () => {
  const raw = JSON.stringify({ product: { model: 'X', hazardousSubstances: [], translations: { en: { hazardousSubstances: [] } } }, publishedAt: '2026-01-01' });
  const { value, added } = patchPayload(raw, template);
  const obj = JSON.parse(value);
  assert.equal(obj.publishedAt, '2026-01-01');
  assert.equal(obj.product.model, 'X');
  assert.equal(obj.product.hazardousSubstances.length, 3);
  assert.equal(obj.product.translations.en.hazardousSubstances.length, 3);
  assert.equal(added.length, 6);
  assert.equal(patchPayload(value, template).added.length, 0);
});
