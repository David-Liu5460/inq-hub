import test from 'node:test';
import assert from 'node:assert/strict';
import { PLAN_DISPLAY, isCompanyOwner, isUnpaidCompany, localDateKey, planPopupKey, hasSeenPlanPopupToday, markPlanPopupShown } from '../../shared/billing.js';
import { PLAN_DEFINITIONS } from '../src/services/subscriptions.js';

test('仅免费试用、未设套餐或已到期企业需要展示价格方案', () => {
  assert.equal(isUnpaidCompany({ plan_code: 'trial' }), true);
  assert.equal(isUnpaidCompany({ plan_code: null }), true);
  assert.equal(isUnpaidCompany({ plan_code: 'monthly' }), false);
  assert.equal(isUnpaidCompany({ plan_code: 'yearly', subscriptionExpired: true }), true);
  assert.equal(isUnpaidCompany({ plan_code: 'lifetime_free' }), false);
  assert.equal(isUnpaidCompany(null), false);
  assert.equal(isCompanyOwner({ role: 'owner' }), true);
  assert.equal(isCompanyOwner({ role: 'admin' }), false);
});

test('价格方案弹窗按用户 + 企业 + 本地自然日，每天最多一次', () => {
  const data = new Map();
  const storage = { getItem: (key) => data.get(key) || null, setItem: (key, value) => data.set(key, value) };
  const target = { userId: 7, companyId: 9, now: new Date(2026, 10, 10, 9, 0), storage };
  assert.equal(localDateKey(target.now), '2026-11-10');
  assert.equal(hasSeenPlanPopupToday(target), false);
  markPlanPopupShown(target);
  assert.equal(hasSeenPlanPopupToday(target), true);
  assert.equal(hasSeenPlanPopupToday({ ...target, now: new Date(2026, 10, 11, 9, 0) }), false);
  assert.equal(hasSeenPlanPopupToday({ ...target, companyId: 10 }), false);
  assert.equal(hasSeenPlanPopupToday({ ...target, userId: 8 }), false);
  assert.equal(data.size, 1);
  assert.equal(data.has(planPopupKey({ userId: 7, companyId: 9, date: '2026-11-10' })), true);
  // 无 localStorage（SSR）时降级为空操作，不抛错也不误判为已弹
  assert.equal(hasSeenPlanPopupToday({ ...target, storage: null }), false);
  assert.doesNotThrow(() => markPlanPopupShown({ ...target, storage: null }));
});

test('记录当天弹窗时清理同用户同企业的历史日期标记，不影响其它数据', () => {
  const data = new Map(Object.entries({
    'bp_plan_popup:1:1:2026-11-09': '1',
    'bp_plan_popup:1:1:2026-11-10': '1',
    'bp_plan_popup:2:1:2026-11-10': '1',
    'bp_plan_popup:2:1:2026-11-11': '1',
    'bp_product_draft_1_2': '{}',
    'bp_token': 'abc',
  }));
  const storage = {
    get length() { return data.size; },
    key: (index) => [...data.keys()][index] ?? null,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  };
  markPlanPopupShown({ userId: 1, companyId: 1, now: new Date(2026, 10, 11, 9, 0), storage });
  assert.equal(data.has('bp_plan_popup:1:1:2026-11-09'), false);
  assert.equal(data.has('bp_plan_popup:1:1:2026-11-10'), false);
  assert.equal(data.get('bp_plan_popup:1:1:2026-11-11'), '1');
  assert.equal(data.has('bp_plan_popup:2:1:2026-11-10'), false);
  assert.equal(data.get('bp_plan_popup:2:1:2026-11-11'), '1');
  assert.equal(data.get('bp_product_draft_1_2'), '{}');
  assert.equal(data.get('bp_token'), 'abc');
});

test('对外展示的套餐与服务端套餐枚举金额一致，SVIP 不对外售卖', () => {
  assert.deepEqual(PLAN_DISPLAY.map((item) => item.id), ['trial', 'monthly', 'yearly', 'three_year', 'five_year']);
  const numeric = (value) => Number(String(value).replace(/,/g, ''));
  for (const plan of PLAN_DISPLAY) {
    assert.ok(PLAN_DEFINITIONS[plan.id], plan.id);
    if (plan.id !== 'trial') assert.equal(numeric(plan.price), PLAN_DEFINITIONS[plan.id].price, plan.id);
  }
  assert.equal(PLAN_DISPLAY.some((item) => item.id === 'lifetime_free'), false);
});
