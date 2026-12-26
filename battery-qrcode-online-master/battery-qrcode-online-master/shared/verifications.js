/**
 * 第三方核验留痕（电池护照「可信度」数据点）。
 *
 * 记录谁、依据什么、核验了哪些字段、何时核验、有效期到何时。
 * 状态由日期推导而不落库，避免定时任务缺位导致状态过期：
 *   valid    —— 未到期且未撤销
 *   expired  —— 已过有效期
 *   revoked  —— 企业主动撤销
 */

import { PASSPORT_FIELDS } from './passportFields.js';

export const VERIFIER_TYPES = Object.freeze([
  { value: 'third_party', label: '第三方机构' },
  { value: 'notified_body', label: '公告机构' },
  { value: 'lab', label: '检测实验室' },
  { value: 'customer', label: '客户审核' },
]);

export const VERIFICATION_STATUS = Object.freeze({
  VALID: 'valid',
  EXPIRED: 'expired',
  REVOKED: 'revoked',
});

const PASSPORT_FIELD_MAP = new Map(PASSPORT_FIELDS.map((field) => [field.key, field.label]));

export function verifierTypeLabel(value) {
  return VERIFIER_TYPES.find((item) => item.value === value)?.label || value;
}

/** 仅接受 YYYY-MM-DD 的真实日历日期。 */
export function isIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

/**
 * 清洗核验记录。allowedFieldKeys 为护照字段 key 列表，scope 只能从中选取。
 * 返回 { ok, values } 或 { ok:false, error }。
 */
export function normalizeVerification(input = {}, allowedFieldKeys = [...PASSPORT_FIELD_MAP.keys()]) {
  const verifierName = String(input.verifierName ?? '').trim().slice(0, 190);
  if (!verifierName) return { ok: false, error: '请填写核验机构名称' };
  const verifierType = String(input.verifierType ?? '').trim();
  if (!VERIFIER_TYPES.some((item) => item.value === verifierType)) return { ok: false, error: '请选择核验机构类型' };
  const reportNo = String(input.reportNo ?? '').trim().slice(0, 120);
  if (!reportNo) return { ok: false, error: '请填写核验报告编号' };
  const standard = String(input.standard ?? '').trim().slice(0, 190) || null;
  const verifiedAt = String(input.verifiedAt ?? '').trim();
  if (!isIsoDate(verifiedAt)) return { ok: false, error: '核验日期格式须为 YYYY-MM-DD' };
  const validUntil = String(input.validUntil ?? '').trim() || null;
  if (validUntil && !isIsoDate(validUntil)) return { ok: false, error: '有效期格式须为 YYYY-MM-DD' };
  if (validUntil && validUntil < verifiedAt) return { ok: false, error: '有效期不能早于核验日期' };
  const rawScope = Array.isArray(input.scope) ? input.scope : (input.scope ? String(input.scope).split(/[，,]/) : []);
  const scope = [...new Set(rawScope.map((item) => String(item ?? '').trim()).filter((key) => allowedFieldKeys.includes(key)))];
  if (!scope.length) return { ok: false, error: '请至少选择一个核验覆盖的字段' };
  const remark = String(input.remark ?? '').trim().slice(0, 500) || null;
  const attachmentId = input.attachmentId == null || input.attachmentId === '' ? null : Number(input.attachmentId);
  if (attachmentId !== null && (!Number.isSafeInteger(attachmentId) || attachmentId < 1)) return { ok: false, error: '附件标识无效' };
  return {
    ok: true,
    values: { verifierName, verifierType, reportNo, standard, scope, verifiedAt, validUntil, remark, attachmentId },
  };
}

/** 由撤销标记与有效期推导状态；today 为 YYYY-MM-DD，默认取当天（UTC）。 */
export function verificationStatus(record, today = new Date().toISOString().slice(0, 10)) {
  if (record?.revoked_at) return VERIFICATION_STATUS.REVOKED;
  if (record?.valid_until && String(record.valid_until).slice(0, 10) < today) return VERIFICATION_STATUS.EXPIRED;
  return VERIFICATION_STATUS.VALID;
}

/** 排序：有效的在前，按核验日期倒序，同日期按 id 倒序，便于后台与公开视图取「最新一次」。 */
export function sortVerifications(list) {
  return [...(list || [])].sort((a, b) => {
    const rank = (item) => (verificationStatus(item) === VERIFICATION_STATUS.VALID ? 0 : 1);
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    return String(b.verified_at).localeCompare(String(a.verified_at)) || (Number(b.id) - Number(a.id));
  });
}

/**
 * 公开视图摘要：只暴露可核验的要素（机构、报告编号、依据、覆盖字段名、日期、状态）。
 * 不包含 remark、attachmentId、创建人、企业内部 id 等内部信息。
 */
export function publicVerificationSummary(record, today) {
  return {
    verifierName: record.verifier_name,
    verifierType: record.verifier_type,
    verifierTypeLabel: verifierTypeLabel(record.verifier_type),
    reportNo: record.report_no,
    standard: record.standard || null,
    scope: parseScope(record.scope).map((key) => PASSPORT_FIELD_MAP.get(key) || key),
    verifiedAt: dateOnly(record.verified_at),
    validUntil: record.valid_until ? dateOnly(record.valid_until) : null,
    status: verificationStatus(record, today),
  };
}

export function parseScope(value) {
  if (Array.isArray(value)) return value;
  if (value && typeof value === 'object') return [];
  try {
    const parsed = JSON.parse(String(value || '[]'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

const dateOnly = (value) => (value ? String(value).slice(0, 10) : null);
