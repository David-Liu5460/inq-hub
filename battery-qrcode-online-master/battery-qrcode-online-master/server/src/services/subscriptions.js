import { HttpError } from '../utils.js';
import { config } from '../config.js';

export const PLAN_DEFINITIONS = Object.freeze({
  trial: { name: '免费试用', price: 0, unit: '7 天' },
  monthly: { name: '包月会员', price: 400, unit: '1 个月' },
  yearly: { name: '包年会员', price: 4000, unit: '1 年' },
  three_year: { name: '三年会员', price: 10000, unit: '3 年' },
  five_year: { name: '五年会员', price: 12000, unit: '5 年' },
  lifetime_free: { name: '永久免费（SVIP）', price: 0, unit: '永久' },
});

export const SUBSCRIPTION_REMINDER_DAYS = Object.freeze([30, 7, 3, 1]);
// NULL 同时兼容永久免费 SVIP 与未设置订阅的历史企业。
// 后台门禁口径：到期即过期，写操作立即转只读。
export const SUBSCRIPTION_ACTIVE_SQL = '(c.plan_expires_at IS NULL OR c.plan_expires_at > NOW())';
export const SUBSCRIPTION_EXPIRED_SQL = '(c.plan_expires_at IS NOT NULL AND c.plan_expires_at <= NOW())';

/**
 * 公开侧订阅口径：
 * - 只有免费试用（plan_code 为 trial 或未设置）到期的企业，已发布的公开档案、二维码、附件才暂停访问；
 * - 开通过会员的企业（plan_code 为任一付费套餐）到期后公开访问不受影响，暂停只针对「试用过、没开通会员」；
 * - 永久免费 SVIP 同样不暂停；后台写操作仍用上面的即时口径（任何套餐到期即只读）。
 * PUBLIC_TRACE_GRACE_DAYS 表示「试用到期后仍可访问的天数」，默认 0 = 试用到期即暂停。
 * 续费或开通会员后 plan_code / 到期时间变化，SQL 自动恢复为有效，无需额外状态。
 * 仅用于公开查询（公开档案、SSR、附件、分享、验真、企业目录、线索）。
 */
export const PUBLIC_TRACE_GRACE_DAYS = config.publicTraceGraceDays;

/** 未设置套餐的历史企业按试用处理（它们的到期时间为 NULL，不会被判为过期）。 */
const TRIAL_PLAN_SQL = "IFNULL(c.plan_code,'trial')='trial'";

/** 按试用宽限天数生成公开侧的两条互补 SQL；0 表示试用到期即暂停。 */
export function buildPublicSubscriptionSql(graceDays) {
  const days = Math.floor(Number(graceDays) || 0);
  const boundary = days > 0 ? `DATE_SUB(NOW(), INTERVAL ${days} DAY)` : 'NOW()';
  return {
    activeSql: `(NOT(${TRIAL_PLAN_SQL}) OR c.plan_expires_at IS NULL OR c.plan_expires_at > ${boundary})`,
    expiredSql: `(${TRIAL_PLAN_SQL} AND c.plan_expires_at IS NOT NULL AND c.plan_expires_at <= ${boundary})`,
  };
}

export const SUBSCRIPTION_PUBLIC_SQL = Object.freeze(buildPublicSubscriptionSql(PUBLIC_TRACE_GRACE_DAYS));
export const SUBSCRIPTION_PUBLIC_ACTIVE_SQL = SUBSCRIPTION_PUBLIC_SQL.activeSql;
export const SUBSCRIPTION_PUBLIC_EXPIRED_SQL = SUBSCRIPTION_PUBLIC_SQL.expiredSql;

/** 高级功能加购包：线索联系方式不打码。 */
export { PREMIUM_PRICE, PREMIUM_FEATURES } from '../../../shared/premium.js';
export const PREMIUM_ACTIVE_SQL = '(c.premium_expires_at IS NOT NULL AND c.premium_expires_at > NOW())';

/** 校验高级功能到期时间；允许留空表示未加购。 */
export function normalizePremiumExpiresAt(value) {
  const text = String(value || '').trim();
  if (!text) return null;
  return normalizePlanExpiresAt(text);
}

/** 校验并返回系统支持的企业套餐代码。 */
export function normalizePlanCode(value) {
  const code = String(value || '').trim();
  if (!Object.hasOwn(PLAN_DEFINITIONS, code)) throw new HttpError(400, '无效的企业套餐');
  return code;
}

/** 校验后台套餐到期时间，日期-only 默认当天 23:59:59。 */
export function normalizePlanExpiresAt(value) {
  const text = String(value || '').trim();
  const match = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(text);
  if (!match) throw new HttpError(400, '请输入有效的服务到期时间');
  const time = match[2] ? `${match[2]}:${match[3]}:${match[4] || '00'}` : '23:59:59';
  const normalized = `${match[1]} ${time}`;
  const date = new Date(`${match[1]}T${time}.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 19).replace('T', ' ') !== normalized) {
    throw new HttpError(400, '服务到期日期或时间无效');
  }
  return normalized;
}

/** 永久免费 SVIP 始终保存 NULL 到期时间，其他套餐必须提供有效到期时间。 */
export function normalizePlanExpiryForCode(planCode, value) {
  return planCode === 'lifetime_free' ? null : normalizePlanExpiresAt(value);
}
