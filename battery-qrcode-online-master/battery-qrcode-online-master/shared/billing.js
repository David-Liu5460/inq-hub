/**
 * 套餐展示与「价格方案弹窗」节流的前后端共用定义。
 * 官网价格区、后台弹窗与服务端套餐枚举共用同一份口径，避免金额/名称漂移。
 */

/** 对外售卖的方案（SVIP 永久免费由运营授予，不对外展示）。 */
export const PLAN_DISPLAY = Object.freeze([
  {
    id: 'trial', name: '免费试用', price: '免费', unit: '7 天', note: '新注册企业自动获得试用资格',
    features: ['完整产品数字档案', '26 种语言公开页', 'PDF 报告上传与在线预览', '发布与效果预览', '真实访问统计'],
  },
  {
    id: 'monthly', name: '包月会员', price: '400', unit: '元 / 月', note: '灵活开通，按月使用平台服务',
    features: ['免费试用全部功能', '企业成员协作与独立权限', '三类追溯二维码', '报告有效期自动提醒', '公开档案打印与访问导出'],
  },
  {
    id: 'yearly', name: '包年会员', price: '4,000', unit: '元 / 年', note: '约 333 元/月，较连续包月 12 个月节省 800 元',
    features: ['包月会员全部功能', '全年持续使用平台服务', '法规与产品功能持续更新', '长期积累真实访问数据', '优先客户服务支持'],
  },
  {
    id: 'three_year', name: '三年会员', price: '10,000', unit: '元 / 3 年', note: '约 278 元/月，较连续包月 36 个月节省 4,400 元',
    features: ['包年会员全部功能', '三年持续使用平台服务', '长期积累企业数字资产', '减少频繁续期操作', '优先客户服务支持'],
  },
  {
    id: 'five_year', name: '五年会员', price: '12,000', unit: '元 / 5 年', note: '约 200 元/月，较连续包月 60 个月节省 12,000 元', badge: '推荐',
    features: ['包年会员全部功能', '五年持续使用平台服务', '长期积累企业数字资产', '减少频繁续期操作', '优先客户服务支持'],
  },
]);

/** 需要展示价格方案的企业：免费试用、未设置套餐，或付费套餐已到期；SVIP 永久免费不打扰。 */
export function isUnpaidCompany(company) {
  if (!company) return false;
  if (company.subscriptionExpired) return true;
  const planCode = company.plan_code || company.planCode;
  return !planCode || planCode === 'trial';
}

export function isCompanyOwner(company) {
  return company?.role === 'owner';
}

/** 按用户本地自然日计算，避免 UTC 日期导致跨时区当天重复弹窗。 */
export function localDateKey(now = new Date()) {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function planPopupKey({ userId, companyId, date = localDateKey() }) {
  return `bp_plan_popup:${userId}:${companyId}:${date}`;
}

// SSR 环境下没有 localStorage，所有读写降级为空操作，不阻断渲染。
const browserStorage = () => (typeof localStorage === 'undefined' ? null : localStorage);

export function hasSeenPlanPopupToday({ userId, companyId, now = new Date(), storage = browserStorage() }) {
  if (!storage || !userId || !companyId) return false;
  return Boolean(storage.getItem(planPopupKey({ userId, companyId, date: localDateKey(now) })));
}

export function markPlanPopupShown({ userId, companyId, now = new Date(), storage = browserStorage() }) {
  if (!storage || !userId || !companyId) return;
  const today = localDateKey(now);
  // 按天标记只保留当天：写入时清掉所有账号的历史日期 key，避免切换账号后无限堆积
  if (typeof storage.key === 'function' && typeof storage.removeItem === 'function') {
    try {
      for (let index = storage.length - 1; index >= 0; index -= 1) {
        const key = storage.key(index);
        if (key && key.startsWith('bp_plan_popup:') && !key.endsWith(`:${today}`)) storage.removeItem(key);
      }
    } catch { /* 存储受限时遍历可能失败，不影响当天标记 */ }
  }
  storage.setItem(planPopupKey({ userId, companyId, date: today }), '1');
}
