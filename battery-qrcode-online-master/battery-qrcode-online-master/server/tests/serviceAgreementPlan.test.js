import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SERVICE_PROVIDER, agreementDocument, agreementTitle, buildCustomPlan, buildServiceAgreement, hasBankAccount, withSeal } from '../../shared/serviceAgreement.js';
import { PLATFORM_BANK_ACCOUNT, bankAccountFor, bankAccountForViewer } from '../src/services/bankAccount.js';
import { maskAgreementPrices, resolveAgreementPlan } from '../src/services/serviceAgreement.js';
import { HttpError } from '../src/utils.js';

const unpaid = { code: null, name: '未购买套餐', price: 0, unit: '', expiresAt: null, active: true, purchased: false };

test('非创建人套餐与协议响应：保留套餐名与有效期，剥离所有价格与协议正文', () => {
  const payload = {
    plan: { code: 'standard', name: '标准版', price: 3000, unit: '1 年', expiresAt: '2027-01-01', active: true, purchased: true },
    premium: { expiresAt: null, active: false },
    planGroup: { members: [{ id: 1, name: '甲公司', isPrimary: true }, { id: 2, name: '乙公司', isPrimary: false }] },
    plans: [{ code: 'standard', name: '标准版', price: 3000, unit: '1 年' }],
    agreements: [{ id: 1, planCode: 'custom', planName: '定制', planPrice: 2800, planUnit: '6 个月', agreementNo: 'A1', signerName: '张' }],
    latest: { html: '<p>金额 3000 元</p>' },
    canSign: true,
    canViewPrice: true,
  };
  const masked = maskAgreementPrices(payload);
  // 套餐状态与有效期保留
  assert.equal(masked.plan.name, '标准版');
  assert.equal(masked.plan.expiresAt, '2027-01-01');
  assert.equal(masked.plan.purchased, true);
  assert.ok(!('price' in masked.plan));
  assert.ok(!('unit' in masked.plan));
  // 价格、套餐列表、协议记录、共享组、协议正文与签署入口全部移除
  assert.deepEqual(masked.plans, []);
  assert.deepEqual(masked.agreements, []);
  assert.equal(masked.planGroup, null);
  assert.equal(masked.latest, null);
  assert.equal(masked.canSign, false);
  assert.equal(masked.canViewPrice, false);
  // 原对象不被修改
  assert.equal(payload.plan.price, 3000);
  assert.equal(payload.agreements[0].planPrice, 2800);
  assert.equal(payload.planGroup.members.length, 2);
});

test('自定义套餐：价格与服务期限合法时整理成与标准套餐同构的协议用套餐', () => {
  assert.deepEqual(buildCustomPlan({ price: '3000', durationValue: '6', durationUnit: '个月' }), { code: 'custom', name: '定制', price: 3000, unit: '6 个月' });
  assert.deepEqual(buildCustomPlan({ price: 0, durationValue: 1, durationUnit: '年' }), { code: 'custom', name: '定制', price: 0, unit: '1 年' });
  assert.deepEqual(buildCustomPlan({ price: ' 1999.5 ', durationValue: 45, durationUnit: '天' }).unit, '45 天');
});

test('自定义套餐：价格或服务期限不合法时返回 null', () => {
  const valid = { price: 1000, durationValue: 3, durationUnit: '年' };
  for (const patch of [
    { price: '' }, { price: null }, { price: -1 }, { price: 'abc' }, { price: 1000.999 }, { price: 10000000 },
    { durationValue: null }, { durationValue: 0 }, { durationValue: 1.5 }, { durationValue: 1000 },
    { durationUnit: '周' }, { durationUnit: undefined },
  ]) {
    assert.equal(buildCustomPlan({ ...valid, ...patch }), null, JSON.stringify(patch));
  }
  assert.equal(buildCustomPlan(), null);
});

test('协议正文按自定义价格与服务期限生成第二条、第三条', () => {
  const { html } = buildServiceAgreement({
    plan: buildCustomPlan({ price: 3600, durationValue: 18, durationUnit: '个月' }),
    signing: { signedAt: '2026-11-30 10:00:00' },
  });
  assert.match(html, /甲方购买乙方「定制」套餐，服务期限为 18 个月，套餐费用为人民币 3,600 元（含税）/);
  assert.match(html, /为期 18 个月。期限届满前/);
});

