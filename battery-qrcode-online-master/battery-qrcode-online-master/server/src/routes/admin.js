import { Router } from 'express';
import bcrypt from 'bcryptjs';
import QRCode from 'qrcode';
import { query, transaction } from '../db.js';
import { authenticate, invalidateUserSessions, isRootSuperuser, publicUser, requireSuperuser, setSessionCookies, signToken } from '../middleware/auth.js';
import { serializeProduct } from '../services/products.js';
import { getAdminProductPreviewData } from '../services/publicTrace.js';
import { normalizePlanCode, normalizePlanExpiryForCode, normalizePremiumExpiresAt, PLAN_DEFINITIONS } from '../services/subscriptions.js';
import { describeRenewal, PAYMENT_PROOF_STATUSES, reviewPaymentProof, serializePaymentProof } from '../services/paymentProofs.js';
import { agreementHtmlFor, reviewAgreement, serializeAgreementReview, updateAgreementPrice } from '../services/serviceAgreement.js';
import { describePlanGroup, leavePlanGroup, listPlanGroupCandidates, setPlanGroupPrimary, sharePlanWith, syncPlanToGroup } from '../services/planGroups.js';
import { asyncHandler, HttpError, isStrongPassword, pageParams, required } from '../utils.js';
import { config } from '../config.js';
import { logEvent } from '../services/auditLog.js';
import { AGREEMENT_REVIEW_STATUSES, AGREEMENT_REVIEW_STATUS_LABELS } from '../../../shared/serviceAgreement.js';

const router = Router();

router.use(authenticate, requireSuperuser);

function pagedQuery(req) {
  const { page, pageSize, offset } = pageParams(req.query);
  const keyword = String(req.query.keyword || '').trim();
  return { page, pageSize, offset, keyword: `%${keyword}%` };
}

router.get('/leads', asyncHandler(async (req, res) => {
  const scope = req.query.scope === 'company' ? 'company' : 'system';
  const { page, pageSize, offset, keyword } = pagedQuery(req);
  if (scope === 'system') {
    const conditions = [];
    const params = [];
    if (String(req.query.keyword || '').trim()) { conditions.push('(company_name LIKE ? OR contact_name LIKE ? OR contact LIKE ? OR message LIKE ?)'); params.push(keyword, keyword, keyword, keyword); }
    if (req.query.source && ['contact', 'demo'].includes(req.query.source)) { conditions.push('source=?'); params.push(req.query.source); }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const [rows, count] = await Promise.all([
      query(`SELECT id,source,company_name,contact_name,contact,phone,plan_code,payment_method,message,email_sent_at,created_at
        FROM system_leads ${where} ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?`, [...params, pageSize, offset]),
      query(`SELECT COUNT(*) AS total FROM system_leads ${where}`, params),
    ]);
    return res.json({ scope, items: rows, total: count[0].total, page, pageSize });
  }
  const conditions = [];
  const params = [];
  if (String(req.query.keyword || '').trim()) { conditions.push('(c.name LIKE ? OR l.name LIKE ? OR l.email LIKE ? OR l.phone LIKE ? OR l.company_name LIKE ? OR l.message LIKE ?)'); params.push(keyword, keyword, keyword, keyword, keyword, keyword); }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const [rows, count] = await Promise.all([
    query(`SELECT l.id,c.name AS company_name,l.product_id,l.trace_id,l.name,l.email,l.phone,l.company_name AS lead_company_name,
      l.message,l.recipient_email,l.email_sent_at,l.created_at,p.product_name,p.model,t.token AS trace_token
      FROM consultation_leads l
      JOIN companies c ON c.id=l.company_id
      LEFT JOIN products p ON p.id=l.product_id
      LEFT JOIN traces t ON t.id=l.trace_id
      ${where} ORDER BY l.created_at DESC,l.id DESC LIMIT ? OFFSET ?`, [...params, pageSize, offset]),
    query(`SELECT COUNT(*) AS total FROM consultation_leads l JOIN companies c ON c.id=l.company_id ${where}`, params),
  ]);
  res.json({ scope, items: rows, total: count[0].total, page, pageSize });
}));

