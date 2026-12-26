import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CARBON_METHODOLOGY_CODES, evaluateRecycledTargets, normalizeCarbonDeclaration, normalizeRecycledMetals, targetStageFor,
} from '../../shared/carbonFootprint.js';

test('碳足迹声明：方法学必须是配置项，版本与日期可空但格式受约束', () => {
  const ok = normalizeCarbonDeclaration({
    carbonFootprintMethodology: 'pefcr', carbonFootprintDeclarationVersion: ' v1.2 ', carbonFootprintDeclarationDate: '2026-11-01',
  });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.values, { carbonFootprintMethodology: 'pefcr', carbonFootprintDeclarationVersion: 'v1.2', carbonFootprintDeclarationDate: '2026-11-01' });

  assert.equal(normalizeCarbonDeclaration({ carbonFootprintMethodology: 'unknown' }).ok, false);
  assert.equal(normalizeCarbonDeclaration({ carbonFootprintDeclarationDate: '2026-13-01' }).ok, false);
  const empty = normalizeCarbonDeclaration({});
  assert.deepEqual(empty.values, { carbonFootprintMethodology: null, carbonFootprintDeclarationVersion: null, carbonFootprintDeclarationDate: null });
  assert.ok(CARBON_METHODOLOGY_CODES.includes('iso14067'));
});

test('再生料比例：只保留四种金属，范围 0-100，两位小数，全空返回 null', () => {
  const ok = normalizeRecycledMetals({ cobalt: '16.5', lithium: 6, nickel: 0, lead: 85, copper: 30 });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.value, { cobalt: 16.5, lithium: 6, nickel: 0, lead: 85 });

  assert.equal(normalizeRecycledMetals({ cobalt: 101 }).ok, false);
  assert.equal(normalizeRecycledMetals({ lithium: -1 }).ok, false);
  assert.equal(normalizeRecycledMetals({ nickel: 6.123 }).ok, false);
  assert.equal(normalizeRecycledMetals('{"lead": 85}').ok, true);
  assert.equal(normalizeRecycledMetals('not json').ok, false);
  assert.equal(normalizeRecycledMetals({}).value, null);
  assert.equal(normalizeRecycledMetals(null).value, null);
});

test('目标阶段：按日期取最近一个已生效阶段，早于首个阶段为 null', () => {
  assert.equal(targetStageFor('2031-08-18'), '2031-08-18');
  assert.equal(targetStageFor('2035-01-01'), '2031-08-18');
  assert.equal(targetStageFor('2036-08-18'), '2036-08-18');
  assert.equal(targetStageFor('2030-12-31'), null);
  assert.equal(targetStageFor('bad'), null);
});

test('阈值比对：未申报不算达标；达标判断按 >= 阈值', () => {
  // 2031 阶段阈值：钴 16 / 铅 85 / 锂 6 / 镍 6
  const result = evaluateRecycledTargets({ cobalt: 16, lead: 90, lithium: 5, nickel: 6 }, '2032-01-01');
  assert.equal(result.stage, '2031-08-18');
  assert.equal(result.applicable, true);
  assert.equal(result.met, false);
  assert.deepEqual(result.items.map((item) => item.met), [true, false, true, true]);

  const missing = evaluateRecycledTargets({ cobalt: 16 }, '2032-01-01');
  assert.equal(missing.allDeclared, false);
  assert.equal(missing.met, true, '已申报项全部达标时 met 为 true，allDeclared 单独标出未申报');

  const early = evaluateRecycledTargets({ cobalt: 16 }, '2026-01-01');
  assert.equal(early.applicable, false);
  assert.equal(early.met, false);
  assert.equal(early.items[0].target, null);
});

test('阈值可被调用方覆盖，便于法规口径调整', () => {
  const custom = { '2027-01-01': { cobalt: 10, lead: 50, lithium: 3, nickel: 3 } };
  const result = evaluateRecycledTargets({ cobalt: 12, lead: 50, lithium: 3, nickel: 3 }, '2027-06-01', custom);
  assert.equal(result.stage, '2027-01-01');
  assert.equal(result.met, true);
});
