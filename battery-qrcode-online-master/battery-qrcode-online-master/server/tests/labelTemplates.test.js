import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveLabelTemplateId } from '../src/services/labelTemplates.js';

/** 模拟「本企业有哪些排版」，并记录每次查询的参数。 */
function mockTemplates(ownedIds) {
  const calls = [];
  const executor = async (sql, params) => {
    calls.push({ sql, params });
    return ownedIds.includes(params[0]) ? [{ id: params[0] }] : [];
  };
  return { executor, calls };
}

test('引用本企业的排版时返回排版 id，并按企业隔离查询', async () => {
  const { executor, calls } = mockTemplates([5, 9]);
  assert.equal(await resolveLabelTemplateId(executor, 3, 9), 9);
  assert.equal(await resolveLabelTemplateId(executor, 3, '5'), 5);
  assert.deepEqual(calls[0].params, [9, 3]);
  assert.match(calls[0].sql, /company_id=\?/);
});

test('未引用、空值或非法值一律视为不引用，且不查询数据库', async () => {
  const { executor, calls } = mockTemplates([5]);
  for (const raw of [null, undefined, '', 0, 'abc', -1, '1.5', {}, []]) {
    assert.equal(await resolveLabelTemplateId(executor, 3, raw), null);
  }
  assert.equal(calls.length, 0);
});

test('排版已删除或不属于本企业时视为不引用，不抛错（产品仍可保存）', async () => {
  const { executor } = mockTemplates([5]);
  assert.equal(await resolveLabelTemplateId(executor, 3, 77), null);
});
