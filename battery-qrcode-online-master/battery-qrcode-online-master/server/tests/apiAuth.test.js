/**
 * 账号相关接口里此前没有接口测试的部分：邮箱验证码、通过验证码重置密码、站内通知。
 * 重点验证：
 * - 验证码只存哈希、10 分钟有效、重发即作废旧码、注册用途不给已注册邮箱发、按 IP 每分钟 3 次；
 * - 重置密码必须凭有效验证码，成功后旧密码与旧登录态全部失效，验证码只能用一次，错 5 次作废；
 * - 通知只看到自己的，未读数准确，单条已读不影响其它条。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { PASSWORD, insertUser, loginUser, setupApi, uniqueEmail } from './helpers/apiServer.js';

/** 验证码在库里的存法：SHA-256（与服务端 utils.hashToken 一致）。 */
const codeHash = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');
const CODE = '135790';

/** 直接写一条可用的验证码（测试不发邮件，拿不到邮件里的验证码）。 */
async function insertCode(app, email, purpose, code = CODE) {
  await app.sql('INSERT INTO email_codes(email,purpose,code_hash,expires_at) VALUES(?,?,?,DATE_ADD(NOW(),INTERVAL 10 MINUTE))', [email, purpose, codeHash(code)]);
}

test('账号：验证码、找回密码、站内通知', async (t) => {
  const app = await setupApi(t);
  if (!app) return;
  const post = (path, body, headers) => app.request('POST', `/api/auth${path}`, { body, headers });
  // 验证码接口按 IP 每分钟 3 次；每个用例用自己的 IP，互不占额度
  const ip = (n) => ({ 'x-forwarded-for': `198.51.100.${n}` });

  await t.test('邮箱验证码：校验、落库、重发作废、限流', async () => {
    assert.equal((await post('/email-code', { email: 'not-an-email' }, ip(1))).status, 400);
    const email = uniqueEmail('code');
    const sent = await post('/email-code', { email: ` ${email.toUpperCase()} ` }, ip(1));
    assert.equal(sent.status, 200, JSON.stringify(sent.body));
    assert.match(sent.body.message, /10 分钟/);
    const rows = await app.sql('SELECT * FROM email_codes WHERE email=? ORDER BY id', [email]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].purpose, 'register', '默认用途是注册');
    assert.equal(rows[0].email, email, '邮箱统一小写、去首尾空格');
    assert.equal(rows[0].code_hash.length, 64, '只存哈希，不存验证码明文');
    assert.equal(rows[0].consumed_at, null);
    assert.ok(Date.parse(rows[0].expires_at) - Date.now() > 9 * 60 * 1000, '10 分钟内有效');

    // 重发：同一用途的旧码立即作废，只剩最新一条可用
    const again = await post('/email-code', { email }, ip(1));
    assert.equal(again.status, 200);
    const after = await app.sql('SELECT purpose,consumed_at FROM email_codes WHERE email=? ORDER BY id', [email]);
    assert.equal(after.length, 2);
    assert.ok(after[0].consumed_at, '重发后旧码作废');
    assert.equal(after[1].consumed_at, null);

    // 已注册的邮箱不能走注册用途（接口不替它发注册邮件）；已注册邮箱可以走找回密码用途
    const existing = await insertUser(app, { email: uniqueEmail('taken') });
    const taken = await post('/email-code', { email: existing.email }, ip(2));
    assert.equal(taken.status, 409);
    assert.match(taken.body.message, /已注册/);
    const resetMail = await post('/email-code', { email: existing.email, purpose: 'reset' }, ip(2));
    assert.equal(resetMail.status, 200, JSON.stringify(resetMail.body));
    const resetRows = await app.sql('SELECT purpose FROM email_codes WHERE email=?', [existing.email]);
    assert.equal(resetRows.length, 1, '被拒绝的注册用途不留记录');
    assert.equal(resetRows[0].purpose, 'reset');

    // 找回密码用途与注册用途互不作废：各管各的
    const resetForNew = await post('/email-code', { email, purpose: 'reset' }, ip(2));
    assert.equal(resetForNew.status, 200);
    const both = await app.sql('SELECT purpose,consumed_at FROM email_codes WHERE email=? ORDER BY id', [email]);
    assert.deepEqual(both.map((row) => row.purpose), ['register', 'register', 'reset']);
    assert.equal(both[1].consumed_at, null, '申请重置码不影响未过期的注册码');
    assert.equal(both[2].consumed_at, null);

    // 按 IP 每分钟 3 次：上面 ip(1) 已用完（含一次参数不合法的请求，限流在校验之前计数）
    const limitedEmail = uniqueEmail('limited');
    const limited = await post('/email-code', { email: limitedEmail }, ip(1));
    assert.equal(limited.status, 429);
    assert.match(limited.body.message, /频繁/);
    assert.equal((await app.sql('SELECT COUNT(*) AS total FROM email_codes WHERE email=?', [limitedEmail]))[0].total, 0, '被限流的请求不发码');
  });

  await t.test('通过验证码重置密码', async () => {
    const user = await insertUser(app, { email: uniqueEmail('reset') });
    const oldSession = await loginUser(app, user.email);
    assert.equal(oldSession.status, 200);
    const reset = (body) => post('/forgot-password', { email: user.email, code: CODE, password: 'NewPass9876', ...body });
    assert.equal((await reset({ password: 'short1' })).status, 400, '新密码不满足强度要求');
    assert.equal((await reset({ code: '000000' })).status, 400, '没有可用的验证码');
    assert.equal((await loginUser(app, user.email)).status, 200, '失败的尝试不改密码');

    await insertCode(app, user.email, 'reset');
    // 错 5 次后验证码作废，即使之后输对也不行
    for (let i = 0; i < 5; i += 1) {
      const wrong = await reset({ code: '999999' });
      assert.equal(wrong.status, 400);
      assert.match(wrong.body.message, /验证码错误或已过期/);
    }
    assert.equal((await reset({})).status, 400, '错误次数达到上限后验证码作废');

    await insertCode(app, user.email, 'reset');
    // 服务端用「签发时间早于失效时间」判断旧登录态，粒度是秒；等过这一秒再重置，才能确定地区分新旧登录态
    await new Promise((resolve) => setTimeout(resolve, 1100));
    const ok = await reset({});
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.match(ok.body.message, /请使用新密码登录/);
    assert.equal((await loginUser(app, user.email)).status, 401, '旧密码失效');
    const fresh = await loginUser(app, user.email, 'NewPass9876');
    assert.equal(fresh.status, 200, '新密码可以登录');
    assert.equal((await app.request('GET', '/api/auth/me', { token: oldSession.body.token })).status, 401, '重置前的登录态全部失效');
    assert.equal((await app.request('GET', '/api/auth/me', { token: fresh.body.token })).status, 200, '重置后的新登录态可用');
    assert.equal((await reset({})).status, 400, '验证码只能用一次');
    const consumed = (await app.sql('SELECT consumed_at FROM email_codes WHERE email=? AND purpose=? ORDER BY id DESC LIMIT 1', [user.email, 'reset']))[0];
    assert.ok(consumed.consumed_at);

    // 验证码有效但邮箱未注册：明确提示，且事务回滚不留下任何改动
    const ghost = uniqueEmail('ghost');
    await insertCode(app, ghost, 'reset');
    const notRegistered = await post('/forgot-password', { email: ghost, code: CODE, password: 'NewPass9876' });
    assert.equal(notRegistered.status, 404);
    assert.match(notRegistered.body.message, /尚未注册/);
    // 用途不符：注册用途的验证码不能用来重置密码
    await insertCode(app, user.email, 'register');
    assert.equal((await post('/forgot-password', { email: user.email, code: CODE, password: 'Another1234' })).status, 400);
  });

  await t.test('站内通知：列表、未读数、单条已读、全部已读', async () => {
    assert.equal((await app.request('GET', '/api/auth/notifications')).status, 401, '需要登录');
    const mine = await insertUser(app, { email: uniqueEmail('notif') });
    const other = await insertUser(app, { email: uniqueEmail('other') });
    const insertNotification = (userId, type, title, content, data) => app.sql(
      'INSERT INTO notifications(user_id,type,title,content,data) VALUES(?,?,?,?,?)', [userId, type, title, content, data]);
    // 列表按 id 倒序：先插入的排在后面
    await app.sql("INSERT INTO notifications(user_id,type,title,content,read_at) VALUES(?,?,?,?,NOW())", [mine.id, 'system', '已读的旧通知', '内容']);
    await insertNotification(mine.id, 'invitation', '邀请加入 甲公司', '您收到一份企业协作邀请', JSON.stringify({ token: 'inv-1', companyId: 7 }));
    await insertNotification(mine.id, 'system', '账号安全提醒', '检测到新的登录设备', null);
    await insertNotification(other.id, 'system', '别人的通知', '不应被看到', null);
    const { token } = (await loginUser(app, mine.email)).body;

    const list = await app.request('GET', '/api/auth/notifications', { token });
    assert.equal(list.status, 200, JSON.stringify(list.body));
    assert.equal(list.body.total, 3, '只看到自己的通知');
    assert.equal(list.body.unread, 2);
    assert.equal(list.body.items.length, 3);
    assert.equal(list.body.page, 1);
    assert.equal(list.body.pageSize, 10);
    assert.equal(list.body.items[0].title, '账号安全提醒', '最新的在前');
    assert.deepEqual(list.body.items[2].data, {}, '没有附加数据的通知 data 为空对象');
    const invitation = list.body.items.find((item) => item.type === 'invitation');
    assert.equal(invitation.data.token, 'inv-1', '附加数据解析为对象');
    assert.equal(invitation.data.companyId, 7);

    const paged = await app.request('GET', '/api/auth/notifications?page=2&pageSize=2', { token });
    assert.equal(paged.body.items.length, 1);
    assert.equal(paged.body.total, 3, '分页不影响总数与未读数');
    assert.equal(paged.body.unread, 2);

    // 单条已读：只影响这一条；传别人的通知 ID 不会改到别人的
    const first = list.body.items[0];
    const read = await app.request('POST', `/api/auth/notifications/${first.id}/read`, { token });
    assert.match(read.body.message, /已读/);
    const afterOne = await app.request('GET', '/api/auth/notifications', { token });
    assert.equal(afterOne.body.unread, 1);
    assert.ok(afterOne.body.items.find((item) => item.id === first.id).read_at);
    const otherRow = (await app.sql('SELECT read_at FROM notifications WHERE user_id=?', [other.id]))[0];
    assert.equal(otherRow.read_at, null);
    const otherToken = (await loginUser(app, other.email)).body.token;
    const otherList = await app.request('GET', '/api/auth/notifications', { token: otherToken });
    assert.equal(otherList.body.total, 1);
    assert.equal(otherList.body.unread, 1);
    assert.equal((await app.request('POST', `/api/auth/notifications/${first.id}/read`, { token: otherToken })).status, 200, '标记不属于自己的通知：不报错也不生效');
    assert.equal((await app.sql('SELECT read_at FROM notifications WHERE id=?', [first.id]))[0].read_at !== null, true);

    const readAll = await app.request('POST', '/api/auth/notifications/read-all', { token });
    assert.match(readAll.body.message, /全部已读/);
    const afterAll = await app.request('GET', '/api/auth/notifications', { token });
    assert.equal(afterAll.body.unread, 0);
    assert.equal((await app.request('POST', '/api/auth/notifications/read-all', { token })).status, 200, '没有未读时重复操作也正常');
    assert.equal((await app.request('GET', '/api/auth/notifications', { token: otherToken })).body.unread, 1, '全部已读只作用于自己的通知');
    assert.equal((await app.request('POST', '/api/auth/notifications/read-all')).status, 401);
  });
});
