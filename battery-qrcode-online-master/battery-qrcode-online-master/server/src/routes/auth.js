import { Router } from 'express';
import { randomInt } from 'node:crypto';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { query, transaction } from '../db.js';
import { authenticate, authenticateImpersonation, clearSessionCookies, publicUser, setSessionCookies, signToken } from '../middleware/auth.js';
import { codeMail, sendMail } from '../services/mailer.js';
import { createLoginGuard } from '../services/loginGuard.js';
import { PREMIUM_ACTIVE_SQL, SUBSCRIPTION_EXPIRED_SQL } from '../services/subscriptions.js';
import { normalizeThemeConfig } from '../../../shared/traceThemes.js';
import { defaultWatermarkText } from '../../../shared/watermark.js';
import { bankAccountForViewer } from '../services/bankAccount.js';
import { asyncHandler, hashToken, HttpError, isEmail, isStrongPassword, maskEmail, normalizeEmail, optionalText, pageParams, parseJson } from '../utils.js';
import { logEvent } from '../services/auditLog.js';

const router = Router();
const codeLimiter = rateLimit({ windowMs: 60 * 1000, limit: 3, standardHeaders: true, legacyHeaders: false, message: { message: '请求过于频繁，请稍后再试' } });
// 登录防爆破：全局限流（300 次/分钟）对撞库来说太宽。按 IP 限流之外，再按账号统计连续失败次数，达到上限后锁定 15 分钟。
const loginLimiter = rateLimit({ windowMs: 5 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false, message: { message: '登录尝试过于频繁，请稍后再试' } });
const loginGuard = createLoginGuard({ maxFailures: 10, lockMs: 15 * 60 * 1000 });
/** 账号不存在时用于消耗等量哈希计算时间的真实 bcrypt 哈希（不对应任何密码）。 */
const DUMMY_HASH = bcrypt.hashSync(`timing-${randomInt(0, 1 << 30)}`, 12);
const loginKey = (email) => String(email || '').toLowerCase().slice(0, 190);
function assertAccountNotLocked(key) {
  if (!loginGuard.assertNotLocked(key)) throw new HttpError(429, '该账号登录失败次数过多，请 15 分钟后再试或找回密码');
}
const recordLoginFailure = (key) => loginGuard.recordFailure(key);


async function verifyCode(email, purpose, code) {
  const rows = await query(
    'SELECT * FROM email_codes WHERE email=? AND purpose=? AND consumed_at IS NULL AND expires_at>NOW() ORDER BY id DESC LIMIT 1',
    [email, purpose]);
  if (!rows.length || rows[0].attempts >= 5 || rows[0].code_hash !== hashToken(code)) {
    if (rows.length) await query('UPDATE email_codes SET attempts=attempts+1 WHERE id=?', [rows[0].id]);
    throw new HttpError(400, '验证码错误或已过期');
  }
  await query('UPDATE email_codes SET consumed_at=NOW() WHERE id=?', [rows[0].id]);
}

router.post('/email-code', codeLimiter, asyncHandler(async (req, res) => {
  const email = normalizeEmail(req.body.email);
  const purpose = req.body.purpose === 'reset' ? 'reset' : 'register';
  if (!isEmail(email)) throw new HttpError(400, '请输入有效邮箱');
  const users = await query('SELECT id FROM users WHERE email=?', [email]);
  if (purpose === 'register' && users.length) throw new HttpError(409, '该邮箱已注册，请直接登录或找回密码');
  const code = String(randomInt(100000, 1000000));
  await query('UPDATE email_codes SET consumed_at=NOW() WHERE email=? AND purpose=? AND consumed_at IS NULL', [email, purpose]);
  await query('INSERT INTO email_codes(email,purpose,code_hash,expires_at) VALUES(?,?,?,DATE_ADD(NOW(),INTERVAL 10 MINUTE))', [email, purpose, hashToken(code)]);
  await sendMail({ to: email, ...codeMail(code, purpose) });
  res.json({ message: '验证码已发送，10 分钟内有效' });
}));

