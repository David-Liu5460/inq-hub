// 付费凭证：企业上传付款截图，系统管理员人工核对；审核通过后自动开通或续费所选套餐（不发邮件，只发站内通知）。
import { PLAN_DEFINITIONS, normalizePlanCode, normalizePlanExpiresAt } from './subscriptions.js';
import { SIGNABLE_PLAN_CODES } from '../../../shared/serviceAgreement.js';
import { HttpError, parseJson } from '../utils.js';
import { syncPlanToGroup } from './planGroups.js';

const PERIOD_MONTHS = Object.freeze({ monthly: 1, yearly: 12, three_year: 36, five_year: 60 });
const MAX_SCREENSHOTS = 3;
const MAX_NOTE_LENGTH = 500;
export const PAYMENT_PROOF_STATUSES = Object.freeze(['pending', 'approved', 'rejected']);
export const PAYMENT_PROOF_STATUS_LABELS = Object.freeze({ pending: '待审核', approved: '已通过', rejected: '已驳回' });

/** 可购买的付费套餐（不含试用与永久免费）。 */
export const payablePlans = () => SIGNABLE_PLAN_CODES.map((code) => ({ code, ...PLAN_DEFINITIONS[code] }));

function addMonths(date, months) {
  const day = date.getDate();
  const target = new Date(date);
  target.setDate(1);
  target.setMonth(target.getMonth() + months);
  target.setDate(Math.min(day, new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()));
  return target;
}

const pad = (value) => String(value).padStart(2, '0');
/** 本地时间格式化为 MySQL DATETIME（与 normalizePlanExpiresAt 的返回格式一致）。 */
export function formatDateTime(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} `
    + `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

const toDate = (value) => {
  if (!value) return null;
  const time = new Date(String(value).replace(' ', 'T')).getTime();
  return Number.isNaN(time) ? null : new Date(time);
};

/**
 * 续费规则：同一套餐且尚未到期，从现有到期时间顺延一个周期；换了套餐或已过期，从 from（审核时刻）起算一个周期。
 * 试用（trial）视为「换了套餐」，从审核时刻起算。
 */
export function computeRenewalExpiry({ planCode, currentCode, currentExpiry, from = new Date() }) {
  const months = PERIOD_MONTHS[planCode];
  if (!months) return null;
  const current = currentCode === planCode ? toDate(currentExpiry) : null;
  const base = current && current > from ? current : new Date(from);
  return addMonths(base, months);
}

export function normalizeProofAmount(value) {
  const text = String(value ?? '').trim();
  const amount = Number(text);
  if (!text || !Number.isFinite(amount) || amount <= 0 || amount > 99999999.99 || Math.round(amount * 100) / 100 !== amount) {
    throw new HttpError(400, '请填写正确的实付金额（大于 0，最多两位小数）');
  }
  return amount;
}

export function normalizeProofScreenshots(value) {
  const list = (Array.isArray(value) ? value : [])
    .map((item) => (typeof item === 'string' ? item : item?.url))
    .filter((url) => typeof url === 'string' && url.length <= 500 && /^(\/uploads\/|https?:\/\/)/.test(url));
  if (!list.length || list.length > MAX_SCREENSHOTS) {
    throw new HttpError(400, `请上传 1~${MAX_SCREENSHOTS} 张付费截图`);
  }
  return list;
}

/** 把接口入参整理成可入库的付费凭证记录；任何一项不合法都抛 status=400 的错误。 */
export function buildPaymentProof(body) {
  const planCode = normalizePlanCode(body?.planCode);
  if (!SIGNABLE_PLAN_CODES.includes(planCode)) throw new HttpError(400, '请选择要购买的付费套餐');
  const definition = PLAN_DEFINITIONS[planCode];
  return {
    planCode,
    planName: definition.name,
    amount: normalizeProofAmount(body?.amount),
    screenshots: normalizeProofScreenshots(body?.screenshots),
    note: String(body?.note || '').trim().slice(0, MAX_NOTE_LENGTH) || null,
  };
}

export function serializePaymentProof(row) {
  return {
    id: row.id,
    companyId: row.company_id,
    planCode: row.plan_code,
    planName: row.plan_name,
    // 套餐定价：供审核时与实付金额对比
    listPrice: PLAN_DEFINITIONS[row.plan_code]?.price ?? null,
    amount: Number(row.amount),
    screenshots: parseJson(row.screenshots, []),
    note: row.note || '',
    status: row.status,
    reviewRemark: row.review_remark || '',
    reviewedAt: row.reviewed_at,
    reviewedByName: row.reviewed_by_name || null,
    planExpiresAt: row.plan_expires_at,
    createdAt: row.created_at,
    submittedBy: row.submitted_by,
    submittedByName: row.submitted_by_name || null,
    submittedByEmail: row.submitted_by_email || null,
    companyName: row.company_name || null,
  };
}

const PROOF_SELECT = `SELECT p.*,c.name AS company_name,u.name AS submitted_by_name,u.email AS submitted_by_email,r.name AS reviewed_by_name
  FROM payment_proofs p JOIN companies c ON c.id=p.company_id
  LEFT JOIN users u ON u.id=p.submitted_by LEFT JOIN users r ON r.id=p.reviewed_by`;

