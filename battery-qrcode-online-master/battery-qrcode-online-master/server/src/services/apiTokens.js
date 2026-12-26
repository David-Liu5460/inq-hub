import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';
import { query } from '../db.js';
import { config } from '../config.js';
import { HttpError } from '../utils.js';

/**
 * 令牌的可逆加密存储：为了能在后台随时「复制 MCP 配置」（直接粘贴给 AI 工具，请求头里要有令牌明文），
 * 除了 SHA-256 之外再存一份加密后的明文。密钥由服务端 JWT_SECRET 经 HKDF 派生，不新增配置项；
 * 数据库单独泄露时拿不到令牌。鉴权仍然只走哈希，不依赖这把密钥。
 */
const TOKEN_STORAGE_INFO = 'battery-qrcode-api-token-storage-v1';
let storageKeyCache = null;
const storageKey = () => {
  if (!storageKeyCache) storageKeyCache = Buffer.from(hkdfSync('sha256', config.jwtSecret, '', TOKEN_STORAGE_INFO, 32));
  return storageKeyCache;
};
export function encryptApiToken(plain) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', storageKey(), iv);
  const data = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return `v1:${iv.toString('base64')}:${data.toString('base64')}:${cipher.getAuthTag().toString('base64')}`;
}
/** 解密 encryptApiToken 的结果；密钥不符或内容被篡改时返回 null（鉴权不受影响，只是不能再复制配置）。 */
export function decryptApiToken(packed) {
  try {
    const [version, iv, data, tag] = String(packed || '').split(':');
    if (version !== 'v1' || !iv || !data || !tag) return null;
    const decipher = createDecipheriv('aes-256-gcm', storageKey(), Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/**
 * 访问令牌：AI 客户端（WorkBuddy / Claude 等）通过 MCP 接入时用的长期凭证。
 * - 明文形如 bpat_<48 位十六进制>，只在创建时返回一次，库里只存 SHA-256；
 * - 绑定「创建人 + 企业」，以创建人的成员身份调用接口，权限不会超过创建人本人；
 * - 只能访问白名单内的产品接口，发布、删除、企业设置等一律不允许。
 */
export const API_TOKEN_PREFIX = 'bpat_';
/** 权限三级递进：read 只读 < write 可修改（新建草稿、修改、翻译、回滚）< publish（另可发布）。删除不对令牌开放。 */
export const API_TOKEN_SCOPES = ['read', 'write', 'publish'];
export const API_TOKEN_SCOPE_LEVELS = { read: 0, write: 1, publish: 2 };
export const API_TOKEN_SCOPE_LABELS = { read: '只读', write: '可修改', publish: '可修改并发布' };
/**
 * 令牌管理权限码：成员被授予后才能创建、复制、暂停/恢复自己创建的令牌；企业创建人与管理员默认拥有。
 * 管理员在「成员与企业」里给成员勾选「AI 访问令牌」即可。
 */
export const API_TOKEN_PERMISSION = 'api_tokens';
export const canManageApiTokens = (role, permissions = []) => ['owner', 'admin'].includes(role) || permissions.includes(API_TOKEN_PERMISSION);

/**
 * 创建人可授予令牌的最高权限。令牌以创建人身份调用，权限不能超过本人：
 * 改产品 / 新建 / 翻译 / 回滚要「编辑信息」，发布要「发布信息」。
 */
export function maxTokenScope(role, permissions = []) {
  if (['owner', 'admin'].includes(role)) return 'publish';
  const has = (item) => permissions.includes(item);
  return has('edit') && has('publish') ? 'publish' : has('edit') ? 'write' : 'read';
}

/** 创建人可选的令牌权限列表（由低到高），供前端下拉与创建校验使用。 */
export const allowedTokenScopes = (role, permissions = []) => {
  const max = API_TOKEN_SCOPE_LEVELS[maxTokenScope(role, permissions)];
  return API_TOKEN_SCOPES.filter((item) => API_TOKEN_SCOPE_LEVELS[item] <= max);
};

/** 可选有效期（天），0 表示永久有效；1 天档用于临时使用 */
export const API_TOKEN_EXPIRY_DAYS = [1, 7, 30, 90, 365, 0];
export const API_TOKEN_EXPIRY_LABELS = { 1: '1 天（临时使用）', 7: '1 周', 30: '1 个月', 90: '3 个月', 365: '1 年', 0: '永久有效' };
/** 有效期天数 → 过期时刻；0 = 永久有效（NULL） */
const computeExpiresAt = (days) => (days ? new Date(Date.now() + days * 86400000) : null);
export const MAX_ACTIVE_TOKENS_PER_USER = 10;
/** 单个令牌的调用频率上限：批量修改时 MCP 服务会在服务器内部逐个调用产品接口 */
export const TOKEN_RATE_LIMIT = { windowMs: 60 * 1000, limit: 600 };

export const isApiToken = (token) => typeof token === 'string'
  && token.startsWith(API_TOKEN_PREFIX) && /^[a-f0-9]{48}$/.test(token.slice(API_TOKEN_PREFIX.length));

export const generateApiToken = () => API_TOKEN_PREFIX + randomBytes(24).toString('hex');

export const hashApiToken = (token) => createHash('sha256').update(token).digest('hex');

/**
 * 令牌可访问的接口白名单。need 表示调用它所需的最低权限。
 * 只放产品查询、修改、新建、翻译、发布与版本回滚（及其前置的企业列表）；删除、下架、附件、企业设置等都不在内。
 */
const API_TOKEN_ROUTES = [
  // MCP 端点本身：令牌是唯一的接入凭证；能不能改由各工具按 scope 判断
  { method: 'POST', pattern: /^\/mcp\/?$/, need: 'read' },
  { method: 'GET', pattern: /^\/mcp\/?$/, need: 'read' },
  { method: 'DELETE', pattern: /^\/mcp\/?$/, need: 'read' },
  { method: 'GET', pattern: /^\/api\/companies\/?$/, need: 'read' },
  { method: 'GET', pattern: /^\/api\/products\/?$/, need: 'read' },
  { method: 'GET', pattern: /^\/api\/products\/\d+(\/revisions)?$/, need: 'read' },
  // 新建产品：可修改权限即可；没有发布权限的令牌会被强制存为草稿（见 forceDraftOnCreate）
  { method: 'POST', pattern: /^\/api\/products\/?$/, need: 'write' },
  { method: 'PUT', pattern: /^\/api\/products\/\d+$/, need: 'write' },
  { method: 'POST', pattern: /^\/api\/products\/\d+\/translate$/, need: 'write' },
  { method: 'POST', pattern: /^\/api\/products\/\d+\/revisions\/\d+\/restore$/, need: 'write' },
  { method: 'POST', pattern: /^\/api\/products\/publish-batch$/, need: 'publish' },
  { method: 'POST', pattern: /^\/api\/products\/\d+\/publish$/, need: 'publish' },
];

/**
 * 请求（去掉查询串的完整路径 + 方法）是否在令牌的可访问范围内。
 * 返回 null 表示允许，否则返回拒绝原因：'route'（不在白名单）或 'scope:write' / 'scope:publish'（权限不够）。
 */
export function apiTokenRouteDecision(method, path, scope) {
  const route = API_TOKEN_ROUTES.find((item) => item.method === String(method || '').toUpperCase() && item.pattern.test(String(path || '')));
  if (!route) return 'route';
  const level = API_TOKEN_SCOPE_LEVELS[scope] ?? -1;
  return level >= API_TOKEN_SCOPE_LEVELS[route.need] ? null : `scope:${route.need}`;
}

export const API_TOKEN_DENY_MESSAGES = {
  route: '该访问令牌只能用于查询、新建、修改、翻译和发布产品，不能调用其它接口',
  'scope:write': '该访问令牌为只读，不能修改产品；请在「AI 访问令牌」页创建一个可修改的令牌',
  'scope:publish': '该访问令牌没有发布权限；请在「AI 访问令牌」页创建一个「可修改并发布」的令牌',
};

/**
 * 平台默认「新建主产品即发布首版并签发型号二维码」。AI 新建的产品不应在无人确认时直接对外公开：
 * 没有发布权限的令牌调用新建接口时，一律强制存为草稿。
 */
export function forceDraftOnCreate(req, scope) {
  const path = String(req.originalUrl || '').split('?')[0];
  if (scope !== 'publish' && req.method === 'POST' && /^\/api\/products\/?$/.test(path)) {
    req.body = { ...(req.body || {}), asDraft: true };
  }
}

/** 单令牌限流：进程内滑动窗口，超过上限返回 false。 */
const rateBuckets = new Map();
export function checkTokenRateLimit(tokenId, now = Date.now()) {
  const bucket = rateBuckets.get(tokenId) || [];
  const fresh = bucket.filter((time) => now - time < TOKEN_RATE_LIMIT.windowMs);
  if (fresh.length >= TOKEN_RATE_LIMIT.limit) {
    rateBuckets.set(tokenId, fresh);
    return false;
  }
  fresh.push(now);
  rateBuckets.set(tokenId, fresh);
  return true;
}

const ACTIVE_SQL = "revoked_at IS NULL AND (expires_at IS NULL OR expires_at>NOW())";

/** 按明文查令牌；过期与吊销在 SQL 里判定，避免依赖进程时区。 */
export async function findApiTokenByRaw(raw, executor = query) {
  if (!isApiToken(raw)) return null;
  const rows = await executor(
    `SELECT id,company_id,user_id,name,token_prefix,scope,expires_at,last_used_at FROM api_tokens
     WHERE token_hash=? AND ${ACTIVE_SQL}`, [hashApiToken(raw)]);
  return rows[0] || null;
}

/** 记录最近使用时间：至多每分钟写一次，避免每个请求都更新。 */
export function touchApiToken(id, lastUsedAt) {
  if (lastUsedAt && Date.now() - new Date(lastUsedAt).getTime() < 60 * 1000) return;
  void query('UPDATE api_tokens SET last_used_at=NOW() WHERE id=?', [id]).catch(() => { /* 统计字段，写失败不影响请求 */ });
}

export async function createApiToken({ companyId, userId, name, scope, expiresInDays }) {
  const label = String(name || '').trim();
  if (!label || label.length > 80) throw new HttpError(400, '令牌名称为必填项，最多 80 字');
  if (!API_TOKEN_SCOPES.includes(scope)) throw new HttpError(400, '令牌权限无效');
  const days = Number(expiresInDays ?? 90);
  if (!API_TOKEN_EXPIRY_DAYS.includes(days)) throw new HttpError(400, '有效期无效');
  const [count] = await query(
    `SELECT COUNT(*) AS total FROM api_tokens WHERE user_id=? AND ${ACTIVE_SQL}`, [userId]);
  if (Number(count.total) >= MAX_ACTIVE_TOKENS_PER_USER) {
    throw new HttpError(400, `每个账号最多保留 ${MAX_ACTIVE_TOKENS_PER_USER} 个有效令牌，请先暂停不用的令牌`);
  }
  const token = generateApiToken();
  const result = await query(
    `INSERT INTO api_tokens(company_id,user_id,name,token_hash,token_prefix,scope,expires_at,token_encrypted) VALUES(?,?,?,?,?,?,?,?)`,
    [companyId, userId, label, hashApiToken(token), token.slice(0, 12), scope, computeExpiresAt(days), encryptApiToken(token)]);
  // query 返回的就是结果对象（不是 [rows, fields]）
  return { token, id: result.insertId };
}

/** 列表只给本人创建的令牌（令牌以创建人身份调用，别人看不到也用不了）。 */
export async function listApiTokens(companyId, userId, executor = query) {
  return executor(
    `SELECT id,name,token_prefix,scope,expires_at,last_used_at,revoked_at,created_at FROM api_tokens
     WHERE company_id=? AND user_id=? ORDER BY id DESC`, [companyId, userId]);
}

/**
 * 暂停令牌（沿用 revoked_at 列存暂停时间，不新增迁移）。暂停是可逆的：调用 resumeApiToken 可恢复，
 * 令牌明文不变，AI 客户端配置无需改动；暂停期间鉴权直接拒绝。
 */
export async function revokeApiToken(id, companyId, userId, executor = query) {
  const result = await executor(
    'UPDATE api_tokens SET revoked_at=NOW() WHERE id=? AND company_id=? AND user_id=? AND revoked_at IS NULL',
    [id, companyId, userId]);
  return Boolean(result.affectedRows);
}

/**
 * 恢复被暂停的令牌。可选同时设置新的有效期（expiresInDays 传 0 = 永久），
 * 用于「暂停且已过期」一步恢复；不传时保留原有效期，若原令牌已过期则拒绝。
 */
export async function resumeApiToken(id, companyId, userId, expiresInDays, executor = query) {
  const [row] = await executor(
    `SELECT id,revoked_at,(expires_at IS NOT NULL AND expires_at<=NOW()) AS expired FROM api_tokens
     WHERE id=? AND company_id=? AND user_id=?`, [id, companyId, userId]);
  if (!row) throw new HttpError(404, '令牌不存在');
  if (!row.revoked_at) throw new HttpError(400, '该令牌未被暂停，无需恢复');
  const days = expiresInDays === undefined || expiresInDays === null || expiresInDays === ''
    ? undefined
    : Number(expiresInDays);
  if (days !== undefined && !API_TOKEN_EXPIRY_DAYS.includes(days)) throw new HttpError(400, '有效期无效');
  if (days === undefined && row.expired) throw new HttpError(400, '该令牌已过期，请在恢复时同时选择新的有效期');
  const expiresAt = days === undefined ? null : computeExpiresAt(days);
  const result = await executor(
    `UPDATE api_tokens SET revoked_at=NULL ${days === undefined ? '' : ',expires_at=?'} WHERE id=?`,
    days === undefined ? [id] : [expiresAt, id]);
  return Boolean(result.affectedRows);
}

/** 修改令牌有效期（从当前时刻重新计算），令牌明文与权限不变，保存后立即生效。 */
export async function updateApiTokenExpiry(id, companyId, userId, expiresInDays, executor = query) {
  const days = Number(expiresInDays);
  if (!API_TOKEN_EXPIRY_DAYS.includes(days)) throw new HttpError(400, '有效期无效');
  const expiresAt = computeExpiresAt(days);
  const result = await executor(
    'UPDATE api_tokens SET expires_at=? WHERE id=? AND company_id=? AND user_id=?',
    [expiresAt, id, companyId, userId]);
  if (!result.affectedRows) {
    const [row] = await executor('SELECT id FROM api_tokens WHERE id=? AND company_id=? AND user_id=?', [id, companyId, userId]);
    if (!row) throw new HttpError(404, '令牌不存在');
  }
  return { id, expiresInDays: days, expiresAt };
}

/**
 * 修改已创建令牌的权限：令牌明文不变，AI 客户端无需重新配置；鉴权每次读 scope，保存后立即生效。
 * 只能改本人创建的有效令牌，且新权限不能超过创建人当前本人权限。
 */
export async function updateApiTokenScope(id, companyId, userId, scope, executor = query) {
  if (!API_TOKEN_SCOPES.includes(scope)) throw new HttpError(400, '令牌权限无效');
  const [row] = await executor(
    `SELECT id,name,scope,revoked_at,(expires_at IS NOT NULL AND expires_at<=NOW()) AS expired FROM api_tokens
     WHERE id=? AND company_id=? AND user_id=?`, [id, companyId, userId]);
  if (!row) throw new HttpError(404, '令牌不存在');
  if (row.revoked_at) throw new HttpError(400, '该令牌已暂停，恢复后才能修改权限；请在列表点「恢复使用」');
  if (row.expired) throw new HttpError(400, '该令牌已过期，请修改有效期后再调整权限');
  const previousScope = row.scope;
  if (previousScope !== scope) await executor('UPDATE api_tokens SET scope=? WHERE id=?', [scope, id]);
  return { id: row.id, name: row.name, previousScope, scope, unchanged: previousScope === scope };
}

/**
 * 取回令牌明文，用于「复制 MCP 配置」。只对本人创建、仍然有效的令牌开放。
 * @returns {Promise<string>} 令牌明文
 * @throws {HttpError} 令牌不存在 / 已吊销 / 已过期 / 建于加密存储之前无法还原
 */
export async function revealApiToken(id, companyId, userId, executor = query) {
  const [row] = await executor(
    `SELECT id,token_encrypted,revoked_at,(expires_at IS NOT NULL AND expires_at<=NOW()) AS expired FROM api_tokens
     WHERE id=? AND company_id=? AND user_id=?`, [id, companyId, userId]);
  if (!row) throw new HttpError(404, '令牌不存在');
  if (row.revoked_at) throw new HttpError(400, '该令牌已暂停，恢复后才能复制配置；请在列表点「恢复使用」');
  if (row.expired) throw new HttpError(400, '该令牌已过期，请先修改有效期再复制配置');
  const token = decryptApiToken(row.token_encrypted);
  if (!token || !isApiToken(token)) throw new HttpError(409, '该令牌创建于功能升级之前，无法还原明文；请暂停后重新创建');
  return token;
}
