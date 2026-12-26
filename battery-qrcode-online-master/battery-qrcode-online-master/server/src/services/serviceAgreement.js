// 服务购买协议：判断当前套餐是否已购买、生成协议正文、保存签署记录。
import { PLAN_DEFINITIONS } from './subscriptions.js';
import {
  AGREEMENT_REVIEW_STATUSES, CUSTOM_PLAN_CODE, SIGNABLE_PLAN_CODES, buildCustomPlan, buildServiceAgreement, cleanSignature, withSeal,
} from '../../../shared/serviceAgreement.js';
import { HttpError } from '../utils.js';
import { bankAccountFor } from './bankAccount.js';

const PAID_PLAN_CODES = new Set(SIGNABLE_PLAN_CODES);
const asDate = (value) => {
  const time = value ? new Date(String(value).replace(' ', 'T')).getTime() : NaN;
  return Number.isNaN(time) ? null : time;
};

/**
 * 企业当前的套餐状态。
 * purchased：付费套餐在有效期内，或永久免费 SVIP；其余视为未购买，签署协议前需先选套餐。
 * @param row companies 表的行（snake_case），也兼容驼峰字段
 */
export function describePlan(row) {
  const code = row?.plan_code ?? row?.planCode ?? null;
  const definition = code && Object.hasOwn(PLAN_DEFINITIONS, code) ? PLAN_DEFINITIONS[code] : null;
  const expiresAt = row?.plan_expires_at ?? row?.planExpiresAt ?? null;
  const expiresTime = asDate(expiresAt);
  // 到期时间为空视为长期有效（永久免费 SVIP）
  const active = expiresAt == null || (expiresTime != null && expiresTime > Date.now());
  return {
    code,
    name: definition?.name || '未购买套餐',
    price: definition?.price ?? 0,
    unit: definition?.unit || '',
    expiresAt,
    active,
    purchased: Boolean(definition) && active && (code === 'lifetime_free' || PAID_PLAN_CODES.has(code)),
  };
}

export const signablePlans = () => SIGNABLE_PLAN_CODES.map((code) => ({ code, ...PLAN_DEFINITIONS[code] }));

/**
 * 套餐与协议响应按「仅创建人可见价格」裁剪：非创建人保留套餐名 / 状态 / 有效期 / 加购状态，
 * 但移除套餐定价、协议正文（含金额）与签署凭证入口。前端据此隐藏，接口层同时兜底防绕过。
 */
export function maskAgreementPrices(data) {
  const plan = data?.plan ? { ...data.plan } : data?.plan;
  if (plan) {
    delete plan.price;
    delete plan.unit;
  }
  return {
    ...data,
    plan,
    plans: [],
    // 协议记录（编号/套餐/签署人/时间）与套餐共享组（其他企业名称/到期时间）仅创建人可见
    agreements: [],
    planGroup: null,
    latest: null,
    canSign: false,
    canViewPrice: false,
  };
}

/** 审核状态：兼容驼峰 / 下划线字段，未知值按待审核处理，避免误下发盖章版。 */
export function agreementReviewStatus(row) {
  const status = row?.review_status ?? row?.reviewStatus;
  return AGREEMENT_REVIEW_STATUSES.includes(status) ? status : 'pending';
}

/** 对外下发正文：仅后台审核通过时注入电子章；待审核 / 已驳回只返回签署时的正文快照。 */
export function agreementHtmlFor(row) {
  const html = String(row?.content ?? row?.html ?? '');
  return agreementReviewStatus(row) === 'approved' ? withSeal(html) : html;
}

export function serializeAgreementReview(row) {
  return {
    reviewStatus: agreementReviewStatus(row),
    reviewRemark: row?.review_remark || '',
    reviewedAt: row?.reviewed_at || null,
    reviewedByName: row?.reviewed_by_name || null,
  };
}

/**
 * 后台审核协议：只有待审核的协议可审核，驳回必须填原因；
 * 结果只发站内通知给企业创建人 / 管理员与签署人，不重复发邮件。
 */
