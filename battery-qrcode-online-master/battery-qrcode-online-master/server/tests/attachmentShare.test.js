import test from 'node:test';
import assert from 'node:assert/strict';
import { assertSharePassword, hashSharePassword, isShareToken, newShareToken, normalizeSharePassword, resetSharePasswordAttempts, saveShareSetting, serializeSharedAttachment, sharePathOf } from '../src/services/attachmentShare.js';
import { attachPreviewUrls } from '../src/services/previewLinks.js';
import { HttpError } from '../src/utils.js';

const TOKEN = 'AbCdEfGhIjKlMnOpQrStUvWx';
const row = (overrides = {}) => ({ id: 7, original_name: 'IEC62133 报告.pdf', display_name: 'IEC 62133 测试报告', company_name: '硬蚂电池', storage_key: 'companies/1/x.pdf', url: 'https://cdn.example.com/x.pdf', file_size: 1024, mime_type: 'application/pdf', share_token: TOKEN, ...overrides });

test('分享令牌是 url-safe 的随机串，每次不同，格式可校验', () => {
  const first = newShareToken();
  const second = newShareToken();
  assert.equal(isShareToken(first), true);
  assert.notEqual(first, second);
  for (const bad of ['', null, undefined, 'short', 'has space', 'x'.repeat(65), '<script>']) assert.equal(isShareToken(bad), false, String(bad));
  assert.equal(sharePathOf(first), `/share/${first}`);
});

test('分享页数据：只给展示字段和同源代理地址，不暴露对象存储地址', () => {
  const data = serializeSharedAttachment(row({ downloadable: 1 }));
  const sorted = (list) => [...list].sort();
  assert.deepEqual(sorted(Object.keys(data)), sorted(['companyName', 'displayName', 'downloadable', 'downloadUrl', 'fileSize', 'id', 'mimeType', 'originalName', 'viewUrl']));
  assert.equal(data.displayName, 'IEC 62133 测试报告');
  assert.equal(data.companyName, '硬蚂电池');
  assert.equal(data.viewUrl, `/api/public/share/${TOKEN}/view`);
  assert.equal(JSON.stringify(data).includes('cdn.example.com'), false);
  assert.equal('storageKey' in data, false);
});

test('分享页是否给下载地址跟附件的「允许下载」走：未开启（默认 0）不给', () => {
  const no = serializeSharedAttachment(row({ downloadable: 0 }));
  const yes = serializeSharedAttachment(row({ downloadable: 1 }));
  const legacy = serializeSharedAttachment(row({ downloadable: undefined }));
  assert.equal('downloadUrl' in no, false);
  assert.equal(no.downloadable, false);
  assert.equal(yes.downloadUrl, `/api/public/share/${TOKEN}/download`);
  // 老数据没有下载标记时按允许下载处理，与公开页口径一致
  assert.equal(legacy.downloadable, true);
});

test('产品详情的附件列表：单独分享的附件附带分享页路径，其它附件没有', () => {
  const [shared, normal] = attachPreviewUrls(3, [{ id: 1, shareToken: TOKEN }, { id: 2 }]);
  assert.equal(shared.sharePath, `/share/${TOKEN}`);
  assert.equal('sharePath' in normal, false);
  assert.ok(shared.viewUrl.startsWith('/api/public/preview/attachments/1/view?'));
  // 令牌本身不随列表下发
  assert.equal('shareToken' in shared, false);
});

test('附件列表直接下发分享链接：管理后台的分享设置不需要企业分享密码', () => {
  const [shared] = attachPreviewUrls(3, [{ id: 1, shareToken: TOKEN }]);
  assert.equal(shared.shareEnabled, true);
  assert.equal(shared.sharePath, `/share/${TOKEN}`);
});

