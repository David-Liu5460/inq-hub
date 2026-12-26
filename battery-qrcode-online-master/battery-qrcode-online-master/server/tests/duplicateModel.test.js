import test from 'node:test';
import assert from 'node:assert/strict';
import { assertUniqueTopLevelModel, collectTranslatedLanguages } from '../src/services/products.js';

test('同公司同型号主产品被拦截，并返回已有产品信息用于引导子产品', async () => {
  const calls = [];
  const executor = async (sql, params) => {
    calls.push({ sql, params });
    return [{ id: 7, product_name: '电池 A', model: 'M-1' }];
  };
  await assert.rejects(
    () => assertUniqueTopLevelModel(executor, 3, '  M-1  '),
    (error) => {
      assert.equal(error.status, 409);
      assert.match(error.message, /添加子产品/);
      assert.deepEqual(error.details.duplicateModel, { productId: 7, productName: '电池 A', model: 'M-1' });
      return true;
    });
  assert.equal(calls[0].params[1], 'M-1');
  assert.match(calls[0].sql, /parent_product_id IS NULL/);
  assert.match(calls[0].sql, /LOWER\(TRIM\(model\)\)/);
});

test('未命中同型号时放行', async () => {
  await assert.doesNotReject(() => assertUniqueTopLevelModel(async () => [], 3, 'M-2'));
});

test('排除自身 id 时可用于编辑校验', async () => {
  const calls = [];
  const executor = async (sql, params) => { calls.push({ sql, params }); return []; };
  await assertUniqueTopLevelModel(executor, 3, 'M-1', 7);
  assert.match(calls[0].sql, /id<>\?/);
  assert.equal(calls[0].params[2], 7);
});

test('型号为空时不查询数据库', async () => {
  let count = 0;
  const executor = async () => { count += 1; return []; };
  await assertUniqueTopLevelModel(executor, 3, '   ');
  assert.equal(count, 0);
});

test('已翻译语言列表按语言顺序返回，忽略中文与空壳译文', () => {
  assert.deepEqual(collectTranslatedLanguages(null), []);
  assert.deepEqual(collectTranslatedLanguages({ zh: { productName: '中文' } }), []);
  assert.deepEqual(collectTranslatedLanguages({
    fr: { productName: 'Batterie' },
    en: { productName: '   ', overview: { mode: 'html', html: '', items: [], images: [], texts: [] } },
    de: { overview: { mode: 'html', html: '<p>Batterie</p>', items: [] } },
    unknown: { productName: 'Ignored' },
  }), ['de', 'fr']);
});

test('已翻译语言列表普通文本与富文本板块都能识别', () => {
  assert.deepEqual(collectTranslatedLanguages({
    en: { productName: 'Battery', safetyWarnings: { mode: 'list', items: [{ icon: null, text: 'Keep dry' }] } },
    no: { extinguishingAgents: ['Vann'] },
  }), ['en', 'no']);
});
