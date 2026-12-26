/**
 * 数据出境与授权管理（字段级出境标记 + 授权记录）。
 *
 * 两条规则：
 * 1. 字段级出境标记在 passportFields 的 crossBorder 上，只有标记为 true 的字段才能进入跨境传输；
 *    restricted 级字段无论何种授权都不出境。
 * 2. 授权记录只用于「在公开白名单之外」追加合法利益方字段（如序列号、批次），
 *    且必须在有效期内、未被撤销、字段在授权范围内。没有授权时，只能出境公开白名单字段。
 *
 * 本模块不判断「是否构成法律意义上的数据出境」，只提供可审计的过滤口径。
 */

import { canView, PASSPORT_FIELDS, VISIBILITY } from './passportFields.js';

const FIELD_KEY_SET = new Set(PASSPORT_FIELDS.map((field) => field.key));
const RESTRICTED_KEYS = new Set(PASSPORT_FIELDS.filter((field) => field.visibility === VISIBILITY.RESTRICTED).map((field) => field.key));

export const AUTHORIZATION_STATUS = Object.freeze({ VALID: 'valid', EXPIRED: 'expired', REVOKED: 'revoked' });

export function isCrossBorderField(key) {
  const field = PASSPORT_FIELDS.find((item) => item.key === key);
  return Boolean(field?.crossBorder) && !RESTRICTED_KEYS.has(key);
}

/** 字段是否允许凭有效授权追加出境：非 restricted 且合法利益方可见（interested / notified 级）。 */
export function isAuthorizableField(key) {
  return FIELD_KEY_SET.has(key) && !RESTRICTED_KEYS.has(key);
}

export function isIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

/**
 * 清洗授权记录。fields 为护照字段 key 数组，自动剔除未知 key 与 restricted key，
 * 剔除后为空视为无效（没有任何可追加的字段就不需要授权）。
 */
export function normalizeAuthorization(input = {}, today = new Date().toISOString().slice(0, 10)) {
  const purpose = String(input.purpose ?? '').trim().slice(0, 190);
  if (purpose.length < 2) return { ok: false, error: '请填写授权目的' };
  const recipient = String(input.recipient ?? '').trim().slice(0, 190);
  if (!recipient) return { ok: false, error: '请填写数据接收方' };
  const recipientRegion = String(input.recipientRegion ?? '').trim().slice(0, 80) || null;
  const legalBasis = String(input.legalBasis ?? '').trim().slice(0, 190);
  if (!legalBasis) return { ok: false, error: '请填写法律依据（如合同、单独同意）' };
  const rawFields = Array.isArray(input.fields) ? input.fields : [];
  const fields = [...new Set(rawFields.map((key) => String(key ?? '').trim()))]
    .filter((key) => FIELD_KEY_SET.has(key) && !RESTRICTED_KEYS.has(key));
  if (!fields.length) return { ok: false, error: '请至少勾选一个可出境的字段（内部字段不可授权）' };
  const expiresAt = String(input.expiresAt ?? '').trim() || null;
  if (expiresAt && !isIsoDate(expiresAt)) return { ok: false, error: '有效期格式须为 YYYY-MM-DD' };
  if (expiresAt && expiresAt < today) return { ok: false, error: '有效期不能早于今天' };
  const remark = String(input.remark ?? '').trim().slice(0, 500) || null;
  return { ok: true, values: { purpose, recipient, recipientRegion, legalBasis, fields, expiresAt, remark } };
}

export function authorizationStatus(auth, today = new Date().toISOString().slice(0, 10)) {
  if (auth?.revoked_at) return AUTHORIZATION_STATUS.REVOKED;
  if (auth?.expires_at && String(auth.expires_at).slice(0, 10) < today) return AUTHORIZATION_STATUS.EXPIRED;
  return AUTHORIZATION_STATUS.VALID;
}

/** 授权是否可用于追加字段：状态有效且字段在授权范围内。 */
export function canTransferWith(auth, key, today) {
  return authorizationStatus(auth, today) === AUTHORIZATION_STATUS.VALID
    && (parseFieldList(auth?.fields) || []).includes(key);
}

/**
 * 计算实际可出境的字段集合。
 *   基础：crossBorder=true 且 public 可见（与公开护照视图一致），无需授权
 *   追加：非基础字段 且 auth 有效 且 字段在授权范围 且 字段为合法利益方及以上可见（interested / notified）
 * restricted 级字段任何情况下都不出境。
 * 返回 { fields, grantedKeys, authorization: { status, purpose, recipient } | null }，空值字段不下发。
 */
export function fieldsForTransfer(product, auth = null, today = new Date().toISOString().slice(0, 10)) {
  const fields = {};
  const grantedKeys = [];
  const authActive = auth ? authorizationStatus(auth, today) === AUTHORIZATION_STATUS.VALID : false;
  for (const field of PASSPORT_FIELDS) {
    if (!isAuthorizableField(field.key)) continue;
    const isBase = isCrossBorderField(field.key) && canView(VISIBILITY.PUBLIC, field.visibility);
    const granted = !isBase && authActive && canTransferWith(auth, field.key, today) && canView(VISIBILITY.INTERESTED, field.visibility);
    if (!isBase && !granted) continue;
    const value = product?.[field.key];
    if (value === undefined || value === null || value === '') continue;
    if (granted) grantedKeys.push(field.key);
    fields[field.key] = value;
  }
  return {
    fields,
    grantedKeys,
    authorization: auth ? { status: authorizationStatus(auth, today), purpose: auth.purpose, recipient: auth.recipient } : null,
  };
}

export function parseFieldList(value) {
  if (Array.isArray(value)) return value;
  try {
    const parsed = JSON.parse(String(value || '[]'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