export async function reviewAgreement({ executor, id, action, remark, reviewerId }) {
  const rows = await executor(
    'SELECT a.*,c.name AS company_name FROM company_agreements a JOIN companies c ON c.id=a.company_id WHERE a.id=? FOR UPDATE',
    [id]);
  if (!rows.length) throw new HttpError(404, '协议不存在');
  const agreement = rows[0];
  if (agreementReviewStatus(agreement) !== 'pending') throw new HttpError(409, '该协议已审核过，不能重复审核');
  const reviewRemark = String(remark || '').trim().slice(0, 500);
  let status;
  let notification;
  if (action === 'approve') {
    status = 'approved';
    notification = {
      title: '服务购买协议审核通过',
      content: `您提交的「${agreement.plan_name}」服务购买协议已审核通过，已加盖乙方电子章，可在「成员与企业 · 服务购买协议」中查看和打印。`,
    };
  } else if (action === 'reject') {
    if (!reviewRemark) throw new HttpError(400, '驳回时请填写原因');
    status = 'rejected';
    notification = {
      title: '服务购买协议未通过审核',
      content: `您提交的「${agreement.plan_name}」服务购买协议未通过审核：${reviewRemark}。请核对后重新签署。`,
    };
  } else {
    throw new HttpError(400, '无效的审核操作');
  }
  await executor(
    'UPDATE company_agreements SET review_status=?,review_remark=?,reviewed_by=?,reviewed_at=NOW() WHERE id=?',
    [status, reviewRemark || null, reviewerId, id]);
  const recipients = await executor(
    "SELECT DISTINCT user_id FROM memberships WHERE company_id=? AND (role IN ('owner','admin') OR user_id=?)",
    [agreement.company_id, agreement.signed_by]);
  for (const user of recipients) {
    await executor('INSERT INTO notifications(user_id,type,title,content,data) VALUES(?,?,?,?,?)',
      [user.user_id, 'system', notification.title, notification.content, JSON.stringify({ kind: 'agreement_review', id })]);
  }
  return { id, status, reviewRemark, notified: recipients.length };
}

/** 套餐费用文字的两种写法（与 shared/serviceAgreement 的 feeText 一致） */
const feeTextOf = (price) => (Number(price) > 0
  ? `人民币 ${Number(price).toLocaleString('zh-CN')} 元（含税）`
  : '免费（费用为零）');

/** 正文快照里的费用文字：付费或免费两种写法之一，修改价格时整句替换 */
const FEE_PATTERN = /人民币 [\d,]+(?:\.\d+)? 元（含税）|免费（费用为零）/;

/**
 * 修改已签协议的套餐价格（管理员）：客户（尤其定制套餐）填错价格时改正。
 * 同步更新正文快照里的费用文字；正文里没有找到费用文字时只改价格，并在结果里标出。
 */
export async function updateAgreementPrice({ executor, id, price }) {
  const rows = await executor('SELECT * FROM company_agreements WHERE id=? FOR UPDATE', [id]);
  if (!rows.length) throw new HttpError(404, '协议不存在');
  const agreement = rows[0];
  const next = Number(price);
  if (!Number.isFinite(next) || next < 0 || next > 9999999.99 || Math.round(next * 100) / 100 !== next) {
    throw new HttpError(400, '价格须为 0 ~ 9,999,999.99 之间、最多两位小数的数字');
  }
  if (next === Number(agreement.plan_price)) throw new HttpError(409, '价格没有变化');
  const content = String(agreement.content || '');
  const contentUpdated = FEE_PATTERN.test(content);
  const nextContent = contentUpdated ? content.replace(FEE_PATTERN, feeTextOf(next)) : content;
  await executor('UPDATE company_agreements SET plan_price=?,content=? WHERE id=?', [next, nextContent, id]);
  return { id, planPrice: next, previousPrice: Number(agreement.plan_price), contentUpdated };
}

/**
 * 签署时对应的套餐：已购买（含永久免费）的固定为当前套餐；否则从付费套餐里选，或选自定义套餐（自填价格与服务期限）。
 * 没选或选了无效套餐返回 null；自定义套餐填得不合法直接报 400。
 *
 * 套餐先于协议开通时（signedForPlan=false），当前套餐的协议价格与服务期限可按实际成交填写：
 * 套餐本身（代码、名称）不变，只调整价格与期限；该套餐已签过协议后固定为套餐定价。
 */