test('对公收款账户：付费协议第二条显示，免费协议与未获公开的企业不显示', () => {
  const bank = PLATFORM_BANK_ACCOUNT;
  assert.equal(hasBankAccount(bank), true);
  assert.equal(hasBankAccount(null), false);
  // 账号与开户行不含空格、不混入康熙部首等异形字（复制到银行 App 时不能出错）
  assert.equal(/\s/.test(bank.accountNumber + bank.bankName + bank.accountName), false);
  assert.equal(/[\u2E80-\u2FDF]/.test(bank.bankName + bank.accountName), false, '不应含康熙部首');
  const paid = buildServiceAgreement({ plan: buildCustomPlan({ price: 3600, durationValue: 1, durationUnit: '年' }), signing: {}, bankAccount: bank }).html;
  const section = paid.slice(paid.indexOf('第二条'), paid.indexOf('第三条'));
  assert.match(section, /对公账户/);
  for (const value of [bank.accountName, bank.accountNumber, bank.bankName]) assert.ok(section.includes(value), value);
  // 户名就是协议乙方的工商注册全称
  assert.equal(bank.accountName, SERVICE_PROVIDER.name);
  assert.equal(bank.accountName, '硬蚂数字科技（深圳）有限公司');
  assert.ok(paid.includes(`（服务提供商）${SERVICE_PROVIDER.name}`));
  // 甲方落款只放在线手写签名，不另印签署人姓名
  assert.equal(paid.includes('签署人'), false);
  assert.match(paid, /ag-sign-line"><span class="ag-signature-blank">甲方在线手写签名<\/span><\/p>\s*<p>日期：/);
  // 免费套餐不出现收款账户
  const free = buildServiceAgreement({ plan: { code: 'lifetime_free', name: '永久免费', price: 0, unit: '永久' }, signing: {}, bankAccount: bank }).html;
  assert.equal(free.includes(bank.accountNumber), false);
  assert.equal(free.includes('对公账户'), false);
  // 付费套餐，但该企业没有被允许查看对公账户：协议里不出现账户
  const hidden = buildServiceAgreement({ plan: buildCustomPlan({ price: 3600, durationValue: 1, durationUnit: '年' }), signing: {} }).html;
  assert.equal(hidden.includes(bank.accountNumber), false);
  assert.equal(hidden.includes('对公账户'), false);
  assert.match(hidden.slice(hidden.indexOf('第二条'), hidden.indexOf('第三条')), /套餐费用为/);
  // 账户信息只能留在服务端：共用模板会打进前端脚本包，里面不能出现账号
  const sharedSource = fs.readFileSync(new URL('../../shared/serviceAgreement.js', import.meta.url), 'utf8');
  assert.equal(sharedSource.includes(bank.accountNumber), false, 'shared/ 里不能出现对公账号');
});

test('对公收款账户按企业开关下发：默认不公开，开启后返回账户', () => {
  assert.equal(bankAccountFor({ show_bank_account: 0 }), null);
  assert.equal(bankAccountFor({ show_bank_account: null }), null);
  assert.equal(bankAccountFor({}), null);
  assert.equal(bankAccountFor(undefined), null);
  assert.deepEqual(bankAccountFor({ show_bank_account: 1 }), PLATFORM_BANK_ACCOUNT);
  assert.deepEqual(bankAccountFor({ showBankAccount: 1 }), PLATFORM_BANK_ACCOUNT);
});

test('对公收款账户按角色下发：仅创建人拿到账户，管理员与普通成员拿 null', () => {
  const row = { show_bank_account: 1, role: 'owner' };
  assert.deepEqual(bankAccountForViewer(row, true), PLATFORM_BANK_ACCOUNT);
  assert.equal(bankAccountForViewer(row, false), null);
  assert.equal(bankAccountForViewer({ show_bank_account: 1 }, false), null);
  // 未开启公开时即便创建人也拿不到
  assert.equal(bankAccountForViewer({ show_bank_account: 0, role: 'owner' }, true), null);
});

test('甲方落款：已签署放手写签名图片，线下签署打印版留空白签名框', () => {
  const signature = `data:image/png;base64,${Buffer.from('签名').toString('base64')}`;
  const plan = { code: 'monthly', name: '包月', price: 100, unit: '1 个月' };
  const signed = buildServiceAgreement({ plan, signing: { signature, signerName: '张三' } }).html;
  assert.match(signed, /ag-sign-line"><img class="ag-signature" src="data:image\/png;base64,[A-Za-z0-9+/]+={0,2}" alt="甲方电子签名"><\/p>/);
  assert.equal(signed.includes('张三'), false);
  const offline = buildServiceAgreement({ plan, signing: { offline: true, signerName: '张三' } }).html;
  assert.match(offline, /ag-sign-line"><span class="ag-signature-blank"><\/span><\/p>/);
  assert.match(offline, /<p>日期：＿＿＿＿年＿＿月＿＿日<\/p>/);
});

test('电子章只由显式盖章写入：文档渲染本身不盖章', () => {
  const plan = { code: 'monthly', name: '包月', price: 100, unit: '1 个月' };
  const html = buildServiceAgreement({ plan, signing: {} }).html;
  assert.equal(html.includes('<!--AGREEMENT_SEAL-->'), true);
  assert.equal(agreementDocument(html).includes('class="ag-seal"'), false, '待审核正文渲染时不能自动盖章');
  assert.match(agreementDocument(withSeal(html)), /class="ag-seal"/, '审核通过后显式盖章才出现电子章');
});

test('协议文件名带日期：未签署取当天，已签署取签署日期', () => {
  assert.equal(agreementTitle('2026-11-30 10:20:30'), '服务购买协议_20261130');
  assert.equal(agreementTitle('2026-01-05T12:00:00'), '服务购买协议_20260105');
  // 未签署 / 非法时间：取当天
  const now = new Date();
  const today = `服务购买协议_${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  assert.equal(agreementTitle(), today);
  assert.equal(agreementTitle('not-a-date'), today);
  // 生成协议时的标题与之一致：预览取当天，线下签署版也取当天
  const plan = buildCustomPlan({ price: 1000, durationValue: 1, durationUnit: '年' });
  assert.equal(buildServiceAgreement({ plan, signing: { signedAt: '2026-03-08 09:00:00' } }).title, '服务购买协议_20260308');
  assert.equal(buildServiceAgreement({ plan, signing: { offline: true } }).title, today);
  // 网页标题会被转义，文件名里的特殊字符不会破坏页面
  assert.match(agreementDocument('<p>x</p>', '服务购买协议_20261130'), /<title>服务购买协议_20261130<\/title>/);
  assert.match(agreementDocument('<p>x</p>', '<script>'), /<title>&lt;script&gt;<\/title>/);
});

test('已购买套餐：该套餐尚未签过协议时可按实际成交调整价格与服务期限，套餐本身不变；已签过则固定为套餐定价', () => {
  const purchased = { code: 'yearly', name: '包年会员', price: 9800, unit: '1 年', purchased: true };
  const base = { code: 'yearly', name: '包年会员', price: 9800, unit: '1 年', locked: true };
  // 没有调整 / 套餐已签过协议：按套餐定价
  assert.deepEqual(resolveAgreementPlan(purchased, 'monthly'), base, '忽略传入的 planCode，固定当前套餐');
  assert.deepEqual(resolveAgreementPlan(purchased, 'monthly', { price: 8000, durationValue: 2, durationUnit: '年' }, true), base);
  // 套餐先于协议开通：只调价格与服务期限，代码与名称保持为已购套餐
  const adjusted = resolveAgreementPlan(purchased, 'yearly', { price: '8000', durationValue: 2, durationUnit: '年' });
  assert.deepEqual(adjusted, { code: 'yearly', name: '包年会员', price: 8000, unit: '2 年', locked: true });
  // 只改价格时服务期限沿用套餐定义
  assert.deepEqual(resolveAgreementPlan(purchased, 'yearly', { price: 5000 }), { ...base, price: 5000 });
  // 填得不合法直接报 400
  assert.throws(() => resolveAgreementPlan(purchased, 'yearly', { price: '', durationValue: 1, durationUnit: '年' }), (error) => error instanceof HttpError && error.status === 400);
});

test('签署套餐解析：自定义合法时通过，不合法时报 400，标准套餐不受影响', () => {
  const custom = resolveAgreementPlan(unpaid, 'custom', { price: 2800, durationValue: 2, durationUnit: '年' });
  assert.deepEqual(custom, { code: 'custom', name: '定制', price: 2800, unit: '2 年', locked: false });
  assert.throws(() => resolveAgreementPlan(unpaid, 'custom', { price: '', durationValue: 2, durationUnit: '年' }), (error) => error instanceof HttpError && error.status === 400);
  assert.equal(resolveAgreementPlan(unpaid, 'yearly').code, 'yearly');
  assert.equal(resolveAgreementPlan(unpaid, 'nope'), null);
  // 已购买套餐固定按当前套餐签署，忽略自定义
  assert.equal(resolveAgreementPlan({ ...unpaid, code: 'yearly', purchased: true }, 'custom', { price: 1, durationValue: 1, durationUnit: '年' }).code, 'yearly');
});
