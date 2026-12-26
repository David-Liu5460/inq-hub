import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { query } from '../db.js';
import { PREMIUM_ACTIVE_SQL, SUBSCRIPTION_EXPIRED_SQL } from '../services/subscriptions.js';
import { API_TOKEN_DENY_MESSAGES, apiTokenRouteDecision, canManageApiTokens, checkTokenRateLimit, findApiTokenByRaw, forceDraftOnCreate, isApiToken, touchApiToken } from '../services/apiTokens.js';
import { asyncHandler, HttpError, parseJson, randomToken } from '../utils.js';

/** 会话 Cookie 名：bp_token 为登录令牌（HttpOnly，脚本读不到）；bp_csrf 为双提交防伪令牌（脚本需要读取后放进请求头）。 */
export const TOKEN_COOKIE = 'bp_token';
export const CSRF_COOKIE = 'bp_csrf';
export const CSRF_HEADER = 'x-csrf-token';
const TOKEN_MAX_AGE_MS = 7 * 24 * 3600 * 1000;

/**
 * 主超级管理员：邮箱等于 SUPER_ADMIN_EMAIL 的账号（系统初始化时创建，通常是平台创建人）。
 * 该账号不能被封禁 / 取消超级管理员，且是唯一能免登其它超级管理员、重置其它超级管理员密码的账号。
 */
export const isRootSuperuser = (email) => Boolean(config.superAdminEmail) && String(email || '').trim().toLowerCase() === config.superAdminEmail;
export const publicUser = (user) => ({
  id: user.id, email: user.email, name: user.name,
  isSuperuser: Boolean(user.is_superuser), isRootSuperuser: isRootSuperuser(user.email),
});
/**
 * 签发登录令牌。impBy 为发起免登的管理员 id：写进令牌载荷后，「退出免登」接口据此换回管理员自己的身份，
 * 管理员自己的令牌不需要保存在浏览器可读的位置。
 */
export const signToken = (user, { impBy } = {}) => jwt.sign(
  { email: user.email, name: user.name, ...(impBy ? { impBy } : {}) },
  config.jwtSecret, { subject: String(user.id), expiresIn: '7d' });

const cookieOptions = () => ({ httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: TOKEN_MAX_AGE_MS, path: '/' });
/** 登录成功时同时下发登录令牌与 CSRF 双提交令牌。 */
export function setSessionCookies(res, token) {
  res.cookie(TOKEN_COOKIE, token, cookieOptions());
  res.cookie(CSRF_COOKIE, randomToken(), { ...cookieOptions(), httpOnly: false });
}
export function clearSessionCookies(res) {
  res.clearCookie(TOKEN_COOKIE, { path: '/' });
  res.clearCookie(CSRF_COOKIE, { path: '/' });
}

/** 轻量解析请求头里的 Cookie（不引入 cookie-parser）。 */
export function parseCookies(header) {
  const cookies = {};
  for (const part of String(header || '').split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    if (!key) continue;
    try { cookies[key] = decodeURIComponent(part.slice(index + 1).trim()); } catch { cookies[key] = part.slice(index + 1).trim(); }
  }
  return cookies;
}
const STATE_CHANGING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
/**
 * CSRF 判定：仅当身份来自 Cookie 时才需要双提交令牌（浏览器会自动带上 Cookie，第三方站点可伪造请求）；
 * Authorization 头无法被第三方脚本设置，不需要。双提交令牌同时存在于可读 Cookie 与请求头中才算通过。
 */
export function csrfDecision({ method, authVia, csrfCookie, csrfHeader }) {
  if (authVia !== 'cookie' || !STATE_CHANGING.has(String(method || '').toUpperCase())) return true;
  return Boolean(csrfCookie) && csrfCookie === csrfHeader;
}
/** 令牌签发时间早于账号的「令牌失效起始时间」即已吊销（改密 / 重置密码 / 封禁后旧登录态全部失效）。 */
export const isTokenRevoked = (issuedAt, invalidBefore) => invalidBefore != null
  && Number.isFinite(issuedAt) && issuedAt * 1000 < new Date(invalidBefore).getTime();
/**
 * 让某账号的全部登录态失效：此前的所有令牌立即不可用，之后需要重新登录。
 * 时间截断到秒（不用 NOW() 的小数秒，避免同秒内刚签发的新令牌被误杀）。
 */
export async function invalidateUserSessions(userId, executor = query) {
  if (!userId) return;
  await executor(`UPDATE users SET token_invalid_before=DATE_FORMAT(NOW(),'%Y-%m-%d %H:%i:%s') WHERE id=?`, [userId]);
}

/** 请求的完整路径（去掉查询串）：访问令牌的白名单按挂载前的完整路径判断。 */
const requestPath = (req) => String(req.originalUrl || req.url || '').split('?')[0];

/**
 * 访问令牌鉴权（AI 客户端经 MCP 接入）：以创建人的身份访问，但只放行白名单内的产品接口，
 * 且必须是 write 权限才能调用写接口；只能访问创建时所属的企业。
 */