router.post('/register', asyncHandler(async (req, res) => {
  const email = normalizeEmail(req.body.email);
  const name = String(req.body.name || '').trim();
  if (!isEmail(email) || !name) throw new HttpError(400, '请填写姓名和有效邮箱');
  if (!isStrongPassword(req.body.password)) throw new HttpError(400, '密码至少 8 位，且包含字母和数字');
  // 联系方式选填：手机号或微信号填其一，不做格式限制以避免误伤微信号；留空落库为 NULL
  const contact = optionalText(req.body.contact, 190);
  await verifyCode(email, 'register', String(req.body.code || ''));
  const passwordHash = await bcrypt.hash(req.body.password, 12);
  const result = await transaction(async (tx) => {
    const inserted = await tx.query('INSERT INTO users(email,password_hash,name,contact) VALUES(?,?,?,?)', [email, passwordHash, name, contact]);
    const userId = inserted.insertId;
    if (req.body.inviteToken) {
      const invites = await tx.query(
        `SELECT i.id,i.company_id,c.name AS company_name FROM invitations i JOIN companies c ON c.id=i.company_id
         WHERE i.token=? AND i.email=? AND i.accepted_at IS NULL AND i.expires_at>NOW()`, [req.body.inviteToken, email]);
      if (invites.length) {
        await tx.query(
          'INSERT INTO notifications(user_id,type,title,content,data) VALUES(?,?,?,?,?)',
          [userId, 'invitation', `邀请加入 ${invites[0].company_name}`, '您收到一份企业协作邀请，确认后即可共同管理电池追溯信息。', JSON.stringify({ token: req.body.inviteToken, companyId: invites[0].company_id })]);
      }
    }
    return userId;
  });
  const user = { id: result, email, name };
  // 登录态通过 HttpOnly Cookie 下发，脚本读不到令牌；响应体里的 token 仅供旧版页面 / 接口客户端兼容使用
  const token = signToken(user);
  setSessionCookies(res, token);
  res.status(201).json({ token, user: publicUser(user) });
}));

router.post('/login', loginLimiter, asyncHandler(async (req, res) => {
  const email = normalizeEmail(req.body.email);
  const key = loginKey(email);
  assertAccountNotLocked(key);
  const users = await query('SELECT * FROM users WHERE email=?', [email]);
  if (!users.length || !(await bcrypt.compare(String(req.body.password || ''), users[0].password_hash))) {
    // 账号不存在时同样做一次哈希比较，避免用响应时间判断邮箱是否已注册
    if (!users.length) await bcrypt.compare(String(req.body.password || ''), DUMMY_HASH);
    recordLoginFailure(key);
    throw new HttpError(401, '邮箱或密码错误');
  }
  loginGuard.reset(key);
  const user = users[0];
  if (user.status !== 'active') throw new HttpError(403, '账号已被封禁，请联系系统管理员');
  const token = signToken(user);
  setSessionCookies(res, token);
  logEvent('auth.login', '登录成功', { email: maskEmail(email) }, req);
  res.json({ token, user: publicUser(user) });
}));

router.post('/forgot-password', asyncHandler(async (req, res) => {
  const email = normalizeEmail(req.body.email);
  if (!isStrongPassword(req.body.password)) throw new HttpError(400, '密码至少 8 位，且包含字母和数字');
  await verifyCode(email, 'reset', String(req.body.code || ''));
  logEvent('auth.passwordReset', '通过验证码重置密码', { email: maskEmail(email) }, req);
  await transaction(async (tx) => {
    const result = await tx.query('UPDATE users SET password_hash=? WHERE email=?', [await bcrypt.hash(req.body.password, 12), email]);
    if (!result.affectedRows) throw new HttpError(404, '该邮箱尚未注册');
    // 重置密码后，旧登录态（含可能被盗的）全部失效，需用新密码重新登录
    await tx.query(`UPDATE users SET token_invalid_before=DATE_FORMAT(NOW(),'%Y-%m-%d %H:%i:%s') WHERE email=?`, [email]);
  });
  res.json({ message: '密码已重置，请使用新密码登录' });
}));

/** 退出登录：清掉 HttpOnly 会话 Cookie（只能由服务端清除）。 */
router.post('/logout', authenticate, asyncHandler(async (req, res) => {
  clearSessionCookies(res);
  logEvent('auth.logout', '退出登录', {}, req);
  res.status(204).end();
}));

