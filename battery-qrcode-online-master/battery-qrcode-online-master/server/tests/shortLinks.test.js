/** 短链接：每张二维码各自开启，地址固定为 /t/{企业id}/{产品id}/{二维码id}，解析到这张二维码。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveShortLinkTrace, serializeShortLink, shortLinkPath, shortLinkUrl } from '../src/services/shortLinks.js';

function mockQuery(answer) {
  const calls = [];
  return {
    calls,
    query: async (sql, params) => { calls.push({ sql: sql.replace(/\s+/g, ' '), params }); return answer === undefined ? [] : [answer]; },
  };
}

test('短链接地址固定为 /t/{企业id}/{产品id}/{二维码id}', () => {
  assert.equal(shortLinkPath(12, 345, 6789), '/t/12/345/6789');
  assert.equal(shortLinkUrl(12, 345, 6789), `${process.env.APP_URL || 'http://localhost:5173'}/t/12/345/6789`);
});

test('解析短链接：企业、产品、二维码三个编号必须同时匹配，且这张二维码开启了短链接', async () => {
  const db = mockQuery({ id: 6789, token: 'abc', product_id: 345 });
  const trace = await resolveShortLinkTrace(db.query, '12', '345', '6789');
  assert.equal(trace.token, 'abc');
  assert.equal(db.calls.length, 1);
  const { sql, params } = db.calls[0];
  assert.deepEqual(params, [6789, 345, 12]);
  assert.ok(sql.includes('p.id=? AND t.company_id=?'), '产品必须属于该企业');
  assert.ok(sql.includes('p.deleted_at IS NULL'), '回收站里的产品不解析');
  assert.ok(sql.includes('t.short_link_enabled=1'), '未开启短链接的二维码不解析');
  assert.ok(sql.includes('t.deleted_at IS NULL'), '回收站里的二维码不解析');
});

test('解析短链接：同一产品的两张二维码各有一条短链接，企业或产品对不上时返回 null', async () => {
  // 二维码 6789 属于产品 345；用产品 346 或企业 13 来解析同一条短链接都查不到
  const db = mockQuery(undefined);
  assert.equal(await resolveShortLinkTrace(db.query, 12, 346, 6789), null);
  assert.equal(db.calls[0].params[1], 346, '产品编号参与查询');
  assert.equal(await resolveShortLinkTrace(db.query, 13, 345, 6789), null);
  assert.equal(db.calls[1].params[2], 13, '企业编号参与查询');
});

test('解析短链接：编号非法时不查库', async () => {
  const db = mockQuery({ id: 1, token: 'abc' });
  for (const [companyId, productId, traceId] of [['abc', 1, 1], [1, 0, 1], [1, 1, -5], [1, 1, null], [null, 1, 1], [1, '', 1], [1, 1, '1e3'], [1, 1, 1.5]]) {
    assert.equal(await resolveShortLinkTrace(db.query, companyId, productId, traceId), null, `${companyId}/${productId}/${traceId}`);
  }
  assert.equal(db.calls.length, 0);
});

test('二维码输出：未开启只有开关状态，开启后带这条二维码自己的短链接', () => {
  const appUrl = process.env.APP_URL || 'http://localhost:5173';
  assert.deepEqual(serializeShortLink({ id: 7, product_id: 345, short_link_enabled: 0 }, 12), { shortLinkEnabled: false, shortUrl: null });
  assert.deepEqual(serializeShortLink({ id: 7, product_id: 345, short_link_enabled: 1 }, 12), { shortLinkEnabled: true, shortUrl: `${appUrl}/t/12/345/7` });
  // 同一产品的另一张二维码：地址的最后一段不同
  assert.equal(serializeShortLink({ id: 8, product_id: 345, short_link_enabled: 1 }, 12).shortUrl, `${appUrl}/t/12/345/8`);
});