const authenticateApiToken = asyncHandler(async (req, next, token) => {
  const record = await findApiTokenByRaw(token);
  if (!record) throw new HttpError(401, '访问令牌无效、已过期或已被吊销');
  if (!checkTokenRateLimit(record.id)) throw new HttpError(429, '访问令牌调用过于频繁，请稍后再试');
  const denied = apiTokenRouteDecision(req.method, requestPath(req), record.scope);
  if (denied) throw new HttpError(403, API_TOKEN_DENY_MESSAGES[denied]);
  // 没有发布权限的令牌新建产品时一律存为草稿，不会「新建即发布」
  forceDraftOnCreate(req, record.scope);
  const users = await query('SELECT id,email,name,is_superuser,status FROM users WHERE id=?', [record.user_id]);
  if (!users.length || users[0].status !== 'active') throw new HttpError(403, '访问令牌所属账号已停用，请联系企业管理员');
  touchApiToken(record.id, record.last_used_at);
  req.authPayload = { sub: String(record.user_id), apiTokenId: Number(record.id) };
  req.user = {
    id: users[0].id,
    email: users[0].email,
    name: users[0].name,
    isSuperuser: Boolean(users[0].is_superuser),
    isRootSuperuser: isRootSuperuser(users[0].email),
    impersonating: false,
    // 令牌信息：企业校验、审计日志标记「通过令牌调用」都靠它
    apiToken: { id: Number(record.id), name: record.name, scope: record.scope, companyId: Number(record.company_id), raw: token },
  };
  next();
});

/** 校验登录态；JWT 校验与后续业务处理严格分离。 */
export const authenticate = asyncHandler(async (req, res, next) => {
  const headerToken = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (headerToken.startsWith('bpat_')) {
    if (!isApiToken(headerToken)) throw new HttpError(401, '访问令牌格式无效');
    return authenticateApiToken(req, next, headerToken);
  }
  const cookies = headerToken ? {} : parseCookies(req.headers.cookie);
  const token = headerToken || cookies[TOKEN_COOKIE] || '';
  const authVia = headerToken ? 'header' : 'cookie';
  if (!token) throw new HttpError(401, '请先登录');
  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret);
  } catch {
    throw new HttpError(401, '登录已过期，请重新登录');
  }
  const rows = await query('SELECT id,email,name,is_superuser,status,token_invalid_before FROM users WHERE id=?', [Number(payload.sub)]);
  if (!rows.length) throw new HttpError(401, '账号不存在，请重新登录');
  if (rows[0].status !== 'active') {
    // 被封禁的账号一律拒绝。管理员免登已封禁账号时（令牌里带 impBy）在响应里带上免登标记（不带封禁原因，
    // 被封禁账号只会看到「联系系统管理员」的提示）：页面据此显示同样的封禁提示，并提供「返回系统管理员」，不会把管理员困在登录页
    throw new HttpError(401, '账号已被封禁，请联系系统管理员', payload.impBy ? { impersonating: true } : undefined);
  }
  if (isTokenRevoked(payload.iat, rows[0].token_invalid_before)) throw new HttpError(401, '登录已失效，请重新登录');
  // Cookie 会话下的写请求必须带 CSRF 双提交令牌
  if (!csrfDecision({ method: req.method, authVia, csrfCookie: cookies[CSRF_COOKIE], csrfHeader: req.headers[CSRF_HEADER] })) {
    throw new HttpError(403, '请求来源校验失败，请刷新页面后重试');
  }
  req.authPayload = payload;
  req.user = {
    id: rows[0].id,
    email: rows[0].email,
    name: rows[0].name,
    isSuperuser: Boolean(rows[0].is_superuser),
    isRootSuperuser: isRootSuperuser(rows[0].email),
    impersonating: Boolean(payload.impBy),
  };
  next();
});

/**
 * 只校验免登令牌本身，用于「返回系统管理员」：不检查被免登账号的状态与登录态是否已被吊销。
 * 管理员免登已封禁账号时，该账号的登录态按规则是被拒绝的，只能靠令牌里的管理员标识（impBy）换回管理员身份。
 * 要求令牌必须是管理员发起的免登令牌，普通登录令牌不能通过。
 */
export const authenticateImpersonation = asyncHandler(async (req, res, next) => {
  const headerToken = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const cookies = headerToken ? {} : parseCookies(req.headers.cookie);
  const token = headerToken || cookies[TOKEN_COOKIE] || '';
  if (!token) throw new HttpError(401, '请先登录');
  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret);
  } catch {
    throw new HttpError(401, '登录已过期，请重新登录');
  }
  if (!Number.isSafeInteger(Number(payload.impBy)) || Number(payload.impBy) <= 0) throw new HttpError(400, '当前不是免登身份');
  if (!csrfDecision({ method: req.method, authVia: headerToken ? 'header' : 'cookie', csrfCookie: cookies[CSRF_COOKIE], csrfHeader: req.headers[CSRF_HEADER] })) {
    throw new HttpError(403, '请求来源校验失败，请刷新页面后重试');
  }
  req.authPayload = payload;
  req.user = { id: Number(payload.sub) };
  next();
});