/**
 * 退出免登、换回管理员自己的身份：当前令牌必须是管理员发起的免登令牌（载荷里带 impBy），
 * 据此重新签发管理员令牌。管理员自己的令牌从未下发给浏览器可读的位置。
 * 用 authenticateImpersonation 而不是 authenticate：被免登的账号可能已被封禁，它的登录态是被拒绝的。
 */
router.post('/exit-impersonation', authenticateImpersonation, asyncHandler(async (req, res) => {
  const adminId = Number(req.authPayload?.impBy);
  if (!Number.isSafeInteger(adminId) || adminId <= 0) throw new HttpError(400, '当前不是免登身份');
  const rows = await query('SELECT id,email,name,is_superuser,status FROM users WHERE id=?', [adminId]);
  const admin = rows[0];
  if (!admin || admin.status !== 'active' || !admin.is_superuser) throw new HttpError(403, '发起免登的管理员账号已不可用，请重新登录');
  const token = signToken(admin);
  setSessionCookies(res, token);
  logEvent('auth.exitImpersonation', '退出免登，恢复管理员身份', { adminId, impersonatedUserId: req.user.id }, req);
  res.json({ token, user: publicUser(admin) });
}));

router.get('/me', authenticate, asyncHandler(async (req, res) => {
  const companies = await query(
    `SELECT c.id,c.name,c.name_en,c.address,c.address_en,c.phone,c.contact_person,c.contact_person_en,c.email,c.website,c.logo_url,c.theme,c.theme_config,
      c.watermark_enabled,c.watermark_text,c.hazard_exclusion_note,c.show_bank_account,
      c.plan_code,c.plan_expires_at,c.premium_expires_at,m.role,m.permissions,
      ${SUBSCRIPTION_EXPIRED_SQL} AS subscription_expired,${PREMIUM_ACTIVE_SQL} AS premium_active FROM memberships m
     JOIN companies c ON c.id=m.company_id WHERE m.user_id=? AND c.status='active' ORDER BY c.name`, [req.user.id]);
  res.json({
    user: req.user,
    companies: companies.map((item) => ({
      ...item,
      permissions: parseJson(item.permissions, []),
      themeConfig: normalizeThemeConfig(parseJson(item.theme_config, null)),
      // 公开档案水印：内容留空时默认取企业中英文名称，与公开页保持一致
      watermarkEnabled: Boolean(item.watermark_enabled),
      watermarkText: String(item.watermark_text || '').trim() || defaultWatermarkText(item.name, item.name_en),
      hazardExclusionNote: item.hazard_exclusion_note == null ? true : Boolean(item.hazard_exclusion_note),
      subscriptionExpired: Boolean(item.subscription_expired),
      premiumActive: Boolean(item.premium_active),
      // 对公收款账户：仅企业创建人可见（付款/续费属创建人职责），管理员与普通成员不下发
      bankAccount: bankAccountForViewer(item, item.role === 'owner'),
    })),
  });
}));

router.get('/notifications', authenticate, asyncHandler(async (req, res) => {
  const { page, pageSize, offset } = pageParams(req.query);
  const [rows, count, unread] = await Promise.all([
    query('SELECT * FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT ? OFFSET ?', [req.user.id, pageSize, offset]),
    query('SELECT COUNT(*) AS total FROM notifications WHERE user_id=?', [req.user.id]),
    query('SELECT COUNT(*) AS total FROM notifications WHERE user_id=? AND read_at IS NULL', [req.user.id]),
  ]);
  res.json({ items: rows.map((row) => ({ ...row, data: parseJson(row.data, {}) })), total: count[0].total, unread: unread[0].total, page, pageSize });
}));

router.post('/notifications/:id/read', authenticate, asyncHandler(async (req, res) => {
  await query('UPDATE notifications SET read_at=NOW() WHERE id=? AND user_id=?', [req.params.id, req.user.id]);
  res.json({ message: '已标记为已读' });
}));

router.post('/notifications/read-all', authenticate, asyncHandler(async (req, res) => {
  await query('UPDATE notifications SET read_at=NOW() WHERE user_id=? AND read_at IS NULL', [req.user.id]);
  res.json({ message: '全部已读' });
}));

export default router;
