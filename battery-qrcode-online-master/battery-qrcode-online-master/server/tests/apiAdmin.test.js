/**
 * 系统管理模块接口（仅超级管理员）：平台线索与总览、全平台协议、付费审核、账号管理（免登 / 封禁 / 重置密码 / 授权超管）、
 * 企业管理（封禁 / 套餐 / 对公账户公开 / 套餐共享组）、产品治理（二维码 / 预览 / 强制下线）。
 * 重点验证：非超管一律 403；主超级管理员的特殊保护；审核通过后企业侧实际生效；封禁后登录态立即失效。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCompany, createProduct, insertUser, loginUser, setupApi, uniqueEmail } from './helpers/apiServer.js';

const ROOT_EMAIL = 'root-admin@example.com';
const SIGNATURE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

async function tokenOf(app, user, password = user.password) {
  const response = await loginUser(app, user.email, password);
  if (response.status !== 200) throw new Error(`登录失败：${response.status} ${JSON.stringify(response.body)}`);
  return response.body.token;
}

test('系统管理模块接口', async (t) => {
  const app = await setupApi(t);
  if (!app) return;
  const root = await insertUser(app, { email: ROOT_EMAIL, name: '主超级管理员', superuser: true });
  root.token = await tokenOf(app, root);
  const superA = await insertUser(app, { email: uniqueEmail('super'), superuser: true });
  superA.token = await tokenOf(app, superA);
  const superB = await insertUser(app, { email: uniqueEmail('super'), superuser: true });
  const { companyId, owner, admin, member } = await app.createWorkspace();
  const second = await app.createWorkspace();
  const ctx = { token: owner.token, companyId };
  const adminGet = (path, token = root.token) => app.request('GET', `/api/admin${path}`, { token });
  const adminSend = (method, path, body, token = root.token) => app.request(method, `/api/admin${path}`, { token, body });

  await t.test('仅超级管理员可访问', async () => {
    assert.equal((await app.request('GET', '/api/admin/overview')).status, 401, '未登录');
    for (const user of [owner, admin, member]) {
      const denied = await adminGet('/overview', user.token);
      assert.equal(denied.status, 403, `${user.email} 不是超级管理员`);
    }
  });

  await t.test('平台线索与总览', async () => {
    await app.sql("INSERT INTO system_leads(source,company_name,contact_name,contact,phone,plan_code,payment_method,message) VALUES(?,?,?,?,?,?,?,?)",
      ['contact', '甲电源', '钱一', 'qi@example.com', null, 'yearly', 'transfer', '想要年费']);
    await app.sql("INSERT INTO system_leads(source,company_name,contact_name,contact,phone,plan_code,message) VALUES(?,?,?,?,?,?,?)",
      ['demo', '乙科技', '孙二', '13800000000', '13800000000', null, '示例档案线索']);
    await app.sql('INSERT INTO consultation_leads(company_id,name,email,phone,company_name,message,recipient_email) VALUES(?,?,?,?,?,?,?)',
      [companyId, '周八', 'zhou@example.com', '13700000000', '周氏', '企业线索关键词ZZ', owner.email]);

    const all = await adminGet('/leads');
    assert.equal(all.status, 200);
    assert.equal(all.body.scope, 'system');
    assert.equal(all.body.total, 2);
    assert.equal(all.body.items[0].source, 'demo', '按创建时间倒序');
    const demo = await adminGet('/leads?source=demo&scope=system');
    assert.equal(demo.body.total, 1);
    assert.equal(demo.body.items[0].company_name, '乙科技');
    assert.equal((await adminGet('/leads?scope=system&keyword=甲电源')).body.total, 1);
    assert.equal((await adminGet('/leads?scope=system&keyword=不存在')).body.total, 0);
    const company = await adminGet('/leads?scope=company');
    assert.equal(company.body.scope, 'company');
    assert.equal(company.body.total, 1);
    assert.equal(company.body.items[0].company_name.length > 0, true, '带企业名');
    assert.equal(company.body.items[0].name, '周八');
    assert.equal((await adminGet('/leads?scope=company&keyword=ZZ')).body.total, 1);
    assert.equal((await adminGet('/leads?scope=company&keyword=甲电源')).body.total, 0);

    const overview = await adminGet('/overview');
    assert.equal(overview.status, 200);
    const [{ total: users }] = await app.sql('SELECT COUNT(*) AS total FROM users');
    const [{ total: companies }] = await app.sql('SELECT COUNT(*) AS total FROM companies');
    assert.equal(Number(overview.body.users.total), Number(users));
    assert.equal(Number(overview.body.companies.total), Number(companies));
    assert.equal(Number(overview.body.users.banned), 0);
    assert.equal(Number(overview.body.products.published), 2, '两家新企业各带 1 个预置已发布产品');
    assert.deepEqual(overview.body.paymentProofs, { pending: 0 });
    assert.equal(Number(overview.body.agreements.total), 0);
    assert.equal(Number(overview.body.agreements.pending), 0);
  });

  await t.test('全平台协议：列表、筛选、正文快照与 CSV 导出', async () => {
    const signed = await app.request('POST', `/api/companies/${companyId}/agreement`, { ...ctx, body: { signerName: '张三', planCode: 'yearly', signature: SIGNATURE } });
    assert.equal(signed.status, 201, JSON.stringify(signed.body));
    // 企业名以 = 开头：导出 CSV 时必须防公式注入
    const tricky = await createCompany(app, member.token, '=HYPERLINK("http://x","y")科技');
    assert.equal(tricky.status, 201, JSON.stringify(tricky.body));
    const signed2 = await app.request('POST', `/api/companies/${tricky.body.id}/agreement`, { token: member.token, body: { signerName: '李四', planCode: 'custom', custom: { price: 888, durationValue: 2, durationUnit: '年' }, signature: SIGNATURE } });
    assert.equal(signed2.status, 201, JSON.stringify(signed2.body));

    const list = await adminGet('/agreements');
    assert.equal(list.body.total, 2);
    assert.deepEqual(list.body.plans.map((item) => item.code).sort(), ['custom', 'yearly'], '筛选项按实际签过的套餐生成');
    const row = list.body.items.find((item) => item.id === signed.body.id);
    assert.equal(row.companyId, Number(companyId));
    assert.equal(row.planPrice, 4000);
    assert.equal(row.planUnit, '1 年');
    assert.equal(row.signerName, '张三');
    assert.equal(row.signedByEmail, owner.email);
    assert.equal(row.companyStatus, 'active');
    assert.equal(row.reviewStatus, 'pending', '新签协议等待后台审核');
    assert.equal((await adminGet('/agreements?status=pending')).body.total, 2, '可按审核状态筛选');
    assert.equal((await adminGet('/agreements?planCode=monthly')).body.total, 0);
    assert.equal((await adminGet(`/agreements?planCode=yearly&companyId=${second.companyId}`)).body.total, 0, '套餐与企业两个条件同时生效');
    assert.equal((await adminGet('/agreements?keyword=李四')).body.total, 1);
    assert.equal((await adminGet(`/agreements?keyword=${encodeURIComponent('HYPERLINK')}`)).body.total, 1, '按企业名搜索');

    const detail = await adminGet(`/agreements/${signed.body.id}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.agreementNo, row.agreementNo);
    assert.equal(detail.body.reviewStatus, 'pending');
    assert.match(detail.body.html, /4,000 元/, '管理员可看签署时的正文快照');
    assert.equal(detail.body.html.includes(SIGNATURE), true, '含甲方电子签名');
    assert.equal(detail.body.html.includes('class="ag-seal"'), false, '待审核时管理员看到的也是未盖章正文');
    assert.equal((await adminGet('/agreements/99999999')).status, 404);

    const rejectWithoutReason = await adminSend('PUT', `/agreements/${signed.body.id}/review`, { action: 'reject' });
    assert.equal(rejectWithoutReason.status, 400, '驳回必须填写原因');
    const approved = await adminSend('PUT', `/agreements/${signed.body.id}/review`, { action: 'approve', remark: '已核对套餐与签署信息' });
    assert.equal(approved.status, 200, JSON.stringify(approved.body));
    assert.equal(approved.body.status, 'approved');
    const sealedDetail = await adminGet(`/agreements/${signed.body.id}`);
    assert.equal(sealedDetail.body.reviewStatus, 'approved');
    assert.match(sealedDetail.body.html, /class="ag-seal"/, '审核通过后正文带乙方电子章');
    assert.equal((await adminSend('PUT', `/agreements/${signed.body.id}/review`, { action: 'approve' })).status, 409, '不能重复审核');
    const rejected = await adminSend('PUT', `/agreements/${signed2.body.id}/review`, { action: 'reject', remark: '套餐信息需重新核对' });
    assert.equal(rejected.status, 200);
    const rejectedDetail = await adminGet(`/agreements/${signed2.body.id}`);
    assert.equal(rejectedDetail.body.reviewStatus, 'rejected');
    assert.equal(rejectedDetail.body.html.includes('class="ag-seal"'), false, '驳回版仍然不带章');
    assert.equal((await adminGet('/agreements?status=approved')).body.total, 1);
    assert.equal((await adminGet('/agreements?status=rejected')).body.total, 1);

    const exported = await adminGet('/agreements/export');
    assert.equal(exported.status, 200);
    assert.match(exported.headers.get('content-type'), /text\/csv/);
    assert.match(exported.headers.get('content-disposition'), /agreements\.csv/);
    const csv = exported.body;
    assert.equal(csv.charCodeAt(0), 0xFEFF, '带 BOM，Excel 直接打开不乱码');
    const lines = csv.slice(1).split('\r\n');
    assert.equal(lines[0], '企业,协议编号,套餐,套餐价格（元）,服务期限,签署人,签署账号,签署时间,签署 IP,审核状态,审核意见,审核人,审核时间');
    assert.equal(lines.length, 3);
    assert.ok(lines.some((line) => line.startsWith(`${row.companyName},${row.agreementNo},包年会员,4000.00,1 年,张三,${owner.email},`)), lines.join('\n'));
    const injected = lines.find((line) => line.includes('HYPERLINK'));
    assert.ok(injected.startsWith(`"'=HYPERLINK(""http://x"",""y"")科技"`), `以 = 开头的企业名前面要加单引号：${injected}`);
    assert.equal((await adminGet('/agreements/export?planCode=monthly')).body.split('\r\n').length, 1, '导出沿用筛选条件');
  });

  await t.test('付费审核：通过即开通套餐，驳回须填原因，不可重复审核', async () => {
    const proof = await app.request('POST', `/api/companies/${companyId}/payment-proofs`, { ...ctx, body: { planCode: 'yearly', amount: 4000, screenshots: ['/uploads/p.png'] } });
    assert.equal(proof.status, 201);
    const proofId = proof.body.proof.id;

    const pending = await adminGet('/payment-proofs');
    assert.equal(pending.body.total, 1, '默认只看待审核');
    assert.equal(pending.body.items[0].status, 'pending');
    assert.equal(pending.body.items[0].listPrice, 4000);
    assert.equal(pending.body.items[0].companyName.length > 0, true);
    assert.equal((await adminGet('/payment-proofs?status=rejected')).body.total, 0);
    assert.equal((await adminGet(`/payment-proofs?status=pending&keyword=${encodeURIComponent(owner.email.slice(0, 8))}`)).body.total, 1);
    assert.equal((await adminGet(`/payment-proofs?status=pending&keyword=${encodeURIComponent('不存在的关键字')}`)).body.total, 0);

    const renewal = await adminGet(`/payment-proofs/${proofId}/renewal`);
    assert.equal(renewal.status, 200);
    assert.equal(renewal.body.planCode, 'yearly');
    assert.equal(renewal.body.currentCode, 'trial');
    assert.equal(renewal.body.currentPlanName, '免费试用');
    assert.equal(renewal.body.downgrade, false);
    assert.ok(renewal.body.suggestedExpiresAt, '按续费规则给出建议到期时间');
    assert.equal((await adminGet('/payment-proofs/99999999/renewal')).status, 404);

    assert.equal((await adminSend('PUT', `/payment-proofs/${proofId}/review`, { action: 'noop' })).status, 400);
    assert.equal((await adminSend('PUT', `/payment-proofs/${proofId}/review`, { action: 'reject' })).status, 400, '驳回必须填原因');
    const badDate = await adminSend('PUT', `/payment-proofs/${proofId}/review`, { action: 'approve', planExpiresAt: '2030-02-30' });
    assert.equal(badDate.status, 400);
    assert.match(badDate.body.message, /无效/);
    assert.equal((await app.sql('SELECT status FROM payment_proofs WHERE id=?', [proofId]))[0].status, 'pending', '失败的审核不改变状态');

    const approved = await adminSend('PUT', `/payment-proofs/${proofId}/review`, { action: 'approve', planExpiresAt: '2030-12-31', remark: '已核对到账' });
    assert.equal(approved.status, 200, JSON.stringify(approved.body));
    assert.equal(approved.body.planExpiresAt, '2030-12-31 23:59:59', '日期-only 默认当天 23:59:59');
    assert.match(approved.body.message, /已通过/);
    const company = (await app.sql('SELECT plan_code,plan_expires_at FROM companies WHERE id=?', [companyId]))[0];
    assert.equal(company.plan_code, 'yearly', '企业侧实际开通');
    assert.ok(String(company.plan_expires_at).startsWith('2030-12-31'));
    const stored = (await app.sql('SELECT status,review_remark,reviewed_by,plan_expires_at FROM payment_proofs WHERE id=?', [proofId]))[0];
    assert.equal(stored.status, 'approved');
    assert.equal(stored.review_remark, '已核对到账');
    assert.equal(Number(stored.reviewed_by), Number(root.id));
    const notified = await app.sql("SELECT user_id,title FROM notifications WHERE JSON_EXTRACT(data,'$.id')=? AND JSON_EXTRACT(data,'$.kind')='payment_proof'", [proofId]);
    assert.deepEqual(notified.map((item) => Number(item.user_id)).sort(), [Number(admin.id), Number(owner.id)].sort(), '通知提交人与企业管理员');
    assert.equal(notified[0].title, '付费审核通过');
    const ownerView = await app.request('GET', `/api/companies/${companyId}/agreement`, ctx);
    assert.equal(ownerView.body.plan.code, 'yearly');
    assert.equal(ownerView.body.plan.purchased, true);
    assert.equal(ownerView.body.agreements.length, 1);
    assert.equal((await adminSend('PUT', `/payment-proofs/${proofId}/review`, { action: 'reject', remark: 'x' })).status, 409, '不能重复审核');

    // 驳回：原因写进凭证并通知到提交人
    const proof2 = await app.request('POST', `/api/companies/${companyId}/payment-proofs`, { ...ctx, body: { planCode: 'monthly', amount: 400, screenshots: ['/uploads/p2.png'] } });
    const rejected = await adminSend('PUT', `/payment-proofs/${proof2.body.proof.id}/review`, { action: 'reject', remark: '截图模糊，请重新上传' });
    assert.equal(rejected.status, 200);
    assert.match(rejected.body.message, /已驳回/);
    const stored2 = (await app.sql('SELECT status,review_remark FROM payment_proofs WHERE id=?', [proof2.body.proof.id]))[0];
    assert.equal(stored2.status, 'rejected');
    assert.equal(stored2.review_remark, '截图模糊，请重新上传');
    const rejectNotice = await app.sql("SELECT content FROM notifications WHERE title='付费审核未通过' ORDER BY id DESC LIMIT 1");
    assert.match(rejectNotice[0].content, /截图模糊，请重新上传/);
    assert.equal((await app.sql('SELECT plan_code FROM companies WHERE id=?', [companyId]))[0].plan_code, 'yearly', '驳回不改动套餐');
    assert.equal((await adminGet('/payment-proofs')).body.total, 0);
    assert.equal((await adminGet('/payment-proofs?status=rejected')).body.total, 1);
    const ownerProofs = await app.request('GET', `/api/companies/${companyId}/payment-proofs`, ctx);
    assert.equal(ownerProofs.body.items.find((item) => item.id === proof2.body.proof.id).reviewRemark, '截图模糊，请重新上传', '企业侧能看到驳回原因');
  });

  await t.test('账号管理：列表、免登、封禁、重置密码、超级管理员授权', async () => {
    const list = await adminGet('/users');
    assert.equal(list.status, 200);
    assert.equal(Number(list.body.total), Number((await app.sql('SELECT COUNT(*) AS total FROM users'))[0].total));
    const rootRow = list.body.items.find((item) => Number(item.id) === Number(root.id));
    assert.equal(rootRow.is_root_superuser, true, '主超级管理员排在最前');
    assert.equal(Number(rootRow.company_count), 0, '主超级管理员不属于任何企业');
    assert.equal(list.body.items[0].is_superuser, 1, '超级管理员排在普通账号前');
    const ownerRow = list.body.items.find((item) => Number(item.id) === Number(owner.id));
    assert.equal(Number(ownerRow.company_count), 1);
    assert.deepEqual(ownerRow.companies.map((item) => item.role), ['owner']);
    assert.equal(ownerRow.companies[0].id, Number(companyId));
    assert.equal(ownerRow.is_root_superuser, false);
    assert.equal((await adminGet(`/users?keyword=${encodeURIComponent(owner.email)}`)).body.total, 1);
    assert.equal((await adminGet('/users?status=banned')).body.total, 0);
    assert.equal((await adminGet('/users?status=active&keyword=zzz-none')).body.total, 0);

    // 免登：主超级管理员不能被免登；其它超管只能由主超级管理员免登
    assert.equal((await adminSend('POST', '/users/abc/impersonate', {})).status, 400);
    assert.equal((await adminSend('POST', '/users/99999999/impersonate', {})).status, 404);
    assert.equal((await adminSend('POST', `/users/${root.id}/impersonate`, {})).status, 400, '主超级管理员账号不能被免登');
    assert.equal((await adminSend('POST', `/users/${superB.id}/impersonate`, {}, superA.token)).status, 400, '普通超管不能免登其它超管');
    const impersonated = await adminSend('POST', `/users/${owner.id}/impersonate`, {}, superA.token);
    assert.equal(impersonated.status, 200, JSON.stringify(impersonated.body));
    assert.equal(impersonated.body.banned, false);
    assert.equal(impersonated.body.user.email, owner.email);
    assert.equal(impersonated.body.user.isSuperuser, false);
    assert.equal('token_hash' in impersonated.body.user, false);
    const me = await app.request('GET', '/api/auth/me', { token: impersonated.body.token });
    assert.equal(me.status, 200);
    assert.equal(me.body.user.id, Number(owner.id), '以被免登账号的身份访问');
    assert.equal(me.body.user.impersonating, true);
    assert.equal(me.body.user.isSuperuser, false, '免登不带走管理员权限');
    assert.equal((await adminGet('/overview', impersonated.body.token)).status, 403, '被免登的企业账号进不了系统管理');
    assert.equal((await app.request('POST', '/api/auth/exit-impersonation', { token: impersonated.body.token, body: {} })).status, 200, '换回管理员身份');
    const back = await app.request('POST', '/api/auth/exit-impersonation', { token: impersonated.body.token, body: {} });
    assert.equal(back.body.user.id, Number(superA.id));
    assert.equal((await app.request('POST', '/api/auth/exit-impersonation', { token: superA.token, body: {} })).status, 400, '普通登录令牌不是免登身份');

    // 封禁：须填原因；超管与自己不可封禁；封禁后登录态立即失效
    const victim = member;
    assert.equal((await adminSend('PUT', `/users/${victim.id}/status`, { action: 'noop' })).status, 400);
    assert.equal((await adminSend('PUT', `/users/${superA.id}/status`, { action: 'ban', reason: 'x' }, superA.token)).status, 400, '不能封禁当前登录的超级管理员');
    assert.equal((await adminSend('PUT', `/users/${superB.id}/status`, { action: 'ban', reason: 'x' })).status, 400, '不能封禁超级管理员');
    assert.equal((await adminSend('PUT', `/users/${victim.id}/status`, { action: 'ban' })).status, 400);
    assert.equal((await adminSend('PUT', '/users/99999999/status', { action: 'ban', reason: 'x' })).status, 404);
    // 令牌签发时间与失效时间都是整秒：等到下一秒再封禁，避免与登录落在同一秒
    await new Promise((resolve) => setTimeout(resolve, 1100));
    const banned = await adminSend('PUT', `/users/${victim.id}/status`, { action: 'ban', reason: '恶意注册' });
    assert.equal(banned.status, 200);
    const kicked = await app.request('GET', '/api/auth/me', { token: victim.token });
    assert.equal(kicked.status, 401);
    assert.match(kicked.body.message, /封禁/);
    const bannedLogin = await loginUser(app, victim.email);
    assert.equal(bannedLogin.status, 403, '封禁后不能登录');
    assert.match(bannedLogin.body.message, /封禁/);
    const bannedRow = (await adminGet('/users?status=banned')).body.items[0];
    assert.equal(Number(bannedRow.id), Number(victim.id));
    assert.equal(bannedRow.ban_reason, '恶意注册');
    assert.equal(Number((await adminGet('/overview')).body.users.banned), 1);
    // 封禁提示里不显示原因，只提示联系系统管理员；管理员可免登进去核对封禁效果
    const intoBanned = await adminSend('POST', `/users/${victim.id}/impersonate`, {});
    assert.equal(intoBanned.status, 200);
    assert.equal(intoBanned.body.banned, true);
    const bannedMe = await app.request('GET', '/api/auth/me', { token: intoBanned.body.token });
    assert.equal(bannedMe.status, 401, '被封禁账号的请求一律拒绝');
    assert.equal(bannedMe.body.details.impersonating, true, '响应里带免登标记，页面据此提供返回入口');
    assert.doesNotMatch(bannedMe.body.message, /恶意注册/, '不向被封禁账号显示封禁原因');
    const unbanned = await adminSend('PUT', `/users/${victim.id}/status`, { action: 'unban' });
    assert.equal(unbanned.status, 200);
    assert.equal((await app.request('GET', '/api/auth/me', { token: victim.token })).status, 401, '解封后旧令牌不会恢复');
    assert.equal((await loginUser(app, victim.email)).status, 200, '解封后需重新登录');

    // 重置密码：其它超管的密码只有主超级管理员能重置
    assert.equal((await adminSend('PUT', `/users/${victim.id}/password`, { password: 'short' })).status, 400);
    assert.equal((await adminSend('PUT', '/users/0/password', { password: 'NewPass1234' })).status, 400);
    assert.equal((await adminSend('PUT', '/users/99999999/password', { password: 'NewPass1234' })).status, 404);
    assert.equal((await adminSend('PUT', `/users/${superB.id}/password`, { password: 'NewPass1234' }, superA.token)).status, 400, '普通超管不能重置其它超管');
    assert.equal((await adminSend('PUT', `/users/${superB.id}/password`, { password: 'NewPass1234' })).status, 200, '主超级管理员可以重置其它超管');
    assert.equal((await loginUser(app, superB.email)).status, 401);
    assert.equal((await loginUser(app, superB.email, 'NewPass1234')).status, 200);
    assert.equal((await adminSend('PUT', `/users/${victim.id}/password`, { password: 'Reset1234abcd' })).status, 200);
    assert.equal((await loginUser(app, victim.email, 'Reset1234abcd')).status, 200);
    const relogin = await loginUser(app, victim.email, 'Reset1234abcd');
    victim.token = relogin.body.token;

    // 超级管理员授权：封禁账号不能授权；不能取消自己的；主超级管理员不能被取消
    assert.equal((await adminSend('PUT', `/users/${victim.id}/superuser`, { action: 'noop' })).status, 400);
    assert.equal((await adminSend('PUT', '/users/0/superuser', { action: 'grant' })).status, 400);
    assert.equal((await adminSend('PUT', '/users/99999999/superuser', { action: 'grant' })).status, 404);
    await app.sql("UPDATE users SET status='banned' WHERE id=?", [victim.id]);
    assert.equal((await adminSend('PUT', `/users/${victim.id}/superuser`, { action: 'grant' })).status, 400, '封禁账号不能设为超级管理员');
    await app.sql("UPDATE users SET status='active' WHERE id=?", [victim.id]);
    const granted = await adminSend('PUT', `/users/${victim.id}/superuser`, { action: 'grant' });
    assert.equal(granted.status, 200);
    assert.match(granted.body.message, /已设为超级管理员/);
    assert.match((await adminSend('PUT', `/users/${victim.id}/superuser`, { action: 'grant' })).body.message, /已是当前状态/);
    assert.equal(Number((await app.sql('SELECT is_superuser FROM users WHERE id=?', [victim.id]))[0].is_superuser), 1);
    assert.equal((await adminGet('/overview', victim.token)).status, 200, '授权后现有登录态即可进入系统管理');
    assert.equal((await adminSend('PUT', `/users/${superA.id}/superuser`, { action: 'revoke' }, superA.token)).status, 400, '不能取消自己的超级管理员身份');
    assert.equal((await adminSend('PUT', `/users/${root.id}/superuser`, { action: 'revoke' }, superA.token)).status, 400, '主超级管理员不能被取消');
    const revoked = await adminSend('PUT', `/users/${victim.id}/superuser`, { action: 'revoke' });
    assert.equal(revoked.status, 200);
    assert.match(revoked.body.message, /已取消超级管理员/);
    assert.equal((await adminGet('/overview', victim.token)).status, 403, '取消后登录态仍有效，但不再拥有系统管理权限');
    assert.equal((await app.request('GET', '/api/auth/me', { token: victim.token })).status, 200);
    assert.equal((await adminSend('PUT', `/users/${victim.id}/superuser`, { action: 'revoke' })).body.message, '该账号已是当前状态');
  });

  await t.test('企业管理：列表、下钻、封禁、套餐、对公账户公开', async () => {
    const list = await adminGet('/companies');
    assert.equal(list.status, 200);
    assert.equal(Number(list.body.total), Number((await app.sql('SELECT COUNT(*) AS total FROM companies'))[0].total));
    const row = list.body.items.find((item) => Number(item.id) === Number(companyId));
    assert.equal(row.plan_code, 'yearly', '上一用例审核通过后已开通');
    assert.equal(Number(row.member_count), 3);
    assert.equal(Number(row.product_count), 1);
    assert.equal(row.creator_email, owner.email);
    assert.equal(row.show_bank_account, 0);
    const byName = await adminGet(`/companies?keyword=${encodeURIComponent(row.name.slice(0, 6))}`);
    assert.equal(byName.body.items.some((item) => Number(item.id) === Number(companyId)), true);
    assert.equal((await adminGet('/companies?status=banned')).body.total, 0);
    assert.equal((await adminGet('/companies?planState=active')).body.items.some((item) => Number(item.id) === Number(companyId)), true);
    assert.equal((await adminGet('/companies?planState=expired')).body.total, 0);
    const expiring = await adminGet('/companies?planState=expiring');
    assert.equal(expiring.body.items.some((item) => Number(item.id) === Number(second.companyId)), true, '试用中的企业算 7 天内到期');
    assert.equal(expiring.body.items.some((item) => Number(item.id) === Number(companyId)), false);

    const members = await adminGet(`/companies/${companyId}/overview?kind=members`);
    assert.equal(members.status, 200);
    assert.deepEqual(members.body.items.map((item) => item.role), ['owner', 'admin', 'member']);
    assert.equal(Number(members.body.total), 3);
    const products = await adminGet(`/companies/${companyId}/overview?kind=products`);
    assert.equal(Number(products.body.total), 1);
    assert.equal(products.body.items[0].status, 'published');
    assert.equal((await adminGet(`/companies/${companyId}/overview?kind=bogus`)).status, 400);
    assert.equal((await adminGet('/companies/99999999/overview?kind=members')).status, 404);

    assert.equal((await adminSend('PUT', `/companies/${second.companyId}/status`, { action: 'noop' })).status, 400);
    assert.equal((await adminSend('PUT', `/companies/${second.companyId}/status`, { action: 'ban' })).status, 400);
    assert.equal((await adminSend('PUT', '/companies/99999999/status', { action: 'ban', reason: 'x' })).status, 404);
    const banned = await adminSend('PUT', `/companies/${second.companyId}/status`, { action: 'ban', reason: '资料造假' });
    assert.equal(banned.status, 200);
    const blocked = await app.request('GET', `/api/companies/${second.companyId}/agreement`, { token: second.owner.token });
    assert.equal(blocked.status, 403);
    assert.match(blocked.body.message, /封禁/);
    assert.equal((await adminGet('/companies?status=banned')).body.items[0].ban_reason, '资料造假');
    assert.equal((await adminSend('PUT', `/companies/${second.companyId}/status`, { action: 'unban' })).status, 200);
    assert.equal((await app.request('GET', `/api/companies/${second.companyId}/agreement`, { token: second.owner.token })).status, 200);

    assert.equal((await adminSend('PUT', `/companies/${second.companyId}/plan`, { planCode: 'vip' })).status, 400);
    assert.equal((await adminSend('PUT', `/companies/${second.companyId}/plan`, { planCode: 'yearly' })).status, 400, '限时套餐必须给到期时间');
    assert.equal((await adminSend('PUT', `/companies/${second.companyId}/plan`, { planCode: 'yearly', planExpiresAt: '2030-13-01' })).status, 400);
    assert.equal((await adminSend('PUT', '/companies/99999999/plan', { planCode: 'yearly', planExpiresAt: '2030-06-30' })).status, 404);
    const lifetime = await adminSend('PUT', `/companies/${second.companyId}/plan`, { planCode: 'lifetime_free' });
    assert.equal(lifetime.status, 200, JSON.stringify(lifetime.body));
    assert.equal(lifetime.body.planExpiresAt, null, '永久免费不设到期时间');
    assert.equal(lifetime.body.premiumExpiresAt, null);
    assert.equal(lifetime.body.syncedCompanies, 0);
    assert.match(lifetime.body.message, /永久免费 SVIP/);
    assert.match(lifetime.body.message, /高级功能已关闭/);
    const yearly = await adminSend('PUT', `/companies/${second.companyId}/plan`, { planCode: 'yearly', planExpiresAt: '2030-06-30', premiumExpiresAt: '2031-01-01' });
    assert.equal(yearly.status, 200);
    assert.equal(yearly.body.planExpiresAt, '2030-06-30 23:59:59');
    assert.equal(yearly.body.premiumExpiresAt, '2031-01-01 23:59:59');
    assert.match(yearly.body.message, /高级功能已开通/);
    const stored = (await app.sql('SELECT plan_code,plan_expires_at,premium_expires_at FROM companies WHERE id=?', [second.companyId]))[0];
    assert.equal(stored.plan_code, 'yearly');
    assert.equal(String(stored.plan_expires_at).startsWith('2030-06-30'), true);
    assert.equal((await adminSend('PUT', `/companies/${second.companyId}/plan`, { planCode: 'monthly', planExpiresAt: '2030-06-30', premiumExpiresAt: '不是日期' })).status, 400);

    // 对公账户公开：开启后仅企业创建人能看到账户
    assert.equal((await adminSend('PUT', '/companies/99999999/bank-account', { show: true })).status, 404);
    assert.equal((await app.request('GET', '/api/companies', { token: owner.token })).body.find((item) => Number(item.id) === Number(companyId)).bankAccount, null, '默认不公开');
    const shown = await adminSend('PUT', `/companies/${companyId}/bank-account`, { show: '1' });
    assert.equal(shown.body.showBankAccount, true, '字符串 1 也视为开启');
    const companyList = await app.request('GET', '/api/companies', { token: owner.token });
    const ownerView = companyList.body.find((item) => Number(item.id) === Number(companyId));
    assert.equal(typeof ownerView.bankAccount.accountNumber, 'string');
    assert.equal((await app.request('GET', '/api/companies', { token: admin.token })).body.find((item) => Number(item.id) === Number(companyId)).bankAccount, null, '管理员看不到');
    const meView = await app.request('GET', '/api/auth/me', { token: owner.token });
    assert.equal(meView.body.companies[0].bankAccount.accountNumber, ownerView.bankAccount.accountNumber, '/me 与企业列表一致');
    assert.equal((await adminSend('PUT', `/companies/${companyId}/bank-account`, { show: false })).body.showBankAccount, false);
    assert.equal((await app.request('GET', '/api/companies', { token: owner.token })).body.find((item) => Number(item.id) === Number(companyId)).bankAccount, null);
  });

  await t.test('套餐共享组：加入即同步、改套餐同步到全组、换主公司、退出', async () => {
    assert.deepEqual((await adminGet(`/companies/${second.companyId}/plan-group`)).body, { group: null });
    assert.equal((await adminGet('/companies/99999999/plan-group')).status, 404);
    const candidates = await adminGet(`/companies/${companyId}/plan-group/candidates`);
    assert.equal(candidates.body.items.some((item) => item.id === Number(second.companyId)), true);
    assert.equal(candidates.body.items.some((item) => item.id === Number(companyId)), false, '候选不含自己');
    const narrowed = await adminGet(`/companies/${companyId}/plan-group/candidates?keyword=${encodeURIComponent('不存在的公司名')}`);
    assert.equal(narrowed.body.items.length, 0);

    assert.equal((await adminSend('POST', `/companies/${second.companyId}/plan-group`, { primaryCompanyId: 0 })).status, 400);
    assert.equal((await adminSend('POST', `/companies/${second.companyId}/plan-group`, { primaryCompanyId: second.companyId })).status, 400, '不能与本公司共享');
    assert.equal((await adminSend('POST', `/companies/${second.companyId}/plan-group`, { primaryCompanyId: 99999999 })).status, 404);
    const joined = await adminSend('POST', `/companies/${second.companyId}/plan-group`, { primaryCompanyId: companyId });
    assert.equal(joined.status, 200, JSON.stringify(joined.body));
    const groupId = joined.body.groupId;
    assert.equal(joined.body.group.members.length, 2);
    assert.deepEqual(joined.body.group.members.map((item) => item.isPrimary), [true, false], '主公司排在首位');
    assert.equal((await app.sql('SELECT plan_code FROM companies WHERE id=?', [second.companyId]))[0].plan_code, 'yearly', '加入即与主公司同步');
    assert.equal((await app.request('GET', `/api/companies/${second.companyId}/agreement`, { token: second.owner.token })).body.planGroup.id, Number(groupId), '企业侧只读展示共享组');
    assert.match((await adminSend('POST', `/companies/${second.companyId}/plan-group`, { primaryCompanyId: companyId })).body.message, /已在其它套餐共享组/);

    const synced = await adminSend('PUT', `/companies/${companyId}/plan`, { planCode: 'three_year', planExpiresAt: '2033-01-01', premiumExpiresAt: '2033-01-01' });
    assert.equal(synced.body.syncedCompanies, 1, '主公司改套餐同步到组内其它公司');
    assert.match(synced.body.message, /已同步到共享组的其它 1 家公司/);
    const memberPlan = (await app.sql('SELECT plan_code,plan_expires_at,premium_expires_at FROM companies WHERE id=?', [second.companyId]))[0];
    assert.equal(memberPlan.plan_code, 'three_year');
    assert.equal(String(memberPlan.premium_expires_at).startsWith('2033-01-01'), true);
    const group = (await adminGet(`/companies/${second.companyId}/plan-group`)).body.group;
    assert.equal(group.members.length, 2);
    assert.ok(group.members.every((item) => item.planCode === 'three_year'));

    assert.equal((await adminSend('PUT', `/plan-groups/${groupId}/primary`, { companyId: 0 })).status, 400);
    assert.equal((await adminSend('PUT', '/plan-groups/99999999/primary', { companyId: second.companyId })).status, 404);
    const outsider = await insertUser(app, { email: uniqueEmail('grp-owner') });
    const outsiderToken = await tokenOf(app, outsider);
    const third = await createCompany(app, outsiderToken);
    assert.equal((await adminSend('PUT', `/plan-groups/${groupId}/primary`, { companyId: third.body.id })).status, 400, '不在组里的公司不能设为主公司');
    const primary = await adminSend('PUT', `/plan-groups/${groupId}/primary`, { companyId: second.companyId });
    assert.equal(primary.status, 200);
    assert.equal(primary.body.group.primaryCompanyId, Number(second.companyId));
    assert.equal(primary.body.group.members.find((item) => item.id === Number(second.companyId)).isPrimary, true);

    // 封禁企业不能加入共享组
    await adminSend('PUT', `/companies/${third.body.id}/status`, { action: 'ban', reason: 'x' });
    assert.equal((await adminSend('POST', `/companies/${third.body.id}/plan-group`, { primaryCompanyId: companyId })).status, 400);
    await adminSend('PUT', `/companies/${third.body.id}/status`, { action: 'unban' });

    const left = await adminSend('DELETE', `/companies/${companyId}/plan-group`);
    assert.equal(left.status, 200, JSON.stringify(left.body));
    assert.equal(left.body.remaining.length, 1);
    assert.equal(left.body.remaining[0].id, Number(second.companyId));
    assert.equal(left.body.remaining[0].isPrimary, true);
    assert.equal((await app.sql('SELECT plan_code FROM companies WHERE id=?', [companyId]))[0].plan_code, 'three_year', '退出后保留当前套餐');
    assert.equal((await adminGet(`/companies/${companyId}/plan-group`)).body.group, null);
    assert.equal((await adminSend('DELETE', `/companies/${companyId}/plan-group`)).status, 400, '没有加入共享组时不能退出');
    const afterPrimary = await adminSend('PUT', `/companies/${second.companyId}/plan`, { planCode: 'yearly', planExpiresAt: '2031-01-01' });
    assert.equal(afterPrimary.body.syncedCompanies, 0);
    assert.equal((await adminSend('DELETE', `/companies/${second.companyId}/plan-group`)).body.remaining.length, 0);
    assert.equal((await app.sql('SELECT COUNT(*) AS total FROM company_plan_groups'))[0].total, 0, '最后一家退出时组随之删除');
  });

  await t.test('产品治理：全平台列表、二维码、预览、强制下线', async () => {
    const product = (await app.request('GET', '/api/products', ctx)).body.items[0];
    const draft = await createProduct(app, { ...ctx, productName: '草稿产品', model: `DRAFT-${Date.now()}`, asDraft: true });
    assert.equal((await app.sql('SELECT status FROM products WHERE id=?', [draft.id]))[0].status, 'draft');

    const list = await adminGet('/products');
    assert.equal(list.status, 200);
    const row = list.body.items.find((item) => Number(item.id) === Number(product.id));
    assert.equal(row.status, 'published');
    assert.equal(row.companyName.length > 0, true);
    assert.equal(row.traceToken.length > 0, true, '取最近一条追溯链接');
    assert.equal(row.traceUrl, `https://trace.example.test/trace/${row.traceToken}`);
    assert.equal(Number(row.totalViews), 0, "访问量列");
    assert.equal((await adminGet(`/products?keyword=${encodeURIComponent('DRAFT')}`)).body.items.some((item) => Number(item.id) === Number(draft.id)), true);
    assert.equal((await adminGet('/products?status=draft')).body.items.some((item) => Number(item.id) === Number(draft.id)), true);
    assert.equal((await adminGet('/products?status=published')).body.items.some((item) => Number(item.id) === Number(draft.id)), false);
    assert.equal((await adminGet(`/products?keyword=${encodeURIComponent(row.companyName.slice(0, 4))}`)).body.total >= 1, true);

    const qrcode = await adminGet(`/products/${product.id}/qrcode`);
    assert.equal(qrcode.status, 200);
    assert.match(qrcode.body.dataUrl, /^data:image\/png;base64,/, '图片内容按二维码编码');
    assert.equal(qrcode.body.url, row.traceUrl);
    assert.equal((await adminGet(`/products/${draft.id}/qrcode`)).status, 404, '没有公开链接的草稿没有二维码');
    const preview = await adminGet(`/products/${product.id}/preview`);
    assert.equal(preview.status, 200, JSON.stringify(preview.body));
    assert.equal(Number(preview.body.product.id), Number(product.id));
    const draftPreview = await adminGet(`/products/${draft.id}/preview`);
    assert.equal(draftPreview.status, 200, '管理员可预览未发布产品');
    assert.equal((await adminGet('/products/99999999/preview')).status, 404);

    assert.equal((await adminSend('PUT', `/products/${product.id}/offline`, {})).status, 400);
    assert.equal((await adminSend('PUT', `/products/${draft.id}/offline`, { reason: 'x' })).status, 400, '仅已发布产品可强制下线');
    const offline = await adminSend('PUT', `/products/${product.id}/offline`, { reason: '资料不实' });
    assert.equal(offline.status, 200);
    const stored = (await app.sql('SELECT status,review_status,published_at,offline_by,offline_reason FROM products WHERE id=?', [product.id]))[0];
    assert.equal(stored.status, 'draft');
    assert.equal(stored.review_status, 'unreviewed');
    assert.equal(stored.published_at, null);
    assert.equal(Number(stored.offline_by), Number(root.id));
    assert.equal(stored.offline_reason, '资料不实');
    assert.equal((await adminSend('PUT', `/products/${product.id}/offline`, { reason: 'x' })).status, 400, '已下线的产品不能再次下线');
    assert.equal(Number((await adminGet('/overview')).body.products.offline), 1);
  });
});
