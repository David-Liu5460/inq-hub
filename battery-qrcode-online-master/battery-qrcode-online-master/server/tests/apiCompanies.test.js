/**
 * 企业模块接口：邀请加入、名称查重、企业列表与资料、套餐与协议、付费凭证、欧盟授权代表、目录与风格、
 * 安全与合规配置、线索接收账号、分享密码、线索列表、成员管理、AI 访问令牌、创建人转移。
 * 重点验证三类容易出线上事故的地方：仅创建人可见的价格与付费入口、权限不足时的 403、以及企业间的数据隔离。
 * 企业域名的两个接口在 apiTraces.test.js 里验证（需要模拟域名转发）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { addMember, insertUser, loginUser, setupApi, uniqueEmail } from './helpers/apiServer.js';
import { DEFAULT_PLAIN_ACCENT, DEFAULT_PLAIN_STYLE, DEFAULT_TRACE_THEME } from '../../shared/traceThemes.js';

const PREMIUM = '2099-12-31 00:00:00';
const SIGNATURE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const base = (companyId) => `/api/companies/${companyId}`;

test('企业模块接口', async (t) => {
  const app = await setupApi(t);
  if (!app) return;
  // 普通企业（试用、未加购）：owner / admin / member（无任何权限）
  const { companyId, owner, admin, member } = await app.createWorkspace();
  const ctx = (token) => ({ token, companyId });
  const sqlValue = async (column) => (await app.sql(`SELECT ${column} AS v FROM companies WHERE id=?`, [companyId]))[0].v;

  await t.test('邀请：发送、查询状态、接受、一次性与过期', async () => {
    const invitee = await insertUser(app, { email: uniqueEmail('invitee') });
    invitee.token = await tokenOf(app, invitee);
    // 无「成员管理」权限的成员不能发邀请；邮箱格式不对直接 400
    assert.equal((await app.request('POST', `${base(companyId)}/invitations`, { ...ctx(member.token), body: { email: invitee.email } })).status, 403);
    assert.equal((await app.request('POST', `${base(companyId)}/invitations`, { ...ctx(admin.token), body: { email: 'not-an-email' } })).status, 400);
    assert.equal((await app.request('POST', `${base(companyId)}/invitations`, { ...ctx(admin.token), body: { email: member.email } })).status, 409, '已是成员的邮箱不能重复邀请');

    const sent = await app.request('POST', `${base(companyId)}/invitations`, { ...ctx(admin.token), body: { email: invitee.email } });
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    assert.ok(sent.body.token);
    assert.equal(sent.body.link, `https://trace.example.test/invite/${sent.body.token}`);
    assert.equal(sent.body.registered, true, '被邀请的邮箱已注册');
    const notified = await app.sql('SELECT type FROM notifications WHERE user_id=?', [invitee.id]);
    assert.equal(notified.length, 1, '已注册账号会收到站内通知');

    // 查询邀请状态是公开接口：未登录也能看，用于邀请落地页
    const pending = await app.request('GET', `/api/companies/invitations/${sent.body.token}`);
    assert.equal(pending.status, 200);
    assert.equal(pending.body.status, 'pending');
    assert.equal(pending.body.companyName.length > 0, true);
    assert.equal(pending.body.registered, true);
    assert.equal((await app.request('GET', '/api/companies/invitations/no-such-token')).status, 404);

    // 邀请仅限被邀请的账号使用；接受后成为成员，邀请链接只能用一次
    const wrongUser = await app.request('POST', `/api/companies/invitations/${sent.body.token}/accept`, { token: member.token, body: {} });
    assert.equal(wrongUser.status, 403);
    assert.match(wrongUser.body.message, /仅限/);
    const accepted = await app.request('POST', `/api/companies/invitations/${sent.body.token}/accept`, { token: invitee.token, body: {} });
    assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
    assert.equal(Number(accepted.body.companyId), Number(companyId));
    const joined = await app.sql("SELECT role FROM memberships WHERE company_id=? AND user_id=?", [companyId, invitee.id]);
    assert.equal(joined[0].role, 'member');
    const after = await app.request('GET', `/api/companies/invitations/${sent.body.token}`);
    assert.equal(after.body.status, 'accepted');
    assert.equal(after.body.acceptedBy.length > 0, true);
    const again = await app.request('POST', `/api/companies/invitations/${sent.body.token}/accept`, { token: invitee.token, body: {} });
    assert.equal(again.status, 409);

    // 过期的邀请：查询返回 expired，接受返回 410
    await app.sql("INSERT INTO invitations(company_id,inviter_id,email,token,expires_at) VALUES(?,?,?,'expired-token-000',DATE_SUB(NOW(),INTERVAL 1 DAY))",
      [companyId, owner.id, uniqueEmail('expired')]);
    const expired = await app.request('GET', '/api/companies/invitations/expired-token-000');
    assert.equal(expired.body.status, 'expired');
    const expiredUser = await insertUser(app, { email: expired.body.email });
    const late = await app.request('POST', '/api/companies/invitations/expired-token-000/accept', { token: await tokenOf(app, expiredUser), body: {} });
    assert.equal(late.status, 410);
  });

  await t.test('名称查重与企业列表：创建人信息打码、敏感字段不下发', async () => {
    const name = (await app.sql('SELECT name FROM companies WHERE id=?', [companyId]))[0].name;
    const outsider = await insertUser(app, { email: uniqueEmail('outsider') });
    const outsiderToken = await tokenOf(app, outsider);
    const hit = await app.request('GET', `/api/companies/check-name?name=${encodeURIComponent(name)}`, { token: outsiderToken });
    assert.equal(hit.status, 200);
    assert.equal(hit.body.exists, true);
    assert.equal(hit.body.company.id, Number(companyId));
    assert.equal(hit.body.isSelfCreated, false);
    assert.match(hit.body.creator.email, /\*/, '创建人邮箱必须打码');
    assert.equal(typeof hit.body.creator.name, 'string');
    const self = await app.request('GET', `/api/companies/check-name?name=${encodeURIComponent(name)}`, { token: owner.token });
    assert.equal(self.body.isSelfCreated, true);
    const miss = await app.request('GET', `/api/companies/check-name?name=${encodeURIComponent('不存在的企业' + Date.now())}`, { token: outsiderToken });
    assert.equal(miss.body.exists, false);
    assert.equal((await app.request('GET', '/api/companies/check-name', { token: outsiderToken })).body.exists, false, '不带名称视为不存在');

    // 前端查重可被绕过：服务端对同名企业兜底 409
    const duplicated = await app.request('POST', '/api/companies', { token: outsiderToken, body: { name } });
    assert.equal((await app.request('POST', '/api/companies', { token: outsiderToken, body: { name: '   ' } })).status, 400, '纯空白名称等同于未填写');
    const tooLong = await app.request('POST', '/api/companies', { token: outsiderToken, body: { name: '长'.repeat(191) } });
    assert.equal(tooLong.status, 400, '超过列宽的名称要给出提示，而不是数据库报错');
    assert.match(tooLong.body.message, /190/);
    assert.equal(duplicated.status, 409);
    assert.equal(duplicated.body.details.duplicateCompany.isSelfCreated, false);
    assert.match(duplicated.body.message, /已存在/);

    const list = await app.request('GET', '/api/companies', { token: owner.token });
    assert.equal(list.status, 200);
    const row = list.body.find((item) => Number(item.id) === Number(companyId));
    assert.ok(row);
    assert.equal(row.role, 'owner');
    assert.equal(row.plan_code, 'trial', '列表返回企业表原始列');
    assert.deepEqual(row.permissions, ['edit', 'delete', 'publish', 'profile', 'leads', 'members', 'api_tokens'], '创建人默认拥有全部权限');
    assert.equal(row.sharePasswordSet, false);
    assert.equal(row.customDomain, null);
    assert.equal(row.customDomainVerified, false);
    assert.equal(row.bankAccount, null, '未开启对公账户公开时不下发');
    assert.equal('share_password_hash' in row, false, '分享密码哈希不能下发');
    assert.equal('custom_domain_token' in row, false, '域名验证令牌不能下发');
    assert.equal((await app.request('GET', '/api/companies', { token: member.token })).body.find((item) => Number(item.id) === Number(companyId)).role, 'member');
  });

  await t.test('套餐与协议：价格与签署仅创建人可见', async () => {
    const own = await app.request('GET', `${base(companyId)}/agreement`, ctx(owner.token));
    assert.equal(own.status, 200, JSON.stringify(own.body));
    assert.equal(own.body.plan.code, 'trial');
    assert.equal(own.body.plan.name, '免费试用');
    assert.equal(own.body.plan.price, 0);
    assert.equal(own.body.plan.active, true);
    assert.equal(own.body.plan.purchased, false, '试用套餐不算已购买');
    assert.equal(own.body.premium.active, false);
    assert.deepEqual(own.body.plans.map((item) => item.code), ['monthly', 'yearly', 'three_year', 'five_year']);
    assert.equal(own.body.plans.find((item) => item.code === 'yearly').price, 4000);
    assert.equal(own.body.planGroup, null);
    assert.equal(own.body.canSign, true);
    assert.equal(own.body.canViewPrice, true);
    assert.deepEqual(own.body.agreements, []);
    assert.equal(own.body.latest, null);

    for (const viewer of [admin, member]) {
      const masked = await app.request('GET', `${base(companyId)}/agreement`, ctx(viewer.token));
      assert.equal(masked.status, 200);
      assert.equal(masked.body.plan.code, 'trial', '套餐名与状态保留');
      assert.equal('price' in masked.body.plan, false, '非创建人看不到价格');
      assert.equal('unit' in masked.body.plan, false);
      assert.equal(masked.body.canSign, false);
      assert.equal(masked.body.canViewPrice, false);
      assert.deepEqual(masked.body.plans, []);
    }

    // 路径里的企业 id 优先于请求头：非本企业成员访问即 403
    const outsider = await insertUser(app, { email: uniqueEmail('stranger') });
    assert.equal((await app.request('GET', `${base(companyId)}/agreement`, { token: await tokenOf(app, outsider) })).status, 403);
  });

  await t.test('付费凭证：仅创建人提交，金额与截图校验', async () => {
    assert.equal((await app.request('GET', `${base(companyId)}/payment-proofs`, ctx(admin.token))).status, 403);
    assert.equal((await app.request('POST', `${base(companyId)}/payment-proofs`, { ...ctx(admin.token), body: {} })).status, 403);
    assert.equal((await app.request('GET', `${base(companyId)}/payment-proofs`, ctx(owner.token))).body.items.length, 0);

    const bad = [
      [{ planCode: 'trial', amount: 1, screenshots: ['/uploads/a.png'] }, /付费套餐/],
      [{ planCode: 'yearly', amount: '12.345', screenshots: ['/uploads/a.png'] }, /实付金额/],
      [{ planCode: 'yearly', amount: 0, screenshots: ['/uploads/a.png'] }, /实付金额/],
      [{ planCode: 'yearly', amount: 4000, screenshots: [] }, /付费截图/],
      [{ planCode: 'yearly', amount: 4000, screenshots: ['javascript:alert(1)'] }, /付费截图/],
    ];
    for (const [body, pattern] of bad) {
      const response = await app.request('POST', `${base(companyId)}/payment-proofs`, { ...ctx(owner.token), body });
      assert.equal(response.status, 400, JSON.stringify(body));
      assert.match(response.body.message, pattern);
    }
    const created = await app.request('POST', `${base(companyId)}/payment-proofs`, {
      ...ctx(owner.token), body: { planCode: 'yearly', amount: 3800.5, screenshots: ['/uploads/proof-1.png', { url: '/uploads/proof-2.png' }], note: '  年付优惠  ' },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.equal(created.body.proof.status, 'pending');
    assert.equal(created.body.proof.planName, '包年会员');
    assert.equal(created.body.proof.amount, 3800.5);
    assert.equal(created.body.proof.note, '年付优惠');
    const listed = await app.request('GET', `${base(companyId)}/payment-proofs`, ctx(owner.token));
    assert.equal(listed.body.items.length, 1);
    assert.equal(listed.body.items[0].listPrice, 4000, '带上套餐定价供审核时对比');
    assert.deepEqual(listed.body.items[0].screenshots, ['/uploads/proof-1.png', '/uploads/proof-2.png']);
  });

  await t.test('在线签署协议：选套餐或自定义，正文由服务端生成快照', async () => {
    assert.equal((await app.request('POST', `${base(companyId)}/agreement`, { ...ctx(admin.token), body: { signerName: '管理员', planCode: 'yearly' } })).status, 403);
    const missingName = await app.request('POST', `${base(companyId)}/agreement`, { ...ctx(owner.token), body: { planCode: 'yearly', signature: SIGNATURE } });
    assert.equal(missingName.status, 400);
    assert.match(missingName.body.message, /签署人姓名/);
    const noPlan = await app.request('POST', `${base(companyId)}/agreement`, { ...ctx(owner.token), body: { signerName: '张三', signature: SIGNATURE } });
    assert.equal(noPlan.status, 400, '未购买套餐时必须先选套餐');
    assert.match(noPlan.body.message, /选择要购买的套餐/);
    const badSignature = await app.request('POST', `${base(companyId)}/agreement`, { ...ctx(owner.token), body: { signerName: '张三', planCode: 'yearly', signature: 'https://evil.example/sign.png' } });
    assert.equal(badSignature.status, 400);
    assert.match(badSignature.body.message, /电子签名/);
    const badCustom = await app.request('POST', `${base(companyId)}/agreement`, { ...ctx(owner.token), body: { signerName: '张三', planCode: 'custom', custom: { price: 1000, durationValue: '6', durationUnit: '光年' } } });
    assert.equal(badCustom.status, 400);
    assert.match(badCustom.body.message, /自定义套餐/);

    const custom = await app.request('POST', `${base(companyId)}/agreement`, {
      ...ctx(owner.token), body: { signerName: '张三', planCode: 'custom', custom: { price: 1234.5, durationValue: 6, durationUnit: '个月' }, signature: SIGNATURE },
    });
    assert.equal(custom.status, 201, JSON.stringify(custom.body));
    assert.equal(custom.body.reviewStatus, 'pending', '新签协议先进入后台审核');
    assert.match(custom.body.agreementNo, new RegExp(`^SA${companyId}-CUSTOM-\\d{8}-01$`));
    assert.match(custom.body.html, /「定制」套餐/, '正文按所选套餐生成，签署人姓名只记在签署记录里、不打印在正文');
    assert.match(custom.body.html, /1,234\.5 元/);
    assert.equal((await app.request('GET', `${base(companyId)}/agreement/${custom.body.id}`, ctx(owner.token))).body.signerName, '张三');
    assert.equal(custom.body.html.includes(SIGNATURE), true, '签名图片嵌入正文快照');
    const yearly = await app.request('POST', `${base(companyId)}/agreement`, { ...ctx(owner.token), body: { signerName: '李四', planCode: 'yearly', signature: SIGNATURE } });
    assert.equal(yearly.status, 201, JSON.stringify(yearly.body));
    assert.match(yearly.body.agreementNo, /-YEARLY-\d{8}-01$/);

    const detail = await app.request('GET', `${base(companyId)}/agreement/${yearly.body.id}`, ctx(owner.token));
    assert.equal(detail.status, 200);
    assert.equal(detail.body.planCode, 'yearly');
    assert.equal(detail.body.signerName, '李四');
    assert.equal(detail.body.reviewStatus, 'pending', '未审核时企业只能看未盖章正文');
    assert.equal(detail.body.html.includes('class="ag-seal"'), false, '待审核正文不能带电子章');
    assert.match(detail.body.html, /4,000 元/, "正文含套餐金额");
    assert.equal((await app.request('GET', `${base(companyId)}/agreement/${yearly.body.id}`, ctx(admin.token))).status, 403, '正文含金额，仅创建人可读');
    assert.equal((await app.request('GET', `${base(companyId)}/agreement/99999999`, ctx(owner.token))).status, 404);

    const overview = await app.request('GET', `${base(companyId)}/agreement`, ctx(owner.token));
    assert.equal(overview.body.agreements.length, 2);
    assert.equal(overview.body.agreements[0].id, yearly.body.id, '按签署时间倒序');
    assert.equal(overview.body.agreements[0].reviewStatus, 'pending');
    assert.equal(overview.body.latest.html, detail.body.html, '最新一份协议带正文');
    const masked = await app.request('GET', `${base(companyId)}/agreement`, ctx(member.token));
    assert.equal(masked.body.latest, null, '非创建人拿不到协议正文');
  });

  await t.test('企业资料：字段校验、网站地址与 Logo 限制、水印开关', async () => {
    const name = await sqlValue('name');
    assert.equal((await app.request('PUT', base(companyId), { ...ctx(member.token), body: { name: '改名' } })).status, 403);
    assert.equal((await app.request('PUT', base(companyId), { ...ctx(admin.token), body: { name: '  ' } })).status, 400, '纯空白名称不能存成企业名');
    assert.equal(await sqlValue('name'), name, '校验失败时不能改动原有名称');
    const tooLong = await app.request('PUT', base(companyId), { ...ctx(admin.token), body: { name: '长'.repeat(191) } });
    assert.equal(tooLong.status, 400, '超过列宽的名称要给出提示，而不是数据库报错');
    assert.match(tooLong.body.message, /190/);
    const badSite = await app.request('PUT', base(companyId), { ...ctx(admin.token), body: { name: '接口测试企业', website: 'javascript:alert(1)' } });
    assert.equal(badSite.status, 400);
    const badLogo = await app.request('PUT', base(companyId), { ...ctx(admin.token), body: { logoUrl: 'https://evil.example/logo.png' } });
    assert.equal(badLogo.status, 400);
    assert.match(badLogo.body.message, /本平台上传/);

    const saved = await app.request('PUT', base(companyId), {
      ...ctx(admin.token), body: {
        name: '接口测试企业（深圳）', nameEn: 'API Test Co.', brand: '测试品牌', creditCode: '91440300MATEST0001',
        address: '深圳市宝安区测试路 1 号', addressEn: '1 Test Road, Bao\'an', postalCode: '518101', phone: '0755-12345678',
        contactPerson: '王五', contactPersonEn: 'Wang Wu', email: 'contact@example.com', website: 'example.com',
        logoUrl: '/uploads/logo.png', theme: 'tech', themeConfig: { accent: 'unknown-accent', style: 'unknown-style' },
        watermarkEnabled: true, watermarkText: '内部资料',
      },
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const row = (await app.sql('SELECT * FROM companies WHERE id=?', [companyId]))[0];
    assert.equal(row.website, 'https://example.com', '缺失协议头时自动补 https://');
    assert.equal(row.logo_url, '/uploads/logo.png');
    assert.equal(row.theme, 'tech');
    // 未知的配色 / 版式回落到默认值，不把任意字符串写进库
    assert.deepEqual(row.theme_config, { accent: DEFAULT_PLAIN_ACCENT, style: DEFAULT_PLAIN_STYLE });
    assert.equal(row.watermark_enabled, 1);
    assert.equal(row.watermark_text, '内部资料');
    assert.equal(row.contact_person_en, 'Wang Wu');
    const listed = (await app.request('GET', '/api/companies', { token: owner.token })).body.find((item) => Number(item.id) === Number(companyId));
    assert.equal(listed.name_en, 'API Test Co.');
    assert.equal(listed.website, 'https://example.com');
  });

  await t.test('欧盟授权代表、企业目录、默认风格', async () => {
    assert.equal((await app.request('GET', `${base(companyId)}/eu-representative`, ctx(member.token))).status, 403);
    const empty = await app.request('GET', `${base(companyId)}/eu-representative`, ctx(owner.token));
    assert.deepEqual(Object.values(empty.body).filter(Boolean), [], '初始为空');
    assert.equal((await app.request('PUT', `${base(companyId)}/eu-representative`, { ...ctx(owner.token), body: { euRepEmail: 'not-an-email' } })).status, 400);
    const saved = await app.request('PUT', `${base(companyId)}/eu-representative`, {
      ...ctx(owner.token), body: { euRepName: 'EU Rep GmbH', euRepAddress: 'Berlin, Germany', euRepContact: 'Anna', euRepPhone: '+49 30 123456', euRepEmail: 'rep@example.eu' },
    });
    assert.equal(saved.status, 200);
    const read = await app.request('GET', `${base(companyId)}/eu-representative`, ctx(admin.token));
    assert.deepEqual(read.body, { euRepName: 'EU Rep GmbH', euRepAddress: 'Berlin, Germany', euRepContact: 'Anna', euRepPhone: '+49 30 123456', euRepEmail: 'rep@example.eu' });
    assert.equal(await sqlValue('contact_person'), '王五', '保存授权代表不触碰企业其它资料');
    const cleared = await app.request('PUT', `${base(companyId)}/eu-representative`, { ...ctx(owner.token), body: {} });
    assert.equal(cleared.status, 200, JSON.stringify(cleared.body));
    assert.equal(await sqlValue('eu_rep_name'), null, '全部留空即表示没有授权代表');

    assert.equal((await app.request('PUT', `${base(companyId)}/directory`, { ...ctx(member.token), body: { directoryListed: true } })).status, 403);
    const listedOn = await app.request('PUT', `${base(companyId)}/directory`, { ...ctx(admin.token), body: { directoryListed: true } });
    assert.equal(listedOn.body.directoryListed, true);
    assert.ok(await sqlValue('directory_listed_at'));
    const listedOff = await app.request('PUT', `${base(companyId)}/directory`, { ...ctx(admin.token), body: { directoryListed: false } });
    assert.equal(listedOff.body.directoryListed, false);
    assert.equal(await sqlValue('directory_listed_at'), null);

    assert.equal((await app.request('PUT', `${base(companyId)}/theme`, { ...ctx(member.token), body: { theme: 'tech' } })).status, 403);
    const theme = await app.request('PUT', `${base(companyId)}/theme`, { ...ctx(admin.token), body: { theme: 'minimal', themeConfig: { accent: 'nope', style: 'nope' } } });
    assert.equal(theme.status, 200);
    assert.equal(theme.body.theme, 'minimal');
    // JSON 列由驱动直接解析成对象
    const stored = await sqlValue('theme_config');
    assert.equal(typeof stored, 'object', JSON.stringify(stored));
    assert.deepEqual(theme.body.themeConfig, stored);
    assert.deepEqual(Object.keys(stored).sort(), ['accent', 'style']);
    assert.equal((await app.request('PUT', `${base(companyId)}/theme`, { ...ctx(admin.token), body: { theme: 'neon' } })).body.theme, DEFAULT_TRACE_THEME, '未知主题回落到默认');
  });

  await t.test('安全与合规配置：乐观锁、保存与一键翻译', async () => {
    assert.equal((await app.request('GET', `${base(companyId)}/compliance`, ctx(member.token))).status, 403);
    const editor = await addMember(app, companyId, await insertUser(app, { email: uniqueEmail('editor') }), 'member', ['edit']);
    const current = await app.request('GET', `${base(companyId)}/compliance`, ctx(editor.token));
    assert.equal(current.status, 200, JSON.stringify(current.body));
    assert.equal(current.body.exists, true, '新企业自带一份预置内容');
    assert.equal(current.body.lockVersion, 1);
    for (const field of ['safetyWarnings', 'wasteManagement', 'environmentalImpact', 'carbonFootprintNote', 'complianceStatement']) {
      assert.equal(field in current.body.fields, true, `缺少板块 ${field}`);
    }
    assert.equal(current.body.translatableContent, true);

    const stale = await app.request('PUT', `${base(companyId)}/compliance`, { ...ctx(editor.token), body: { wasteManagement: 'x', lockVersion: 99 } });
    assert.equal(stale.status, 409);
    const nothing = await app.request('PUT', `${base(companyId)}/compliance`, { ...ctx(editor.token), body: { lockVersion: 1 } });
    assert.equal(nothing.status, 400);
    assert.match(nothing.body.message, /没有需要保存的内容/);

    const saved = await app.request('PUT', `${base(companyId)}/compliance`, {
      ...ctx(editor.token), body: { wasteManagement: { mode: 'html', html: '<p>废旧电池请交付有资质的回收点。</p>' }, lockVersion: 1 },
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(JSON.stringify(saved.body.fields.wasteManagement).includes('废旧电池请交付有资质的回收点。'), true);
    // 板块不是合法结构时拒绝保存，而不是把任意内容写进库
    assert.equal((await app.request('PUT', `${base(companyId)}/compliance`, { ...ctx(editor.token), body: { wasteManagement: '随便一段文字', lockVersion: 2 } })).status, 400);
    assert.equal(saved.body.lockVersion, 2);
    assert.equal(typeof saved.body.translationQueued, 'boolean');
    assert.equal((await app.request('GET', `${base(companyId)}/compliance`, ctx(owner.token))).body.lockVersion, 2);

    // 重复提交旧版本号会被拒绝，必须刷新页面
    assert.equal((await app.request('PUT', `${base(companyId)}/compliance`, { ...ctx(editor.token), body: { wasteManagement: { mode: 'html', html: '<p>y</p>' }, lockVersion: 1 } })).status, 409);
    const translate = await app.request('POST', `${base(companyId)}/compliance/translate`, ctx(owner.token));
    assert.equal(translate.status, 200, JSON.stringify(translate.body));
    assert.equal(typeof translate.body.queued, 'boolean');
    assert.equal(typeof translate.body.message, 'string');
  });

  await t.test('线索接收账号、分享密码、线索列表', async () => {
    assert.equal((await app.request('PUT', `${base(companyId)}/lead-recipient`, { ...ctx(member.token), body: { userId: admin.id } })).status, 403);
    const outsider = await insertUser(app, { email: uniqueEmail('not-member') });
    const bad = [
      [{ userId: 'abc' }, /有效的线索接收账号/],
      [{ userId: 0 }, /有效的线索接收账号/],
      [{ userId: 99999999 }, /本企业的有效成员/],
      [{ userId: outsider.id }, /本企业的有效成员/],
    ];
    for (const [body, pattern] of bad) {
      const response = await app.request('PUT', `${base(companyId)}/lead-recipient`, { ...ctx(admin.token), body });
      assert.equal(response.status, 400, JSON.stringify(body));
      assert.match(response.body.message, pattern);
    }
    const set = await app.request('PUT', `${base(companyId)}/lead-recipient`, { ...ctx(admin.token), body: { userId: member.id } });
    assert.equal(set.body.userId, member.id);
    assert.equal(Number(await sqlValue('lead_recipient_id')), Number(member.id));
    const cleared = await app.request('PUT', `${base(companyId)}/lead-recipient`, { ...ctx(admin.token), body: { userId: '' } });
    assert.equal(cleared.body.userId, null);
    assert.equal(await sqlValue('lead_recipient_id'), null);

    assert.equal((await app.request('PUT', `${base(companyId)}/share-password`, { ...ctx(member.token), body: { password: 'abcdef1' } })).status, 403);
    for (const password of ['12345', 'a'.repeat(33)]) {
      const response = await app.request('PUT', `${base(companyId)}/share-password`, { ...ctx(admin.token), body: { password } });
      assert.equal(response.status, 400, password);
      assert.match(response.body.message, /6-32 位/);
    }
    const passwordOn = await app.request('PUT', `${base(companyId)}/share-password`, { ...ctx(admin.token), body: { password: 'abcdef123' } });
    assert.equal(passwordOn.body.sharePasswordSet, true);
    const hash = await sqlValue('share_password_hash');
    assert.ok(hash && !hash.includes('abcdef123'), '库里只存哈希');
    const listed = (await app.request('GET', '/api/companies', { token: member.token })).body.find((item) => Number(item.id) === Number(companyId));
    assert.equal(listed.sharePasswordSet, true, '列表只告知是否已设置');
    const passwordOff = await app.request('PUT', `${base(companyId)}/share-password`, { ...ctx(admin.token), body: { password: '' } });
    assert.equal(passwordOff.body.sharePasswordSet, false);
    assert.equal(await sqlValue('share_password_hash'), null);

    assert.equal((await app.request('GET', `${base(companyId)}/leads`, ctx(member.token))).status, 403);
    await app.sql('INSERT INTO consultation_leads(company_id,name,email,phone,company_name,message,recipient_email) VALUES(?,?,?,?,?,?,?)',
      [companyId, '赵六', 'zhao@example.com', '13812345678', '赵氏电源', '想了解型号报价', owner.email]);
    const masked = await app.request('GET', `${base(companyId)}/leads`, ctx(owner.token));
    assert.equal(masked.status, 200);
    assert.equal(masked.body.total, 1);
    assert.equal(masked.body.items[0].name, '赵六');
    assert.equal(masked.body.contactVisible, false);
    assert.equal(masked.body.items[0].contactMasked, true);
    assert.notEqual(masked.body.items[0].email, 'zhao@example.com', '未加购时联系方式打码');
    assert.notEqual(masked.body.items[0].phone, '13812345678');
    const emptyPage = await app.request('GET', `${base(companyId)}/leads?page=2&pageSize=1`, ctx(owner.token));
    assert.equal(emptyPage.body.items.length, 0);
    assert.equal(emptyPage.body.total, 1);
  });

  await t.test('成员管理：权限、重置密码使旧登录态失效、移除成员', async () => {
    assert.equal((await app.request('GET', `${base(companyId)}/members`, ctx(member.token))).status, 403);
    const list = await app.request('GET', `${base(companyId)}/members`, ctx(admin.token));
    assert.equal(list.status, 200);
    assert.equal(list.body[0].role, 'owner', '创建人排在最前');
    // 每次都重新取：后面还会往企业里加人
    const memberIdOf = async (user) => (await app.request('GET', `${base(companyId)}/members`, ctx(admin.token))).body.find((item) => Number(item.userId) === Number(user.id)).id;
    const ownerMemberId = await memberIdOf(owner);
    const memberMemberId = await memberIdOf(member);

    const viewer = await addMember(app, companyId, await insertUser(app, { email: uniqueEmail('viewer') }), 'member', ['members']);
    const limited = await app.request('PUT', `${base(companyId)}/members/${memberMemberId}/permissions`, { ...ctx(member.token), body: { permissions: ['edit'] } });
    assert.equal(limited.status, 403);
    assert.equal((await app.request('PUT', `${base(companyId)}/members/${ownerMemberId}/permissions`, { ...ctx(admin.token), body: { permissions: ['edit'] } })).status, 400);
    assert.equal((await app.request('PUT', `${base(companyId)}/members/99999999/permissions`, { ...ctx(admin.token), body: { permissions: ['edit'] } })).status, 404);
    // 拥有「成员管理」权限的普通成员也能授权，但不在白名单里的权限名会被丢弃
    const granted = await app.request('PUT', `${base(companyId)}/members/${memberMemberId}/permissions`, { ...ctx(viewer.token), body: { permissions: ['edit', 'delete', 'root'] } });
    assert.equal(granted.status, 200);
    assert.deepEqual((await app.request('GET', `${base(companyId)}/members`, ctx(admin.token))).body.find((item) => Number(item.userId) === Number(member.id)).permissions, ['edit', 'delete']);
    const revoked = await app.request('PUT', `${base(companyId)}/members/${memberMemberId}/permissions`, { ...ctx(admin.token), body: { permissions: 'edit' } });
    assert.equal(revoked.status, 200);
    assert.deepEqual((await app.request('GET', `${base(companyId)}/members`, ctx(admin.token))).body.find((item) => Number(item.userId) === Number(member.id)).permissions, [], '非数组视为清空');

    const victim = await addMember(app, companyId, await insertUser(app, { email: uniqueEmail('victim') }), 'member');
    const victimMemberId = await memberIdOf(victim);
    assert.equal((await app.request('PUT', `${base(companyId)}/members/${victimMemberId}/password`, { ...ctx(member.token), body: { password: 'NewPass1234' } })).status, 403);
    assert.equal((await app.request('PUT', `${base(companyId)}/members/${victimMemberId}/password`, { ...ctx(admin.token), body: { password: 'short1' } })).status, 400);
    assert.equal((await app.request('PUT', `${base(companyId)}/members/99999999/password`, { ...ctx(admin.token), body: { password: 'NewPass1234' } })).status, 404);
    assert.equal((await app.request('GET', `${base(companyId)}/agreement`, ctx(victim.token))).status, 200, '重置前旧登录态可用');
    // 令牌签发时间（iat）与失效时间都是整秒：重置与登录落在同一秒内无法区分先后，这里等到下一秒再重置
    await new Promise((resolve) => setTimeout(resolve, 1100));
    const reset = await app.request('PUT', `${base(companyId)}/members/${victimMemberId}/password`, { ...ctx(admin.token), body: { password: 'NewPass1234' } });
    assert.equal(reset.status, 200);
    const staleToken = await app.request('GET', `${base(companyId)}/agreement`, ctx(victim.token));
    assert.equal(staleToken.status, 401, '重置后旧登录态全部失效');
    assert.equal((await loginUser(app, victim.email, 'NewPass1234')).status, 200);
    assert.equal((await loginUser(app, victim.email, victim.password)).status, 401, '旧密码不能再登录');

    assert.equal((await app.request('DELETE', `${base(companyId)}/members/${ownerMemberId}`, ctx(admin.token))).status, 400, '创建人不能被移出，须先转移');
    assert.equal((await app.request('DELETE', `${base(companyId)}/members/99999999`, ctx(admin.token))).status, 404);
    assert.equal((await app.request('DELETE', `${base(companyId)}/members/${victimMemberId}`, ctx(member.token))).status, 403);
    await app.sql('UPDATE companies SET lead_recipient_id=? WHERE id=?', [victim.id, companyId]);
    const removed = await app.request('DELETE', `${base(companyId)}/members/${victimMemberId}`, ctx(admin.token));
    assert.equal(removed.status, 200);
    assert.equal(await sqlValue('lead_recipient_id'), null, '被移除的成员若正是线索接收账号，一并取消');
    // 被移除后即使重新登录，也不再是这家企业的成员
    const relogin = await loginUser(app, victim.email, 'NewPass1234');
    assert.equal(relogin.status, 200);
    const gone = await app.request('GET', `${base(companyId)}/agreement`, ctx(relogin.body.token));
    assert.equal(gone.status, 403);
    assert.match(gone.body.message, /不是该企业成员/);
  });

  await t.test('AI 访问令牌：未加购拒绝创建；权限与有效期不能超过本人', async () => {
    const denied = await app.request('GET', `${base(companyId)}/api-tokens`, ctx(member.token));
    assert.equal(denied.status, 403, '没有「AI 访问令牌」权限的成员连列表都看不了');
    const notPurchased = await app.request('GET', `${base(companyId)}/api-tokens`, ctx(owner.token));
    assert.equal(notPurchased.status, 200);
    assert.equal(notPurchased.body.premiumActive, false);
    assert.match(notPurchased.body.premiumMessage, /148 元/, '创建人看到定价');
    assert.deepEqual(notPurchased.body.allowedScopes, ['read', 'write', 'publish']);
    assert.equal(notPurchased.body.expiryOptions.length, 6);
    assert.equal(notPurchased.body.mcp.url, 'https://trace.example.test/mcp');
    assert.match(notPurchased.body.mcp.config.mcpServers['battery-qrcode'].headers.Authorization, /\$\{BATTERY_MCP_TOKEN\}/, '列表不能泄露令牌明文');
    assert.equal(notPurchased.body.items.length, 0);
    assert.equal((await app.request('POST', `${base(companyId)}/api-tokens`, { ...ctx(owner.token), body: { name: 'x', scope: 'read' } })).status, 403, '未加购不能创建');
    assert.doesNotMatch((await app.request('POST', `${base(companyId)}/api-tokens`, { ...ctx(admin.token), body: { name: 'x', scope: 'read' } })).body.message, /元/, '管理员只看到开通指引，不显示定价');

    // 已加购高级功能的企业
    const premium = await app.createWorkspace({ premiumExpiresAt: PREMIUM });
    const limited = await addMember(app, premium.companyId, await insertUser(app, { email: uniqueEmail('limited') }), 'member', ['api_tokens']);
    const pctx = (token) => ({ token, companyId: premium.companyId });
    const listed = await app.request('GET', `${base(premium.companyId)}/api-tokens`, pctx(limited.token));
    assert.equal(listed.body.premiumActive, true);
    assert.equal(listed.body.premiumMessage, null);
    assert.deepEqual(listed.body.allowedScopes, ['read'], '没有编辑、发布权限的成员最多只能建只读令牌');

    const invalid = [
      [premium.owner, { name: '  ', scope: 'read' }, /令牌名称/],
      [premium.owner, { name: 'x', scope: 'admin' }, /令牌权限无效/],
      [premium.owner, { name: 'x', scope: 'read', expiresInDays: 3 }, /有效期无效/],
      [limited, { name: 'x', scope: 'write' }, /不能超过你本人/],
      [limited, { name: 'x', scope: 'publish' }, /不能超过你本人/],
    ];
    for (const [user, body, pattern] of invalid) {
      const response = await app.request('POST', `${base(premium.companyId)}/api-tokens`, { ...pctx(user.token), body });
      assert.equal(response.status, 400, JSON.stringify(body));
      assert.match(response.body.message, pattern);
    }

    const readOnly = await app.request('POST', `${base(premium.companyId)}/api-tokens`, { ...pctx(limited.token), body: { name: '只读查询', scope: 'read', expiresInDays: 30 } });
    assert.equal(readOnly.status, 201, JSON.stringify(readOnly.body));
    assert.match(readOnly.body.token, /^bpat_[0-9a-f]{48}$/);
    assert.equal(readOnly.body.item.scope, 'read');
    assert.match(readOnly.body.mcp.config.mcpServers['battery-qrcode'].headers.Authorization, /\$\{BATTERY_MCP_TOKEN\}$/, '创建响应里的配置只带占位符，明文在 token 字段');
    const readId = readOnly.body.item.id;
    const full = await app.request('POST', `${base(premium.companyId)}/api-tokens`, { ...pctx(premium.owner.token), body: { name: '发布用', scope: 'publish' } });
    assert.equal(full.status, 201, JSON.stringify(full.body));
    const fullId = full.body.item.id;

    // 令牌只能以创建人身份访问白名单内的接口，且受 scope 限制
    const viaToken = { token: readOnly.body.token, companyId: premium.companyId };
    const products = await app.request('GET', '/api/products', viaToken);
    assert.equal(products.status, 200, JSON.stringify(products.body));
    const writeDenied = await app.request('POST', '/api/products', { ...viaToken, body: { productName: 'x', model: 'T-1' } });
    assert.equal(writeDenied.status, 403);
    assert.match(writeDenied.body.message, /只读/);
    assert.equal((await app.request('GET', `${base(premium.companyId)}/members`, viaToken)).status, 403, '企业设置类接口不在白名单');
    const otherCompany = await app.request('GET', '/api/products', { token: readOnly.body.token, companyId });
    assert.equal(otherCompany.status, 403, '令牌绑定企业，不能访问其它企业');

    const own = await app.request('GET', `${base(premium.companyId)}/api-tokens`, pctx(limited.token));
    assert.equal(own.body.items.length, 1, '列表只给本人创建的令牌');
    assert.equal(own.body.items[0].token_prefix, readOnly.body.token.slice(0, 12));
    assert.equal('token_hash' in own.body.items[0], false);
    const config = await app.request('GET', `${base(premium.companyId)}/api-tokens/${readId}/config`, pctx(limited.token));
    assert.equal(config.body.config.mcpServers['battery-qrcode'].headers.Authorization, `Bearer ${readOnly.body.token}`);
    assert.equal((await app.request('GET', `${base(premium.companyId)}/api-tokens/${fullId}/config`, pctx(limited.token))).status, 404, '别人的令牌取不到明文');

    assert.equal((await app.request('PUT', `${base(premium.companyId)}/api-tokens/${readId}/scope`, { ...pctx(limited.token), body: { scope: 'root' } })).status, 400);
    assert.equal((await app.request('PUT', `${base(premium.companyId)}/api-tokens/${readId}/scope`, { ...pctx(limited.token), body: { scope: 'publish' } })).status, 400);
    assert.equal((await app.request('PUT', `${base(premium.companyId)}/api-tokens/${fullId}/scope`, { ...pctx(limited.token), body: { scope: 'read' } })).status, 404);
    const sameScope = await app.request('PUT', `${base(premium.companyId)}/api-tokens/${readId}/scope`, { ...pctx(limited.token), body: { scope: 'read' } });
    assert.match(sameScope.body.message, /未变化/);
    const downgraded = await app.request('PUT', `${base(premium.companyId)}/api-tokens/${fullId}/scope`, { ...pctx(premium.owner.token), body: { scope: 'write' } });
    assert.equal(downgraded.status, 200);
    assert.match(downgraded.body.message, /可修改」/);
    assert.equal((await app.request('PUT', `${base(premium.companyId)}/api-tokens/${fullId}/scope`, { ...pctx(premium.owner.token), body: { scope: 'write' } })).body.message, '令牌权限未变化');

    assert.equal((await app.request('PUT', `${base(premium.companyId)}/api-tokens/${fullId}/expiry`, { ...pctx(premium.owner.token), body: { expiresInDays: 10 } })).status, 400);
    const extended = await app.request('PUT', `${base(premium.companyId)}/api-tokens/${fullId}/expiry`, { ...pctx(premium.owner.token), body: { expiresInDays: 30 } });
    assert.equal(extended.body.item.expiresInDays, 30);
    assert.ok(extended.body.item.expiresAt);
    const forever = await app.request('PUT', `${base(premium.companyId)}/api-tokens/${fullId}/expiry`, { ...pctx(premium.owner.token), body: { expiresInDays: 0 } });
    assert.equal(forever.body.item.expiresAt, null, '0 表示永久有效');
    assert.equal((await app.request('PUT', `${base(premium.companyId)}/api-tokens/99999999/expiry`, { ...pctx(premium.owner.token), body: { expiresInDays: 30 } })).status, 404);

    assert.equal((await app.request('POST', `${base(premium.companyId)}/api-tokens/${fullId}/resume`, { ...pctx(premium.owner.token), body: {} })).status, 400, '未暂停的令牌无需恢复');
    assert.equal((await app.request('DELETE', `${base(premium.companyId)}/api-tokens/99999999`, { ...pctx(premium.owner.token) })).status, 404);
    assert.equal((await app.request('DELETE', `${base(premium.companyId)}/api-tokens/${fullId}`, pctx(limited.token))).status, 404, '不能暂停别人的令牌');
    const paused = await app.request('DELETE', `${base(premium.companyId)}/api-tokens/${fullId}`, pctx(premium.owner.token));
    assert.equal(paused.status, 200);
    assert.ok((await app.request('GET', `${base(premium.companyId)}/api-tokens`, pctx(premium.owner.token))).body.items.find((item) => item.id === fullId).revoked_at, '暂停后仍在列表里，可恢复');
    assert.equal((await app.request('PUT', `${base(premium.companyId)}/api-tokens/${fullId}/scope`, { ...pctx(premium.owner.token), body: { scope: 'publish' } })).status, 400, '暂停期间不能改权限');
    const resumed = await app.request('POST', `${base(premium.companyId)}/api-tokens/${fullId}/resume`, { ...pctx(premium.owner.token), body: { expiresInDays: 7 } });
    assert.equal(resumed.status, 200);
    assert.equal((await app.request('GET', `${base(premium.companyId)}/api-tokens`, pctx(premium.owner.token))).body.items.find((item) => item.id === fullId).revoked_at, null);
  });

  await t.test('转移创建人：仅创建人、需密码、线索接收账号随之改派', async () => {
    await app.sql('UPDATE companies SET lead_recipient_id=? WHERE id=?', [owner.id, companyId]);
    assert.equal((await app.request('POST', `${base(companyId)}/transfer`, { ...ctx(admin.token), body: { userId: admin.id, password: owner.password } })).status, 403);
    assert.equal((await app.request('POST', `${base(companyId)}/transfer`, { ...ctx(member.token), body: { userId: admin.id, password: owner.password } })).status, 403);
    const wrongPassword = await app.request('POST', `${base(companyId)}/transfer`, { ...ctx(owner.token), body: { userId: admin.id, password: 'Wrong1234abcd' } });
    assert.equal(wrongPassword.status, 400);
    assert.match(wrongPassword.body.message, /密码验证失败/);
    const outsider = await insertUser(app, { email: uniqueEmail('target') });
    assert.equal((await app.request('POST', `${base(companyId)}/transfer`, { ...ctx(owner.token), body: { userId: outsider.id, password: owner.password } })).status, 404);

    const transferred = await app.request('POST', `${base(companyId)}/transfer`, { ...ctx(owner.token), body: { userId: admin.id, password: owner.password } });
    assert.equal(transferred.status, 200, JSON.stringify(transferred.body));
    const roles = Object.fromEntries((await app.sql('SELECT user_id,role,permissions FROM memberships WHERE company_id=?', [companyId])).map((row) => [Number(row.user_id), row]));
    assert.equal(roles[owner.id].role, 'member');
    assert.equal(roles[admin.id].role, 'owner');
    assert.equal(Number(await sqlValue('created_by')), Number(admin.id));
    assert.equal(Number(await sqlValue('lead_recipient_id')), Number(admin.id), '原创建人是线索接收账号时改派给新创建人');
    // 付费入口随之转移：新创建人可看，原创建人不再可见
    assert.equal((await app.request('GET', `${base(companyId)}/payment-proofs`, ctx(admin.token))).status, 200);
    assert.equal((await app.request('GET', `${base(companyId)}/payment-proofs`, ctx(owner.token))).status, 403);
    assert.equal((await app.request('GET', '/api/companies', { token: owner.token })).body.find((item) => Number(item.id) === Number(companyId)).role, 'member');
    // 已移出企业的 outsider 不能被设为线索接收账号（上面已验证），这里验证线索在加购后完整展示
    const premium = await app.createWorkspace({ premiumExpiresAt: PREMIUM });
    await app.sql('INSERT INTO consultation_leads(company_id,name,email,phone,recipient_email) VALUES(?,?,?,?,?)',
      [premium.companyId, '孙七', 'sun@example.com', '13987654321', premium.owner.email]);
    const visible = await app.request('GET', `${base(premium.companyId)}/leads`, { token: premium.owner.token, companyId: premium.companyId });
    assert.equal(visible.body.contactVisible, true);
    assert.equal(visible.body.items[0].email, 'sun@example.com');
    assert.equal(visible.body.items[0].contactMasked, undefined);
  });
});

/** 登录拿令牌（辅助）。 */
async function tokenOf(app, user) {
  const response = await loginUser(app, user.email, user.password);
  if (response.status !== 200) throw new Error(`登录失败：${response.status} ${JSON.stringify(response.body)}`);
  return response.body.token;
}
