import test from 'node:test';
import assert from 'node:assert/strict';
import { requireActiveSubscription, requireSvip } from '../src/middleware/auth.js';
import {
  normalizePlanCode, normalizePlanExpiresAt, normalizePlanExpiryForCode, PLAN_DEFINITIONS, SUBSCRIPTION_REMINDER_DAYS,
  PUBLIC_TRACE_GRACE_DAYS, SUBSCRIPTION_ACTIVE_SQL, SUBSCRIPTION_EXPIRED_SQL,
  SUBSCRIPTION_PUBLIC_ACTIVE_SQL, SUBSCRIPTION_PUBLIC_EXPIRED_SQL, buildPublicSubscriptionSql,
} from '../src/services/subscriptions.js';

test('套餐价格与续期提醒节点符合业务定义', () => {
  assert.equal(PLAN_DEFINITIONS.trial.unit, '7 天');
  assert.equal(PLAN_DEFINITIONS.monthly.price, 400);
  assert.equal(PLAN_DEFINITIONS.yearly.price, 4000);
  assert.equal(PLAN_DEFINITIONS.three_year.price, 10000);
  assert.equal(PLAN_DEFINITIONS.five_year.price, 12000);
  assert.deepEqual([...SUBSCRIPTION_REMINDER_DAYS], [30, 7, 3, 1]);
  assert.equal(normalizePlanCode('three_year'), 'three_year');
  assert.equal(normalizePlanCode('five_year'), 'five_year');
  assert.equal(PLAN_DEFINITIONS.lifetime_free.price, 0);
  assert.equal(normalizePlanExpiryForCode('lifetime_free', null), null);
  assert.equal(normalizePlanExpiryForCode('lifetime_free', '任意历史日期'), null);
  assert.throws(() => normalizePlanExpiryForCode('yearly', null), /有效的服务到期时间/);
  assert.throws(() => normalizePlanCode('ten_year'), /无效的企业套餐/);
});

test('服务到期时间支持日期和 datetime-local 输入', () => {
  assert.equal(normalizePlanExpiresAt('2026-11-08'), '2026-11-08 23:59:59');
  assert.equal(normalizePlanExpiresAt('2026-11-08T09:30'), '2026-11-08 09:30:00');
  assert.equal(normalizePlanExpiresAt('2026-11-08 09:30:45'), '2026-11-08 09:30:45');
});

test('服务到期时间拒绝无效日期和时间', () => {
  assert.throws(() => normalizePlanExpiresAt('2026-02-30'), /日期或时间无效/);
  assert.throws(() => normalizePlanExpiresAt('2026-11-08T25:00'), /日期或时间无效/);
  assert.throws(() => normalizePlanExpiresAt(''), /有效的服务到期时间/);
});

test('公开侧订阅口径：只有试用到期且未开通会员才暂停公开访问；后台写操作口径仍为到期即拦截', () => {
  assert.equal(PUBLIC_TRACE_GRACE_DAYS, 0);
  // 后台口径（写操作、后台预览数据）：任何套餐到期即过期，不放宽
  assert.match(SUBSCRIPTION_EXPIRED_SQL, /plan_expires_at <= NOW\(\)/);
  assert.match(SUBSCRIPTION_ACTIVE_SQL, /plan_expires_at > NOW\(\)/);
  // 公开口径（默认）：只拦截试用到期，到期即暂停
  assert.match(SUBSCRIPTION_PUBLIC_EXPIRED_SQL, /IFNULL\(c\.plan_code,'trial'\)='trial'/);
  assert.match(SUBSCRIPTION_PUBLIC_EXPIRED_SQL, /plan_expires_at <= NOW\(\)/);
  assert.doesNotMatch(SUBSCRIPTION_PUBLIC_EXPIRED_SQL, /DATE_SUB/);
  assert.match(SUBSCRIPTION_PUBLIC_ACTIVE_SQL, /NOT\(IFNULL\(c\.plan_code,'trial'\)='trial'\)/);
  assert.match(SUBSCRIPTION_PUBLIC_ACTIVE_SQL, /plan_expires_at IS NULL/);
  // 配置宽限天数后，试用到期 N 天内仍可访问：以 N 天前为界
  const limited = buildPublicSubscriptionSql(30);
  assert.match(limited.expiredSql, /plan_expires_at <= DATE_SUB\(NOW\(\), INTERVAL 30 DAY\)/);
  assert.match(limited.activeSql, /plan_expires_at > DATE_SUB\(NOW\(\), INTERVAL 30 DAY\)/);
  // 非法配置（空值、负数、非数字）一律按「到期即暂停」处理
  for (const invalid of [null, undefined, '', -5, 'abc', NaN]) {
    assert.deepEqual(buildPublicSubscriptionSql(invalid), buildPublicSubscriptionSql(0));
  }
  // 两条 SQL 互补：同一到期时间只可能落在一侧
  assert.notEqual(limited.expiredSql, SUBSCRIPTION_EXPIRED_SQL, '公开口径与后台口径不同，避免误把后台写操作一起放宽');
});

test('公开侧订阅口径不再整体放行：会员企业不因到期被拦截的判定由接口测试在真实数据库上验证', () => {
  // 默认口径不再是「全部放行」，试用到期的企业会被拦截
  assert.notEqual(SUBSCRIPTION_PUBLIC_ACTIVE_SQL, '(1=1)');
  assert.notEqual(SUBSCRIPTION_PUBLIC_EXPIRED_SQL, '(0=1)');
  // 会员企业不因到期被拦截的判定，见 apiPublic.test.js（真实 MySQL 上执行同一组 SQL）
  assert.match(buildPublicSubscriptionSql(30).activeSql, /NOT\(IFNULL\(c\.plan_code,'trial'\)='trial'\)/);
});

test('到期企业产品写操作被拦截，提示按「是否开通过会员」区分', () => {
  let trialError;
  requireActiveSubscription({ company: { subscriptionExpired: true, planCode: 'trial' } }, {}, (error) => { trialError = error; });
  assert.equal(trialError.status, 403);
  assert.match(trialError.message, /免费试用已到期/);
  assert.match(trialError.message, /开通会员后才可以继续编辑/);
  assert.match(trialError.message, /公开档案、二维码与附件暂停访问/);
  assert.match(trialError.message, /产品信息当前为只读/);

  let memberError;
  requireActiveSubscription({ company: { subscriptionExpired: true, planCode: 'yearly' } }, {}, (error) => { memberError = error; });
  assert.equal(memberError.status, 403);
  assert.match(memberError.message, /需续费才可以继续编辑/);
  assert.match(memberError.message, /公开档案及二维码不受影响/);
  assert.match(memberError.message, /不能新增或修改产品信息/);

  let activePassed = false;
  requireActiveSubscription({ company: { subscriptionExpired: false } }, {}, () => { activePassed = true; });
  assert.equal(activePassed, true);
});

test('按中文批量翻译仅 SVIP 套餐可用，其他套餐被拦截', () => {
  for (const planCode of ['trial', 'monthly', 'yearly', 'three_year', 'five_year', null]) {
    let error;
    requireSvip({ company: { planCode } }, {}, (value) => { error = value; });
    assert.equal(error?.status, 403);
    assert.match(error.message, /SVIP/);
  }
  let passed = false;
  requireSvip({ company: { planCode: 'lifetime_free' } }, {}, () => { passed = true; });
  assert.equal(passed, true);
});