router.get('/overview', asyncHandler(async (req, res) => {
  const [users, companies, products] = await Promise.all([
    query("SELECT COUNT(*) AS total,SUM(status='banned') AS banned FROM users"),
    query("SELECT COUNT(*) AS total,SUM(status='banned') AS banned FROM companies"),
    query("SELECT COUNT(*) AS total,SUM(status='published') AS published,SUM(offline_at IS NOT NULL) AS offline FROM products WHERE deleted_at IS NULL"),
  ]);
  // 迁移未执行时表还不存在：统计卡片显示 0，不影响系统管理页其它数据
  res.json({
    users: users[0], companies: companies[0], products: products[0],
    paymentProofs: await query("SELECT COUNT(*) AS pending FROM payment_proofs WHERE status='pending'").then((rows) => rows[0]).catch(() => ({ pending: 0 })),
    // 服务购买协议：累计份数、本月签署份数与待审核份数
    agreements: await query("SELECT COUNT(*) AS total,COALESCE(SUM(signed_at>=DATE_FORMAT(NOW(),'%Y-%m-01')),0) AS month,COALESCE(SUM(review_status='pending'),0) AS pending FROM company_agreements")
      .then((rows) => rows[0]).catch(() => ({ total: 0, month: 0, pending: 0 })),
  });
}));

/**
 * 已签署协议的列表 / 导出共用筛选条件：按企业名称、协议编号、签署人姓名、签署账号搜索，按套餐筛选，或只看某一家企业。
 */
function agreementFilters(req) {
  const { page, pageSize, offset, keyword } = pagedQuery(req);
  const conditions = [];
  const params = [];
  if (String(req.query.keyword || '').trim()) {
    conditions.push('(c.name LIKE ? OR a.agreement_no LIKE ? OR a.signer_name LIKE ? OR u.name LIKE ? OR u.email LIKE ?)');
    params.push(keyword, keyword, keyword, keyword, keyword);
  }
  const planCode = String(req.query.planCode || '').trim();
  if (planCode) { conditions.push('a.plan_code=?'); params.push(planCode); }
  const companyId = Number(req.query.companyId);
  if (Number.isSafeInteger(companyId) && companyId > 0) { conditions.push('a.company_id=?'); params.push(companyId); }
  if (AGREEMENT_REVIEW_STATUSES.includes(req.query.status)) { conditions.push('a.review_status=?'); params.push(req.query.status); }
  return { page, pageSize, offset, conditions, params };
}

/** 协议列表查询：extra 为需要额外取出的列（如正文 a.content），正文较大，列表接口默认不取。 */
const agreementListSql = (extra = '') => `SELECT a.id,a.company_id,a.plan_code,a.plan_name,a.plan_price,a.plan_unit,a.agreement_no,
  a.signer_name,a.signed_at,a.sign_ip,a.review_status,a.review_remark,a.reviewed_at,
  c.name AS company_name,c.status AS company_status,
  u.name AS signed_by_name,u.email AS signed_by_email,r.name AS reviewed_by_name${extra}
  FROM company_agreements a JOIN companies c ON c.id=a.company_id
  LEFT JOIN users u ON u.id=a.signed_by LEFT JOIN users r ON r.id=a.reviewed_by`;

const serializeAgreement = (row) => ({
  id: Number(row.id),
  companyId: Number(row.company_id),
  companyName: row.company_name || '',
  companyStatus: row.company_status,
  planCode: row.plan_code,
  planName: row.plan_name,
  planPrice: Number(row.plan_price),
  planUnit: row.plan_unit,
  agreementNo: row.agreement_no,
  signerName: row.signer_name,
  signedByName: row.signed_by_name || '',
  signedByEmail: row.signed_by_email || '',
  signedAt: row.signed_at,
  signIp: row.sign_ip || '',
  ...serializeAgreementReview(row),
});

/** 已签署的服务购买协议（全平台）：一行一份协议，可按协议编号查看签署时的正文快照。 */
router.get('/agreements', asyncHandler(async (req, res) => {
  const { page, pageSize, offset, conditions, params } = agreementFilters(req);
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const [rows, count, plans] = await Promise.all([
    query(`${agreementListSql()} ${where} ORDER BY a.id DESC LIMIT ? OFFSET ?`, [...params, pageSize, offset]),
    query(`SELECT COUNT(*) AS total FROM company_agreements a JOIN companies c ON c.id=a.company_id
      LEFT JOIN users u ON u.id=a.signed_by ${where}`, params),
    query('SELECT plan_code,MAX(plan_name) AS plan_name,COUNT(*) AS total FROM company_agreements GROUP BY plan_code ORDER BY total DESC,plan_code'),
  ]);
  res.json({
    items: rows.map(serializeAgreement),
    // 筛选项按实际签过的套餐生成，新增套餐或定制套餐不需要改前端
    plans: plans.map((row) => ({ code: row.plan_code, name: row.plan_name, total: Number(row.total) })),
    total: count[0].total, page, pageSize,
  });
}));

