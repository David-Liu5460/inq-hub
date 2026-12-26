import test from 'node:test';
import assert from 'node:assert/strict';
import { suggestChemistryMaterials } from '../../shared/chemistryMaterials.js';

const rawNames = (value) => suggestChemistryMaterials(value).rawMaterials.map((item) => item.name);
const hazardFormulas = (value) => suggestChemistryMaterials(value).hazardous.map((item) => item.formula);
const BASE = ['Cr⁶⁺'];

test('通用限用物质对所有体系都保留，其余条目随体系变化', () => {
  const ncm = suggestChemistryMaterials('NCM (811) LiNi₀.₈Mn₀.₁Co₀.₁O₂ / C');
  assert.deepEqual(rawNames('NCM (811) LiNi₀.₈Mn₀.₁Co₀.₁O₂ / C'), ['锂', '镍', '钴', '锰', '石墨', '铜', '铝']);
  assert.deepEqual(hazardFormulas('NCM (811) LiNi₀.₈Mn₀.₁Co₀.₁O₂ / C'), [...BASE, 'LiPF₆', 'EC/DMC/EMC', 'HF', 'Co', 'Ni', 'Mn']);
  assert.ok(ncm.hazardous.slice(0, BASE.length).every((item) => item.result === '在限值内'));
  // 磷酸铁锂不含镍钴
  const lfp = suggestChemistryMaterials('LFP LiFePO₄ / C');
  assert.deepEqual(lfp.rawMaterials.map((item) => item.name), ['锂', '铁', '磷', '石墨', '铜', '铝']);
  assert.ok(!lfp.hazardous.some((item) => ['Co', 'Ni', 'Mn'].includes(item.formula)));
});

test('掺混体系合并各体系的原材料，重复条目去重', () => {
  assert.deepEqual(rawNames('NCM + LMO Li(NiCoMn)O₂ + LiMn₂O₄ / C'), ['锂', '镍', '钴', '锰', '石墨', '铜', '铝']);
  assert.deepEqual(rawNames('LMFP + LMO LiMnₓFe₁₋ₓPO₄ + LiMn₂O₄ / C'), ['锂', '锰', '铁', '磷', '石墨', '铜', '铝']);
  assert.deepEqual(rawNames('Si-C LiNi₀.₈Mn₀.₁Co₀.₁O₂ / Si-C'), ['锂', '镍', '钴', '锰', '硅', '石墨', '铜', '铝']);
});

test('固态、锂金属体系不列液态电解液', () => {
  const solid = suggestChemistryMaterials('Li-solid Li₂S-P₂S₅ / Li');
  assert.ok(!solid.hazardous.some((item) => item.formula === 'LiPF₆'));
  assert.ok(solid.hazardous.some((item) => item.formula === 'H₂S'));
  const lto = suggestChemistryMaterials('LTO Li₄Ti₅O₁₂ / C');
  assert.deepEqual(lto.rawMaterials.map((item) => item.name), ['锂', '钛', '铝']);
});

test('铅酸、镍镉体系不再把主体材料加入有害物质建议', () => {
  const lead = suggestChemistryMaterials('Pb-acid PbO₂ / Pb');
  assert.ok(!lead.hazardous.some((item) => ['Pb', 'Cd', 'Hg'].includes(item.formula)));
  assert.ok(lead.hazardous.some((item) => item.formula === 'H₂SO₄'));
  const nicd = suggestChemistryMaterials('NiCd NiOOH / Cd');
  assert.ok(!nicd.hazardous.some((item) => ['Pb', 'Cd', 'Hg'].includes(item.formula)));
  assert.ok(nicd.hazardous.some((item) => item.formula === 'KOH'));
});

test('钠离子按正极类型补充钒、铁等元素', () => {
  assert.deepEqual(rawNames('Na-ion NaₓMO₂ / hard carbon'), ['钠', '硬碳', '铝']);
  assert.deepEqual(rawNames('Na-ion Na₃V₂(PO₄)₃ / hard carbon'), ['钠', '钒', '磷', '硬碳', '铝']);
});

test('空值不产生建议，未知体系只给通用限用清单', () => {
  assert.deepEqual(suggestChemistryMaterials(''), { hazardous: [], rawMaterials: [] });
  const unknown = suggestChemistryMaterials('未知体系');
  assert.deepEqual(unknown.hazardous.map((item) => item.formula), BASE);
  assert.deepEqual(unknown.rawMaterials, []);
});
