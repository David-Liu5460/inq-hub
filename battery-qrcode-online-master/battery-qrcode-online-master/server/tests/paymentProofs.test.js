import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPaymentProof, computeRenewalExpiry, formatDateTime, normalizeProofAmount, normalizeProofScreenshots, payablePlans, serializePaymentProof,
} from '../src/services/paymentProofs.js';
import { PLAN_DEFINITIONS } from '../src/services/subscriptions.js';
import { HttpError } from '../src/utils.js';

const badRequest = (message) => (error) => error instanceof HttpError && error.status === 400 && (!message || error.message.includes(message));

test('续费规则：同套餐未到期从现有到期时间顺延；换了套餐或已过期从审核时刻起算', () => {
  const from = new Date(2026, 10, 30, 10, 0, 0); // 2026-11-30 10:00 本地时间
  // 同套餐未到期：从 2026-12-15 08:30 顺延 1 年
  const renewed = computeRenewalExpiry({ planCode: 'yearly', currentCode: 'yearly', currentExpiry: '2026-12-15 08:30:00', from });
  assert.equal(formatDateTime(renewed), '2027-12-15 08:30:00');
  // 包月
  assert.equal(formatDateTime(computeRenewalExpiry({ planCode: 'monthly', currentCode: 'monthly', currentExpiry: '2026-12-15 08:30:00', from })), '2027-01-15 08:30:00');
  // 换了套餐：从审核时刻起算
  assert.equal(formatDateTime(computeRenewalExpiry({ planCode: 'yearly', currentCode: 'monthly', currentExpiry: '2027-06-30 00:00:00', from })), '2027-11-30 10:00:00');
  // 试用视为换了套餐
  assert.equal(formatDateTime(computeRenewalExpiry({ planCode: 'three_year', currentCode: 'trial', currentExpiry: '2026-12-20 00:00:00', from })), '2029-11-30 10:00:00');
  // 已过期：从审核时刻起算
  assert.equal(formatDateTime(computeRenewalExpiry({ planCode: 'yearly', currentCode: 'yearly', currentExpiry: '2026-01-01 00:00:00', from })), '2027-11-30 10:00:00');
  // 没有到期时间：从审核时刻起算
  assert.equal(formatDateTime(computeRenewalExpiry({ planCode: 'five_year', currentCode: 'five_year', currentExpiry: null, from })), '2031-11-30 10:00:00');
  // 非付费套餐没有周期
  assert.equal(computeRenewalExpiry({ planCode: 'trial', currentCode: 'trial', currentExpiry: null, from }), null);
});

test('续费规则：月末日期顺延后落在目标月最后一天', () => {
  const from = new Date(2026, 0, 31, 9, 0, 0); // 2026-01-31
  assert.equal(formatDateTime(computeRenewalExpiry({ planCode: 'monthly', currentCode: 'monthly', currentExpiry: '2026-03-31 09:00:00', from })), '2026-04-30 09:00:00');
});

test('可购买套餐只含付费套餐，不含试用与永久免费', () => {
  const codes = payablePlans().map((item) => item.code);
  assert.deepEqual(codes, ['monthly', 'yearly', 'three_year', 'five_year']);
  assert.equal(payablePlans()[1].price, PLAN_DEFINITIONS.yearly.price);
});

test('实付金额：正数、最多两位小数', () => {
  assert.equal(normalizeProofAmount('8000'), 8000);
  assert.equal(normalizeProofAmount(' 1999.5 '), 1999.5);
  for (const value of ['', null, 0, -1, 'abc', 1000.999, 100000000]) {
    assert.throws(() => normalizeProofAmount(value), badRequest(), String(value));
  }
});

test('付费截图：1~3 张，地址必须是站内上传路径或 http(s) 链接', () => {
  assert.deepEqual(normalizeProofScreenshots(['/uploads/battery-qrcode/1/a.png']), ['/uploads/battery-qrcode/1/a.png']);
  assert.deepEqual(normalizeProofScreenshots([{ url: 'https://cdn.example.com/a.jpg' }, 'https://cdn.example.com/b.jpg']), ['https://cdn.example.com/a.jpg', 'https://cdn.example.com/b.jpg']);
  assert.throws(() => normalizeProofScreenshots([]), badRequest());
  assert.throws(() => normalizeProofScreenshots(null), badRequest());
  assert.throws(() => normalizeProofScreenshots(['javascript:alert(1)', 'data:image/png;base64,x']), badRequest());
  assert.throws(() => normalizeProofScreenshots(['/uploads/1.png', '/uploads/2.png', '/uploads/3.png', '/uploads/4.png']), badRequest());
});

test('提交凭证：套餐、金额、截图、备注整体校验', () => {
  const body = { planCode: 'yearly', amount: 3600, screenshots: ['/uploads/battery-qrcode/1/a.png'], note: '  对公转账 11-28  ' };
  assert.deepEqual(buildPaymentProof(body), { planCode: 'yearly', planName: '包年会员', amount: 3600, screenshots: ['/uploads/battery-qrcode/1/a.png'], note: '对公转账 11-28' });
  assert.equal(buildPaymentProof({ ...body, note: '' }).note, null);
  // 实付金额允许和定价不同
  assert.equal(buildPaymentProof({ ...body, amount: 3000 }).amount, 3000);
  // 试用、永久免费不是可购买套餐
  assert.throws(() => buildPaymentProof({ ...body, planCode: 'trial' }), badRequest('付费套餐'));
  assert.throws(() => buildPaymentProof({ ...body, planCode: 'lifetime_free' }), badRequest('付费套餐'));
  assert.throws(() => buildPaymentProof({ ...body, amount: 0 }), badRequest('实付金额'));
  assert.throws(() => buildPaymentProof({ ...body, screenshots: [] }), badRequest('截图'));
});

test('凭证序列化：金额转数字、截图 JSON 解析、带出套餐定价', () => {
  const row = {
    id: 7, company_id: 3, plan_code: 'monthly', plan_name: '包月会员', amount: '300.00', screenshots: '["/uploads/a.png","/uploads/b.png"]',
    note: null, status: 'pending', review_remark: null, reviewed_at: null, reviewed_by_name: null, plan_expires_at: null,
    created_at: '2026-11-30 10:00:00', submitted_by: 9, submitted_by_name: '张三', submitted_by_email: 'a@b.c', company_name: '示例企业',
  };
  assert.deepEqual(serializePaymentProof(row), {
    id: 7, companyId: 3, planCode: 'monthly', planName: '包月会员', listPrice: 400, amount: 300,
    screenshots: ['/uploads/a.png', '/uploads/b.png'], note: '', status: 'pending', reviewRemark: '', reviewedAt: null, reviewedByName: null,
    planExpiresAt: null, createdAt: '2026-11-30 10:00:00', submittedBy: 9, submittedByName: '张三', submittedByEmail: 'a@b.c', companyName: '示例企业',
  });
});