export function resolveAgreementPlan(plan, planCode, custom, signedForPlan = false) {
  if (plan.purchased) {
    const current = { code: plan.code, name: plan.name, price: plan.price, unit: plan.unit, locked: true };
    const provided = custom && (custom.price !== undefined || custom.durationValue !== undefined);
    if (signedForPlan || !provided) return current;
    // 只填了价格（或只填了期限）时，另一项沿用套餐定义（unit 形如「1 年」）
    const [durationValue, durationUnit] = String(plan.unit || '').split(' ');
    const override = buildCustomPlan({ price: plan.price, durationValue, durationUnit, ...custom });
    if (!override) throw new HttpError(400, '协议价格与服务期限请填写正确：价格是非负金额（最多两位小数），服务期限是 1~999 的整数');
    return { ...current, price: override.price, unit: override.unit };
  }
  const code = String(planCode || '').trim();
  if (code === CUSTOM_PLAN_CODE) {
    const picked = buildCustomPlan(custom);
    if (!picked) throw new HttpError(400, '自定义套餐请填写正确的价格（非负金额，最多两位小数）与服务期限');
    return { ...picked, locked: false };
  }
  const picked = signablePlans().find((item) => item.code === code);
  return picked ? { ...picked, locked: false } : null;
}

/** 协议编号：企业 id + 套餐 + 签署日期 + 当天序号，便于核对。 */
async function nextAgreementNo(executor, companyId, planCode) {
  const today = new Date();
  const stamp = `${today.getFullYear()}${String(today.getMonth() + 1).padStart(2, '0')}${String(today.getDate()).padStart(2, '0')}`;
  const prefix = `SA${companyId}-${planCode.toUpperCase()}-${stamp}-`;
  const rows = await executor('SELECT agreement_no FROM company_agreements WHERE company_id=? AND agreement_no LIKE ? ORDER BY agreement_no DESC LIMIT 1',
    [companyId, `${prefix}%`]);
  const serial = rows.length ? Number(String(rows[0].agreement_no).slice(prefix.length)) + 1 : 1;
  return `${prefix}${String(serial).padStart(2, '0')}`;
}

/**
 * 生成并保存一份签署记录。正文在服务端按当时的模板生成快照（甲方手写签名嵌在正文里），前端不参与。
 * @param row       companies 表的行
 * @param signature 甲方在线手写的电子签名（PNG data URL）
 * @returns {Promise<{id:number, html:string, agreementNo:string}|null>} 没有选择有效套餐时为 null
 */
export async function signAgreement({ row, planCode, custom, signerName, signature, userId, ip, executor }) {
  const current = describePlan(row);
  // 已购买套餐：该套餐此前签过协议，就不再允许调整协议价格
  const signedRows = current.purchased
    ? await executor('SELECT id FROM company_agreements WHERE company_id=? AND plan_code=? LIMIT 1', [row.id, current.code])
    : [];
  const plan = resolveAgreementPlan(current, planCode, custom, signedRows.length > 0);
  if (!plan) return null;
  if (!cleanSignature(signature)) throw new HttpError(400, '请完成在线电子签名');
  const signedAt = new Date();
  const agreementNo = await nextAgreementNo(executor, row.id, plan.code);
  const { html } = buildServiceAgreement({
    customer: {
      name: row.name, creditCode: row.credit_code, address: row.address,
      contactPerson: row.contact_person, phone: row.phone, email: row.email,
    },
    plan,
    signing: { signerName, signature, signedAt, agreementNo },
    // 对公收款账户只对该企业被系统管理员开启公开时才写进协议快照
    bankAccount: bankAccountFor(row),
  });
  const result = await executor(
    `INSERT INTO company_agreements(company_id,plan_code,plan_name,plan_price,plan_unit,agreement_no,content,signer_name,signed_by,signed_at,sign_ip,review_status)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
    [row.id, plan.code, plan.name, plan.price, plan.unit, agreementNo, html, signerName, userId, signedAt, ip || null, 'pending']);
  return { id: result.insertId, html, agreementNo, reviewStatus: 'pending' };
}
