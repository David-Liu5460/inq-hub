import test from 'node:test';
import assert from 'node:assert/strict';
import { buildVisitSeries } from '../src/services/visitStats.js';

test('访问趋势补齐无访问日期并汇总重复记录', () => {
  const items = buildVisitSeries([
    { date: '2026-10-30', views: 2 },
    { date: '2026-10-30', views: 3 },
    { date: '2026-11-01', views: 1 },
  ], 3, '2026-11-01');
  assert.deepEqual(items, [
    { date: '2026-10-30', views: 5 },
    { date: '2026-10-31', views: 0 },
    { date: '2026-11-01', views: 1 },
  ]);
});

test('访问趋势支持空数据且日期计算不受本地时区影响', () => {
  const items = buildVisitSeries([], 7, '2026-03-01');
  assert.equal(items.length, 7);
  assert.equal(items[0].date, '2026-02-23');
  assert.equal(items.at(-1).date, '2026-03-01');
  assert.ok(items.every((item) => item.views === 0));
});

test('访问趋势拒绝无效截止日期', () => {
  assert.throws(() => buildVisitSeries([], 7, 'invalid'), /截止日期无效/);
});