export async function listPaymentProofs(executor, companyId) {
  const rows = await executor(`${PROOF_SELECT} WHERE p.company_id=? ORDER BY p.id DESC LIMIT 30`, [companyId]);
  return rows.map(serializePaymentProof);
}

export async function createPaymentProof({ executor, companyId, userId, body }) {
  const proof = buildPaymentProof(body);
  const result = await executor(
    'INSERT INTO payment_proofs(company_id,submitted_by,plan_code,plan_name,amount,screenshots,note) VALUES(?,?,?,?,?,?,?)',
    [companyId, userId, proof.planCode, proof.planName, proof.amount, JSON.stringify(proof.screenshots), proof.note]);
  return { id: result.insertId, ...proof, status: 'pending' };
}

/** 审核前的参考信息：企业当前套餐与到期时间，以及按续费规则建议的到期时间（管理员可改）。 */
export async function describeRenewal(executor, proofId) {
  const rows = await executor(
    `SELECT p.plan_code,c.plan_code AS current_code,c.plan_expires_at AS current_expiry,c.name AS company_name
     FROM payment_proofs p JOIN companies c ON c.id=p.company_id WHERE p.id=?`, [proofId]);
  if (!rows.length) return null;
  const row = rows[0];
  const suggested = computeRenewalExpiry({ planCode: row.plan_code, currentCode: row.current_code, currentExpiry: row.current_expiry });
  return {
    companyName: row.company_name,
    planCode: row.plan_code,
    currentCode: row.current_code,
    currentExpiry: row.current_expiry,
    currentPlanName: PLAN_DEFINITIONS[row.current_code]?.name || '未设置',
    // 永久免费企业改为限时套餐属于降级，审核时提醒管理员
    downgrade: row.current_code === 'lifetime_free',
    suggestedExpiresAt: suggested ? formatDateTime(suggested) : null,
  };
}

/**
 * 审核付费凭证（需在事务内调用）。通过：开通或续费所选套餐并通知企业管理员；驳回：必须填写原因。
 * 已审核过的凭证不能重复审核。
 */
export async function reviewPaymentProof({ executor, id, action, remark, planExpiresAt, reviewerId }) {
  const rows = await executor(
    `SELECT p.*,c.plan_code AS current_code,c.plan_expires_at AS current_expiry FROM payment_proofs p
     JOIN companies c ON c.id=p.company_id WHERE p.id=? FOR UPDATE`, [id]);
  if (!rows.length) throw new HttpError(404, '付费凭证不存在');
  const proof = rows[0];
  if (proof.status !== 'pending') throw new HttpError(409, '该付费凭证已审核过，不能重复审核');
  const reviewRemark = String(remark || '').trim().slice(0, MAX_NOTE_LENGTH) || null;
  let expiresAt = null;
  let notification;
  if (action === 'approve') {
    // 管理员可手动指定到期时间；未指定时按续费规则计算
    const suggested = computeRenewalExpiry({
      planCode: proof.plan_code, currentCode: proof.current_code, currentExpiry: proof.current_expiry,
    });
    expiresAt = planExpiresAt ? normalizePlanExpiresAt(planExpiresAt) : (suggested ? formatDateTime(suggested) : null);
    if (!expiresAt) throw new HttpError(400, '请填写服务到期时间');
    await executor('UPDATE companies SET plan_code=?,plan_expires_at=? WHERE id=?', [proof.plan_code, expiresAt, proof.company_id]);
    // 套餐共享组：付费凭证通过后同步到组内其它公司
    await syncPlanToGroup(executor, proof.company_id);
    notification = {
      title: '付费审核通过',
      content: `您提交的「${proof.plan_name}」付费凭证已审核通过，服务已开通至 ${String(expiresAt).slice(0, 16)}。`,
    };
  } else if (action === 'reject') {
    if (!reviewRemark) throw new HttpError(400, '驳回时请填写原因');
    notification = {
      title: '付费审核未通过',
      content: `您提交的「${proof.plan_name}」付费凭证未通过审核${reviewRemark ? `：${reviewRemark}` : ''}。`,
    };
  } else {
    throw new HttpError(400, '无效的审核操作');
  }
  await executor(
    'UPDATE payment_proofs SET status=?,review_remark=?,reviewed_by=?,reviewed_at=NOW(),plan_expires_at=? WHERE id=?',
    [action === 'approve' ? 'approved' : 'rejected', reviewRemark, reviewerId, expiresAt, id]);
  // 只发站内通知：提交人与企业管理员
  const recipients = await executor(
    'SELECT DISTINCT user_id FROM memberships WHERE company_id=? AND (role IN (\'owner\',\'admin\') OR user_id=?)',
    [proof.company_id, proof.submitted_by]);
  for (const user of recipients) {
    await executor('INSERT INTO notifications(user_id,type,title,content,data) VALUES(?,?,?,?,?)',
      [user.user_id, 'system', notification.title, notification.content, JSON.stringify({ kind: 'payment_proof', id })]);
  }
  return { id, status: action === 'approve' ? 'approved' : 'rejected', planExpiresAt: expiresAt, notified: recipients.length };
}