/** 加载并校验当前企业成员身份及企业状态。 */
export const companyContext = asyncHandler(async (req, res, next) => {
  const companyId = Number(req.headers['x-company-id']);
  if (!companyId) throw new HttpError(400, '请选择企业');
  // 访问令牌绑定企业：不能拿它去访问创建人所在的其它企业
  if (req.user.apiToken && Number(req.user.apiToken.companyId) !== companyId) {
    throw new HttpError(403, '该访问令牌只能访问创建时所属的企业');
  }
  const rows = await query(
    `SELECT m.company_id,m.role,m.permissions,c.name AS company_name,c.status AS company_status,
      c.plan_code,c.plan_expires_at,${SUBSCRIPTION_EXPIRED_SQL} AS subscription_expired,
      ${PREMIUM_ACTIVE_SQL} AS premium_active
     FROM memberships m JOIN companies c ON c.id=m.company_id
     WHERE m.company_id=? AND m.user_id=?`, [companyId, req.user.id]);
  if (!rows.length) throw new HttpError(403, '您不是该企业成员');
  if (rows[0].company_status !== 'active') throw new HttpError(403, '该企业已被封禁，请联系系统管理员');
  // 创建人的「AI 访问令牌」权限被收回后，其令牌随之不可用（管理员收回权限即切断 AI 客户端访问）
  if (req.user.apiToken && !canManageApiTokens(rows[0].role, parseJson(rows[0].permissions, []))) {
    throw new HttpError(403, '创建该访问令牌的账号已无「AI 访问令牌」权限，令牌不可用');
  }
  req.company = {
    id: companyId,
    name: rows[0].company_name,
    role: rows[0].role,
    permissions: parseJson(rows[0].permissions, []),
    planCode: rows[0].plan_code,
    planExpiresAt: rows[0].plan_expires_at,
    subscriptionExpired: Boolean(rows[0].subscription_expired),
    premiumActive: Boolean(rows[0].premium_active),
  };
  next();
});

export function isAdmin(company) {
  return company.role === 'owner' || company.role === 'admin';
}

/** 仅企业创建人（owner）：套餐价格、在线签约与付费凭证属创建人专属，管理员与成员不可见。 */
export function isOwner(company) {
  return company?.role === 'owner';
}

/** 校验产品操作权限，企业创建人与管理员拥有全部权限。 */
export function requirePermission(permission) {
  return (req, res, next) => {
    if (isAdmin(req.company) || req.company.permissions.includes(permission)) return next();
    return next(new HttpError(403, '缺少该操作权限'));
  };
}

/**
 * 订阅到期后后台产品内容立即只读：登录与后台查看不受影响，
 * 但不允许新增、修改、删除、发布或翻译产品及其附件。
 * 已发布的公开追溯页是否暂停按公开侧口径另行判定（见 subscriptions.js）：只有试用到期且未开通会员的企业暂停。
 */
export function requireActiveSubscription(req, res, next) {
  if (req.company.subscriptionExpired) {
    // 没有付费套餐代码（试用或未设置）即视为「没有开通过会员」
    const trialOnly = !req.company.planCode || req.company.planCode === 'trial';
    return next(new HttpError(403, trialOnly
      ? '免费试用已到期，开通会员后才可以继续编辑；试用到期后已发布的公开档案、二维码与附件暂停访问，开通会员后自动恢复；您仍可登录查看产品，但产品信息当前为只读，不能新增或修改产品信息。'
      : '企业会员已到期，需续费才可以继续编辑；已开通会员的企业公开档案及二维码不受影响，仍可正常访问；您仍可登录查看产品，但产品信息当前为只读，不能新增或修改产品信息。续期后自动恢复。'));
  }
  return next();
}

export function requireAdmin(req, res, next) {
  if (!isAdmin(req.company)) return next(new HttpError(403, '仅企业管理员可执行此操作'));
  return next();
}

/** 仅企业创建人可操作：价格、在线签约与付费凭证。 */
export function requireOwner(req, res, next) {
  if (!isOwner(req.company)) return next(new HttpError(403, '仅企业创建人可执行此操作'));
  return next();
}

/** 按中文批量纠错仅向永久免费 SVIP 套餐开放，与产品列表按钮的可见性保持一致。 */
export function requireSvip(req, res, next) {
  if (req.company.planCode !== 'lifetime_free') return next(new HttpError(403, '按中文批量翻译仅 SVIP 企业可用'));
  return next();
}

/** 仅系统超级管理员可访问全局管理接口。 */
export function requireSuperuser(req, res, next) {
  if (!req.user.isSuperuser) return next(new HttpError(403, '仅超级管理员可执行此操作'));
  return next();
}