test('分享密码：6-32 位，空字符串表示清除', () => {
  assert.equal(normalizeSharePassword(''), null);
  assert.equal(normalizeSharePassword(null), null);
  assert.equal(normalizeSharePassword('  abc123  '), 'abc123');
  for (const bad of ['12345', 'a'.repeat(33)]) assert.throws(() => normalizeSharePassword(bad), (error) => error instanceof HttpError && error.status === 400);
});

test('分享密码校验：企业未设置时直接放行；设置后密码正确才通过，连续输错 3 次锁定 30 分钟', async () => {
  resetSharePasswordAttempts();
  let hash = null;
  const executor = async () => [{ share_password_hash: hash }];
  const input = { companyId: 1, userId: 9, executor, now: 1_000_000 };
  // 未设置密码：管理后台不需要校验，直接放行
  assert.equal(await assertSharePassword({ ...input, password: undefined }), false);
  // 未设置密码：公开页（required）不允许分享
  await assert.rejects(assertSharePassword({ ...input, password: undefined, required: true }), (error) => error.status === 403 && /尚未设置分享密码/.test(error.message));
  await assert.rejects(assertSharePassword({ ...input, password: 'anything', required: true }), (error) => error.status === 403);

  hash = await hashSharePassword('secret-123');
  await assert.rejects(assertSharePassword({ ...input, password: undefined }), (error) => error.status === 400 && /请输入/.test(error.message));
  for (let i = 1; i < 3; i += 1) {
    await assert.rejects(assertSharePassword({ ...input, password: 'wrong' }), (error) => error.status === 400 && error.message.includes(String(3 - i)));
  }
  // 第 3 次输错起锁定：即使密码正确也拒绝
  await assert.rejects(assertSharePassword({ ...input, password: 'wrong' }), (error) => error.status === 429 && /30 分钟/.test(error.message));
  await assert.rejects(assertSharePassword({ ...input, password: 'secret-123' }), (error) => error.status === 429);
  // 锁定 30 分钟内一直无效
  await assert.rejects(assertSharePassword({ ...input, now: 1_000_000 + 29 * 60 * 1000, password: 'secret-123' }), (error) => error.status === 429);
  // 锁定窗口过后恢复，正确密码通过并清空计数
  assert.equal(await assertSharePassword({ ...input, now: 1_000_000 + 30 * 60 * 1000 + 1, password: 'secret-123' }), true);
  assert.equal(await assertSharePassword({ ...input, now: 1_000_000 + 30 * 60 * 1000 + 2, password: 'secret-123' }), true);
  // 其他成员互不影响
  assert.equal(await assertSharePassword({ ...input, userId: 10, password: 'secret-123' }), true);
  // 公开页没有登录用户：计数键用 IP，同样生效
  assert.equal(await assertSharePassword({ ...input, userId: 'ip:10.0.0.8', password: 'secret-123' }), true);
  resetSharePasswordAttempts();
});

test('保存分享设置：开启生成链接且重复开启不换链接，关闭后链接失效', async () => {
  const writes = [];
  const executor = async (sql, params) => { writes.push({ sql, params }); };
  const target = { id: 7, product_id: 3, company_id: 1, share_token: null };

  const on = await saveShareSetting({ row: target, enabled: true, executor });
  assert.equal(isShareToken(on.shareToken), true);
  assert.equal(on.sharePath, `/share/${on.shareToken}`);
  assert.match(on.message, /已生成分享链接/);
  assert.deepEqual(writes[0].params, [on.shareToken, 7, 3, 1]);

  // 已开启：保持原链接不变
  const again = await saveShareSetting({ row: { ...target, share_token: on.shareToken }, enabled: true, executor });
  assert.equal(again.shareToken, on.shareToken);

  const off = await saveShareSetting({ row: { ...target, share_token: on.shareToken }, enabled: false, executor });
  assert.equal(off.shareToken, null);
  assert.equal(off.sharePath, null);
  assert.deepEqual(writes[2].params, [null, 7, 3, 1]);
});