/** 导出当前筛选条件下的全部已签署协议（CSV，带 BOM，可直接用 Excel 打开）；上限 10000 行。 */
router.get('/agreements/export', asyncHandler(async (req, res) => {
  const { conditions, params } = agreementFilters(req);
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = await query(`${agreementListSql()} ${where} ORDER BY a.id DESC LIMIT 10000`, params);
  const time = (value) => (value ? String(value).replace('T', ' ').slice(0, 19) : '');
  const lines = [
    ['企业', '协议编号', '套餐', '套餐价格（元）', '服务期限', '签署人', '签署账号', '签署时间', '签署 IP', '审核状态', '审核意见', '审核人', '审核时间'],
    ...rows.map((item) => {
      const row = serializeAgreement(item);
      return [row.companyName, row.agreementNo, row.planName, row.planPrice.toFixed(2), row.planUnit,
        row.signerName, row.signedByEmail || row.signedByName, time(row.signedAt), row.signIp,
        AGREEMENT_REVIEW_STATUS_LABELS[row.reviewStatus] || row.reviewStatus, row.reviewRemark,
        row.reviewedByName || '', time(row.reviewedAt)];
    }),
  ];
  // 企业名称、签署人等由用户填写：以 = + - @ 开头的内容前面加一个单引号，避免 Excel 把它当作公式执行
  const cell = (value) => {
    const text = String(value ?? '');
    const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="agreements.csv"');
  res.send(`\uFEFF${lines.map((cells) => cells.map(cell).join(',')).join('\r\n')}`);
}));

/** 某一份已签署协议：签署信息、审核结果与正文快照；仅审核通过时正文带乙方电子章。 */
router.get('/agreements/:id', asyncHandler(async (req, res) => {
  const rows = await query(`${agreementListSql(',a.content')} WHERE a.id=? LIMIT 1`, [Number(req.params.id)]);
  if (!rows.length) throw new HttpError(404, '协议不存在');
  res.json({ ...serializeAgreement(rows[0]), html: agreementHtmlFor(rows[0]) });
}));

/** 修改已签协议的套餐价格：客户（尤其定制套餐）填错价格时改正，正文快照里的费用文字同步更新。 */
router.put('/agreements/:id/price', asyncHandler(async (req, res) => {
  const result = await transaction((tx) => updateAgreementPrice({ executor: tx.query, id: Number(req.params.id), price: req.body?.price }));
  logEvent('admin.agreement.updatePrice', '修改协议套餐价格', { agreementId: result.id, previousPrice: result.previousPrice, planPrice: result.planPrice, contentUpdated: result.contentUpdated }, req);
  res.json({
    ...result,
    message: result.contentUpdated ? '价格与协议正文已更新' : '价格已更新；但协议正文里没有找到费用文字，请打开协议核对',
  });
}));

/** 后台审核服务购买协议：通过后才下发盖章版；驳回必须填写原因。 */
router.put('/agreements/:id/review', asyncHandler(async (req, res) => {
  const result = await transaction((tx) => reviewAgreement({
    executor: tx.query, id: Number(req.params.id), action: req.body?.action,
    remark: req.body?.remark, reviewerId: req.user.id,
  }));
  res.json({
    ...result,
    message: result.status === 'approved' ? '已通过，企业现在可以查看和打印盖章版协议' : '已驳回，并已通知企业重新核对',
  });
}));

// 付费审核：企业提交的付款截图。默认列出待审核的，可按状态与企业/提交人筛选。
router.get('/payment-proofs', asyncHandler(async (req, res) => {
  const { page, pageSize, offset, keyword } = pagedQuery(req);
  const conditions = [];
  const params = [];
  if (PAYMENT_PROOF_STATUSES.includes(req.query.status)) { conditions.push('p.status=?'); params.push(req.query.status); }
  else conditions.push("p.status='pending'");
  if (String(req.query.keyword || '').trim()) { conditions.push('(c.name LIKE ? OR u.email LIKE ?)'); params.push(keyword, keyword); }
  const where = `WHERE ${conditions.join(' AND ')}`;
  const [rows, count] = await Promise.all([
    query(
      `SELECT p.*,c.name AS company_name,u.name AS submitted_by_name,u.email AS submitted_by_email,r.name AS reviewed_by_name
       FROM payment_proofs p JOIN companies c ON c.id=p.company_id
       LEFT JOIN users u ON u.id=p.submitted_by LEFT JOIN users r ON r.id=p.reviewed_by ${where}
       ORDER BY p.id DESC LIMIT ? OFFSET ?`, [...params, pageSize, offset]),
    query(`SELECT COUNT(*) AS total FROM payment_proofs p JOIN companies c ON c.id=p.company_id
       LEFT JOIN users u ON u.id=p.submitted_by ${where}`, params),
  ]);
  res.json({ items: rows.map(serializePaymentProof), total: count[0].total, page, pageSize });
}));

/** 审核弹窗用的参考信息：企业当前套餐与建议到期时间。 */
router.get('/payment-proofs/:id/renewal', asyncHandler(async (req, res) => {
  const renewal = await describeRenewal(query, Number(req.params.id));
  if (!renewal) throw new HttpError(404, '付费凭证不存在');
  res.json(renewal);
}));

/**
 * 审核付费凭证：通过即开通或续费所选套餐（默认按续费规则计算到期时间，管理员可改）；
 * 驳回必须填写原因。两者都给提交人与企业管理员发站内通知，不发邮件。
 */
router.put('/payment-proofs/:id/review', asyncHandler(async (req, res) => {
  const action = req.body?.action;
  const result = await transaction((tx) => reviewPaymentProof({
    executor: tx.query, id: Number(req.params.id), action, remark: req.body?.remark,
    planExpiresAt: req.body?.planExpiresAt, reviewerId: req.user.id,
  }));
  res.json({
    ...result,
    message: action === 'approve'
      ? `已通过，套餐已开通${result.planExpiresAt ? `至 ${String(result.planExpiresAt).slice(0, 16)}` : ''}，并已通知企业管理员`
      : '已驳回，并已通知企业管理员',
  });
}));

router.get('/users', asyncHandler(async (req, res) => {
  const { page, pageSize, offset, keyword } = pagedQuery(req);
  const conditions = [];
  const params = [];
  if (String(req.query.keyword || '').trim()) { conditions.push('(u.email LIKE ? OR u.name LIKE ?)'); params.push(keyword, keyword); }
  if (req.query.status && ['active', 'banned'].includes(req.query.status)) { conditions.push('u.status=?'); params.push(req.query.status); }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const [rows, count] = await Promise.all([
    query(`SELECT u.id,u.email,u.name,u.contact,u.is_superuser,u.status,u.ban_reason,u.created_at,
      COUNT(DISTINCT m.company_id) AS company_count FROM users u
      LEFT JOIN memberships m ON m.user_id=u.id ${where}
      GROUP BY u.id ORDER BY u.is_superuser DESC,u.id DESC LIMIT ? OFFSET ?`, [...params, pageSize, offset]),
    query(`SELECT COUNT(*) AS total FROM users u ${where}`, params),
  ]);
  // 「加入企业」列展示具体企业名：按本页账号批量取所属企业与角色
  const memberships = rows.length ? await query(
    `SELECT m.user_id,c.id,c.name,c.status,m.role FROM memberships m
     JOIN companies c ON c.id=m.company_id WHERE m.user_id IN (${rows.map(() => '?').join(',')})
     ORDER BY FIELD(m.role,'owner','admin','member'),c.id`,
    rows.map((row) => row.id)) : [];
  const companiesByUser = new Map();
  for (const item of memberships) {
    if (!companiesByUser.has(item.user_id)) companiesByUser.set(item.user_id, []);
    companiesByUser.get(item.user_id).push({ id: item.id, name: item.name, status: item.status, role: item.role });
  }
  res.json({
    items: rows.map((row) => ({ ...row, is_root_superuser: isRootSuperuser(row.email), companies: companiesByUser.get(row.id) || [] })),
    total: count[0].total, page, pageSize,
  });
}));

router.post('/users/:id/impersonate', asyncHandler(async (req, res) => {
  const targetId = Number(req.params.id);
  if (!Number.isInteger(targetId) || targetId <= 0) throw new HttpError(400, '无效账号');
  const rows = await query('SELECT id,email,name,is_superuser,status FROM users WHERE id=?', [targetId]);
  if (!rows.length) throw new HttpError(404, '账号不存在');
  const target = rows[0];
  // 主超级管理员账号不能被任何人免登；其它超级管理员只能由主超级管理员免登
  if (isRootSuperuser(target.email)) throw new HttpError(400, '主超级管理员账号不能被免登');
  if (target.is_superuser && !req.user.isRootSuperuser) throw new HttpError(400, '只有主超级管理员可以免登其它超级管理员账号');
  // 已封禁的账号也可以免登：管理员借此确认封禁已生效，并看到该账号访问系统时被拒绝的封禁提示（只提示联系系统管理员，不显示封禁原因）。
  // 被免登账号的请求仍按封禁规则一律拒绝（见 middleware/auth.js），只是响应里会带上免登标记，
  // 页面据此提供「返回系统管理员」
  const banned = target.status !== 'active';
  // 免登令牌带 impBy（发起管理员 id）：HttpOnly Cookie 下管理员自己的令牌不下发到浏览器，
  // 「返回系统管理员」由令牌载荷换回，见 POST /api/auth/exit-impersonation
  const token = signToken(target, { impBy: req.user.id });
  setSessionCookies(res, token);
  logEvent('auth.impersonate', banned ? '管理员免登进入已封禁账号（检查封禁效果）' : '管理员免登进入企业账号', { targetUserId: target.id, targetName: target.name, targetEmail: target.email, banned }, req, 'WARN');
  res.json({ token, user: publicUser(target), banned });
}));

router.put('/users/:id/status', asyncHandler(async (req, res) => {
  const ban = req.body.action === 'ban';
  if (!ban && req.body.action !== 'unban') throw new HttpError(400, '无效操作');
  const targetId = Number(req.params.id);
  if (targetId === req.user.id) throw new HttpError(400, '不能封禁当前登录的超级管理员');
  const rows = await query('SELECT is_superuser FROM users WHERE id=?', [targetId]);
  if (!rows.length) throw new HttpError(404, '账号不存在');
  if (rows[0].is_superuser) throw new HttpError(400, '不能封禁超级管理员');
  const reason = ban ? required(req.body.reason, '请填写封禁原因') : null;
  await query('UPDATE users SET status=?,ban_reason=? WHERE id=?', [ban ? 'banned' : 'active', reason, targetId]);
  // 封禁即吊销该账号全部登录态；解封后旧令牌也不会恢复，需要重新登录
  await invalidateUserSessions(targetId);
  res.json({ message: ban ? '账号已封禁，现有登录态已失效' : '账号已解封，该账号需重新登录' });
}));

// 超级管理员重置任意账号密码；不允许重置其他超级管理员
router.put('/users/:id/password', asyncHandler(async (req, res) => {
  const targetId = Number(req.params.id);
  if (!Number.isInteger(targetId) || targetId <= 0) throw new HttpError(400, '无效账号');
  if (!isStrongPassword(req.body.password)) throw new HttpError(400, '密码至少 8 位，且包含字母和数字');
  const rows = await query('SELECT id,email,is_superuser FROM users WHERE id=?', [targetId]);
  if (!rows.length) throw new HttpError(404, '账号不存在');
  // 主超级管理员的密码只能本人重置；其它超级管理员的密码主超级管理员可重置
  if (rows[0].is_superuser && rows[0].id !== req.user.id && !(req.user.isRootSuperuser && !isRootSuperuser(rows[0].email))) {
    throw new HttpError(400, '不能重置其他超级管理员的密码');
  }
  await query('UPDATE users SET password_hash=? WHERE id=?', [await bcrypt.hash(req.body.password, 12), targetId]);
  // 重置后该账号的旧登录态全部失效，只能用新密码重新登录
  await invalidateUserSessions(targetId);
  res.json({ message: '密码已重置，该账号现有登录态已失效，可使用新密码登录' });
}));

/**
 * 设置 / 取消超级管理员（仅超级管理员可操作），支持多个系统管理员。
 * 规则：不能取消自己的超级管理员身份（避免误操作后失去管理入口）；不能取消最后一位超级管理员；封禁账号不能设为超级管理员。
 */
router.put('/users/:id/superuser', asyncHandler(async (req, res) => {
  const grant = req.body.action === 'grant';
  if (!grant && req.body.action !== 'revoke') throw new HttpError(400, '无效操作');
  const targetId = Number(req.params.id);
  if (!Number.isInteger(targetId) || targetId <= 0) throw new HttpError(400, '无效账号');
  const result = await transaction(async (tx) => {
    const rows = await tx.query('SELECT id,email,name,status,is_superuser FROM users WHERE id=? FOR UPDATE', [targetId]);
    if (!rows.length) throw new HttpError(404, '账号不存在');
    const target = rows[0];
    if (grant) {
      if (target.status !== 'active') throw new HttpError(400, '封禁账号不能设为超级管理员，请先解封');
      if (target.is_superuser) return { already: true };
      await tx.query('UPDATE users SET is_superuser=1 WHERE id=?', [targetId]);
      return { already: false };
    }
    if (isRootSuperuser(target.email)) throw new HttpError(400, '主超级管理员账号不能取消超级管理员身份');
    if (targetId === req.user.id) throw new HttpError(400, '不能取消自己的超级管理员身份，请由其他超级管理员操作');
    if (!target.is_superuser) return { already: true };
    const [count] = await tx.query('SELECT COUNT(*) AS total FROM users WHERE is_superuser=1');
    if (Number(count.total) <= 1) throw new HttpError(400, '系统至少需要保留一位超级管理员');
    await tx.query('UPDATE users SET is_superuser=0 WHERE id=?', [targetId]);
    return { already: false };
  });
  res.json({
    message: result.already ? '该账号已是当前状态' : (grant ? '已设为超级管理员，该账号可进入系统管理' : '已取消超级管理员，该账号的现有登录态保持有效但不再拥有系统管理权限'),
  });
}));

router.get('/companies', asyncHandler(async (req, res) => {
  const { page, pageSize, offset, keyword } = pagedQuery(req);
  const conditions = [];
  const params = [];
  if (String(req.query.keyword || '').trim()) { conditions.push('(c.name LIKE ? OR c.name_en LIKE ? OR u.email LIKE ?)'); params.push(keyword, keyword, keyword); }
  if (req.query.status && ['active', 'banned'].includes(req.query.status)) { conditions.push('c.status=?'); params.push(req.query.status); }
  // 服务状态：有效（含永久免费）/ 7 天内到期 / 已到期 / 未设置套餐，便于找出需要提醒续费的企业
  const PLAN_STATE_SQL = {
    active: "c.plan_code IS NOT NULL AND (c.plan_code='lifetime_free' OR c.plan_expires_at>NOW())",
    expiring: "c.plan_code IS NOT NULL AND c.plan_code<>'lifetime_free' AND c.plan_expires_at>NOW() AND c.plan_expires_at<=DATE_ADD(NOW(),INTERVAL 7 DAY)",
    expired: "c.plan_code IS NOT NULL AND c.plan_code<>'lifetime_free' AND c.plan_expires_at<=NOW()",
    none: 'c.plan_code IS NULL',
  };
  if (PLAN_STATE_SQL[req.query.planState]) conditions.push(PLAN_STATE_SQL[req.query.planState]);
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const [rows, count] = await Promise.all([
    query(`SELECT c.id,c.name,c.name_en,c.status,c.ban_reason,c.plan_code,c.plan_expires_at,c.premium_expires_at,c.plan_group_id,c.show_bank_account,c.created_at,u.name AS creator_name,u.email AS creator_email,
      (SELECT COUNT(*) FROM memberships m WHERE m.company_id=c.id) AS member_count,
      (SELECT COUNT(*) FROM products p WHERE p.company_id=c.id AND p.deleted_at IS NULL) AS product_count
      FROM companies c JOIN users u ON u.id=c.created_by ${where}
      ORDER BY c.id DESC LIMIT ? OFFSET ?`, [...params, pageSize, offset]),
    query(`SELECT COUNT(*) AS total FROM companies c JOIN users u ON u.id=c.created_by ${where}`, params),
  ]);
  res.json({ items: rows, total: count[0].total, page, pageSize });
}));

// 企业列表「成员 / 产品」列下钻：悬停数字时按需分页加载该企业的成员或产品明细。
// ?kind=members|products&page=1&pageSize=10，返回 { items, total, page, pageSize }
router.get('/companies/:id/overview', asyncHandler(async (req, res) => {
  const [company] = await query('SELECT id FROM companies WHERE id=?', [req.params.id]);
  if (!company) throw new HttpError(404, '企业不存在');
  const definitions = {
    members: {
      rows: `SELECT u.id,u.name,u.email,u.is_superuser,u.status,m.role,m.created_at AS joined_at FROM memberships m
        JOIN users u ON u.id=m.user_id WHERE m.company_id=?
        ORDER BY FIELD(m.role,'owner','admin','member'),u.id LIMIT ? OFFSET ?`,
      count: 'SELECT COUNT(*) AS total FROM memberships WHERE company_id=?',
    },
    products: {
      rows: `SELECT id,product_name,model,status,offline_at,updated_at FROM products
        WHERE company_id=? AND deleted_at IS NULL ORDER BY updated_at DESC,id DESC LIMIT ? OFFSET ?`,
      count: 'SELECT COUNT(*) AS total FROM products WHERE company_id=? AND deleted_at IS NULL',
    },
  };
  const definition = definitions[req.query.kind];
  if (!definition) throw new HttpError(400, '无效的明细类型');
  const page = Math.max(1, Math.floor(Number(req.query.page) || 1));
  const pageSize = Math.min(50, Math.max(1, Math.floor(Number(req.query.pageSize) || 10)));
  const offset = (page - 1) * pageSize;
  const [items, counts] = await Promise.all([
    query(definition.rows, [company.id, pageSize, offset]),
    query(definition.count, [company.id]),
  ]);
  res.json({ items, total: counts[0].total, page, pageSize });
}));

router.put('/companies/:id/status', asyncHandler(async (req, res) => {
  const ban = req.body.action === 'ban';
  if (!ban && req.body.action !== 'unban') throw new HttpError(400, '无效操作');
  const reason = ban ? required(req.body.reason, '请填写封禁原因') : null;
  const result = await query('UPDATE companies SET status=?,ban_reason=? WHERE id=?', [ban ? 'banned' : 'active', reason, req.params.id]);
  if (!result.affectedRows) throw new HttpError(404, '企业不存在');
  res.json({ message: ban ? '企业已封禁，成员操作与公开追溯页已关闭' : '企业已解封' });
}));

router.put('/companies/:id/plan', asyncHandler(async (req, res) => {
  const planCode = normalizePlanCode(req.body.planCode);
  const planExpiresAt = normalizePlanExpiryForCode(planCode, req.body.planExpiresAt);
  const premiumExpiresAt = normalizePremiumExpiresAt(req.body.premiumExpiresAt);
  const synced = await transaction(async (tx) => {
    const result = await tx.query('UPDATE companies SET plan_code=?,plan_expires_at=?,premium_expires_at=? WHERE id=?',
      [planCode, planExpiresAt, premiumExpiresAt, req.params.id]);
    if (!result.affectedRows) throw new HttpError(404, '企业不存在');
    // 套餐共享组：组内任何一家改套餐都同步到其它公司
    return syncPlanToGroup(tx.query, req.params.id);
  });
  res.json({
    planCode, planExpiresAt, premiumExpiresAt, syncedCompanies: synced,
    message: `${planCode === 'lifetime_free' ? '已设置为永久免费 SVIP，无需续期' : `企业套餐已更新为${PLAN_DEFINITIONS[planCode].name}，到期时间已保存`}${premiumExpiresAt ? '；高级功能已开通' : '；高级功能已关闭'}${synced ? `；已同步到共享组的其它 ${synced} 家公司` : ''}`,
  });
}));

/**
 * 对公收款账户公开开关：默认不对任何企业公开；开启后，该企业的成员才能在「付费凭证」和付费套餐的服务购买协议里看到账户。
 * 企业成员下次加载企业信息（刷新页面）后生效；此前已签署的协议是当时的正文快照，不受影响。
 */
router.put('/companies/:id/bank-account', asyncHandler(async (req, res) => {
  const show = req.body?.show === true || req.body?.show === 1 || req.body?.show === '1';
  // 先确认企业存在：重复提交同一状态时 UPDATE 的 affectedRows 可能为 0，不能据此判断企业不存在
  const [company] = await query('SELECT id,name FROM companies WHERE id=?', [req.params.id]);
  if (!company) throw new HttpError(404, '企业不存在');
  await query('UPDATE companies SET show_bank_account=? WHERE id=?', [show ? 1 : 0, req.params.id]);
  logEvent('company.bankAccount', show ? '开启企业对公账户公开' : '关闭企业对公账户公开', { companyId: company.id, companyName: company.name, show }, req, 'WARN');
  res.json({ showBankAccount: show, message: show ? '已开启：该企业成员刷新页面后可在「付费凭证」和服务购买协议里看到对公收款账户' : '已关闭：该企业成员刷新页面后不再显示对公收款账户' });
}));

/**
 * 套餐共享组：系统管理员把多家公司配成一组共用一份套餐（公司数不设上限），其中一家为主公司（改套餐自动同步）。
 * 企业创建人只能查看，不能自行配置。
 */
router.get('/companies/:id/plan-group', asyncHandler(async (req, res) => {
  res.json({ group: await describePlanGroup(query, req.params.id) });
}));

router.get('/companies/:id/plan-group/candidates', asyncHandler(async (req, res) => {
  res.json({ items: await listPlanGroupCandidates(query, { companyId: req.params.id, keyword: req.query.keyword }) });
}));

// 把本公司加入 primaryCompanyId 的共享组（主公司尚无组时新建）
router.post('/companies/:id/plan-group', asyncHandler(async (req, res) => {
  const primaryCompanyId = Number(req.body.primaryCompanyId);
  if (!Number.isInteger(primaryCompanyId) || primaryCompanyId <= 0) throw new HttpError(400, '请选择主公司');
  const joined = await transaction((tx) => sharePlanWith(tx.query, { companyId: req.params.id, primaryCompanyId, userId: req.user.id }));
  res.json({ groupId: joined.groupId, group: await describePlanGroup(query, req.params.id), message: '已加入套餐共享组，套餐已与主公司同步' });
}));

// 退出共享组：保留当前套餐直到到期
router.delete('/companies/:id/plan-group', asyncHandler(async (req, res) => {
  const left = await transaction((tx) => leavePlanGroup(tx.query, req.params.id));
  res.json({ ...left, message: '已退出套餐共享组，当前套餐保留至到期，不再跟随同步' });
}));

router.put('/plan-groups/:groupId/primary', asyncHandler(async (req, res) => {
  const companyId = Number(req.body.companyId);
  if (!Number.isInteger(companyId) || companyId <= 0) throw new HttpError(400, '请选择主公司');
  const group = await transaction((tx) => setPlanGroupPrimary(tx.query, { groupId: req.params.groupId, companyId }));
  res.json({ group, message: '主公司已更新' });
}));

router.get('/products', asyncHandler(async (req, res) => {
  const { page, pageSize, offset, keyword } = pagedQuery(req);
  const conditions = ['p.deleted_at IS NULL'];
  const params = [];
  if (String(req.query.keyword || '').trim()) { conditions.push('(p.model LIKE ? OR p.product_name LIKE ? OR p.batch_no LIKE ? OR c.name LIKE ?)'); params.push(keyword, keyword, keyword, keyword); }
  if (req.query.status && ['draft', 'pending', 'published'].includes(req.query.status)) { conditions.push('p.status=?'); params.push(req.query.status); }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const [rows, count] = await Promise.all([
    query(`SELECT p.id,p.company_id,p.product_name,p.model,p.batch_no,p.status,p.review_status,
      p.offline_at,p.offline_reason,p.published_at,p.updated_at,c.name AS company_name,
      (SELECT COALESCE(SUM(t.total_views),0) FROM traces t WHERE t.product_id=p.id) AS total_views,
      (SELECT t.token FROM traces t WHERE t.product_id=p.id ORDER BY t.id DESC LIMIT 1) AS trace_token
      FROM products p JOIN companies c ON c.id=p.company_id ${where}
      ORDER BY p.updated_at DESC,p.id DESC LIMIT ? OFFSET ?`, [...params, pageSize, offset]),
    query(`SELECT COUNT(*) AS total FROM products p JOIN companies c ON c.id=p.company_id ${where}`, params),
  ]);
  res.json({
    items: rows.map((row) => ({ ...serializeProduct(row), traceToken: row.trace_token || null, traceUrl: row.trace_token ? `${config.appUrl}/trace/${row.trace_token}` : null })),
    total: count[0].total, page, pageSize,
  });
}));

// 产品治理：生成该产品公开档案链接的二维码（取最近一条追溯链接）
router.get('/products/:id/qrcode', asyncHandler(async (req, res) => {
  const rows = await query('SELECT token FROM traces WHERE product_id=? ORDER BY id DESC LIMIT 1', [req.params.id]);
  if (!rows.length) throw new HttpError(404, '该产品还没有公开档案链接，请在「产品信息」列表展开该产品，于「发布二维码」面板中生成');
  const url = `${config.appUrl}/trace/${rows[0].token}`;
  const dataUrl = await QRCode.toDataURL(url, { width: 640, margin: 2, color: { dark: '#14251d', light: '#ffffff' }, errorCorrectionLevel: 'M' });
  res.json({ dataUrl, url });
}));

router.get('/products/:id/preview', asyncHandler(async (req, res) => {
  const data = await getAdminProductPreviewData(req.params.id);
  res.json(data);
}));

router.put('/products/:id/offline', asyncHandler(async (req, res) => {
  const reason = required(req.body.reason, '请填写下线原因');
  const result = await query(
    `UPDATE products SET status='draft',review_status='unreviewed',published_at=NULL,
     offline_by=?,offline_at=NOW(),offline_reason=? WHERE id=? AND status='published'`,
    [req.user.id, reason, req.params.id]);
  if (!result.affectedRows) throw new HttpError(400, '仅已发布产品可执行强制下线');
  res.json({ message: '产品已强制下线，全部公开二维码已停止访问' });
}));

export default router;
