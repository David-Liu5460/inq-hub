import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { HttpError } from '../utils.js';

/**
 * 附件「单独分享」：给一份附件生成一条可以单独发给客户的链接。
 * 文件本身在公开追溯页照常显示，不受影响；链接页在线预览，是否提供下载由附件自身的「允许下载」决定。
 *
 * 企业可以设置「分享密码」（companies.share_password_hash），它是公开追溯页上设置分享的凭据：
 *   - 管理后台：登录的企业成员（有编辑权限）直接设置，不需要密码。
 *   - 公开追溯页：不需要登录，也不看登录人属于哪家企业；凭据是产品所属企业的分享密码，谁知道密码谁就能设置。
 *     企业没设置分享密码时，公开页不允许设置分享。
 */

/** 分享令牌：144 位随机数，url-safe，难以猜测；作为分享链接里的唯一凭据。 */
export const newShareToken = () => crypto.randomBytes(18).toString('base64url');

const SHARE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

/** 校验分享令牌的格式：格式不对直接视为不存在，不去查库。 */
export const isShareToken = (value) => typeof value === 'string' && SHARE_TOKEN_PATTERN.test(value);

/** 前端分享页的路径（不含域名）；附件列表据此拼出分享链接。 */
export const sharePathOf = (token) => `/share/${token}`;

/**
 * 保存一份附件的分享设置（管理后台与公开页两个入口共用）。
 * 已开启的保持原链接不变（重复点击不会换链接，已发出去的链接继续可用）；关闭后令牌清空，再次开启生成新链接。
 * 不影响公开页内容，不需要标记产品「待重新发布」。
 * @param row  attachments 表的行（含 id / product_id / company_id / share_token）
 * @returns {Promise<{shareToken:string|null, sharePath:string|null, message:string}>}
 */
export async function saveShareSetting({ row, enabled, executor }) {
  const shareToken = enabled ? (row.share_token || newShareToken()) : null;
  await executor('UPDATE attachments SET share_token=? WHERE id=? AND product_id=? AND company_id=? AND deleted_at IS NULL',
    [shareToken, row.id, row.product_id, row.company_id]);
  return {
    shareToken,
    sharePath: shareToken ? sharePathOf(shareToken) : null,
    message: shareToken ? '已生成分享链接' : '已关闭分享链接，之前的链接已失效',
  };
}

/* ---------- 企业分享密码 ---------- */

export const SHARE_PASSWORD_MIN = 6;
export const SHARE_PASSWORD_MAX = 32;
/** 连续输错这么多次就锁定；从第一次输错起计时，锁定时长即窗口长度。 */
const SHARE_PASSWORD_ATTEMPTS = 3;
const SHARE_PASSWORD_LOCK_MINUTES = 30;
const SHARE_PASSWORD_WINDOW_MS = SHARE_PASSWORD_LOCK_MINUTES * 60 * 1000;
const SHARE_PASSWORD_LOCKED_MESSAGE = `分享密码尝试次数过多，请 ${SHARE_PASSWORD_LOCK_MINUTES} 分钟后再试`;
export const SHARE_PASSWORD_NOT_SET_MESSAGE = '企业尚未设置分享密码，暂不能在公开页单独分享；请联系企业管理员在「成员与企业 → 企业资料」里设置分享密码';

/**
 * 校验并规范化要设置的分享密码；传空字符串表示清除密码，返回 null。
 * 不满足长度要求时抛 400。
 */
export function normalizeSharePassword(value) {
  const password = String(value ?? '').trim();
  if (!password) return null;
  if (password.length < SHARE_PASSWORD_MIN || password.length > SHARE_PASSWORD_MAX) {
    throw new HttpError(400, `分享密码需为 ${SHARE_PASSWORD_MIN}-${SHARE_PASSWORD_MAX} 位`);
  }
  return password;
}

export const hashSharePassword = (password) => bcrypt.hash(password, 10);

/** 企业是否设置了分享密码（设置了的话，分享链接需要密码才能生成或查看）。 */
export async function companyRequiresSharePassword(companyId, executor) {
  const rows = await executor('SELECT share_password_hash FROM companies WHERE id=?', [companyId]);
  return Boolean(rows[0]?.share_password_hash);
}

/** 输错密码的尝试次数（按 企业+成员 统计，30 分钟窗口），只在单个服务进程内有效。 */
const attempts = new Map();
const attemptKey = (companyId, userId) => `${companyId}:${userId}`;

/** 测试用：清空尝试次数记录。 */
export const resetSharePasswordAttempts = () => attempts.clear();

/**
 * 校验成员输入的分享密码：不正确时抛 400，连续输错抛 429。
 * @param {boolean} required 公开追溯页上的操作传 true：企业没设置分享密码时不允许分享（抛 403）；管理后台不受影响
 * @returns {Promise<boolean>} 密码正确返回 true
 */
export async function assertSharePassword({ companyId, userId, password, executor, now = Date.now(), required = false }) {
  const rows = await executor('SELECT share_password_hash FROM companies WHERE id=?', [companyId]);
  const hash = rows[0]?.share_password_hash;
  // 企业没有设置分享密码：公开页上不允许分享，管理后台不需要校验
  if (!hash) {
    if (required) throw new HttpError(403, SHARE_PASSWORD_NOT_SET_MESSAGE);
    return false;
  }
  const key = attemptKey(companyId, userId);
  const record = attempts.get(key);
  if (record && record.resetAt > now && record.count >= SHARE_PASSWORD_ATTEMPTS) {
    throw new HttpError(429, SHARE_PASSWORD_LOCKED_MESSAGE);
  }
  const given = String(password ?? '');
  if (!given) throw new HttpError(400, '请输入企业分享密码');
  if (await bcrypt.compare(given, hash)) {
    attempts.delete(key);
    return true;
  }
  const next = record && record.resetAt > now ? { count: record.count + 1, resetAt: record.resetAt } : { count: 1, resetAt: now + SHARE_PASSWORD_WINDOW_MS };
  attempts.set(key, next);
  const left = Math.max(0, SHARE_PASSWORD_ATTEMPTS - next.count);
  if (!left) throw new HttpError(429, SHARE_PASSWORD_LOCKED_MESSAGE);
  throw new HttpError(400, `分享密码不正确，还可尝试 ${left} 次`);
}

/**
 * 分享页用的附件信息：只下发展示所需的字段和同源代理地址，不暴露对象存储地址。
 * 不允许下载的附件不给 downloadUrl，分享页不出现下载入口（下载接口也会再拦一次）。
 */
export function serializeSharedAttachment(row) {
  const downloadable = row.downloadable === undefined || row.downloadable === null ? true : Boolean(Number(row.downloadable));
  const base = `/api/public/share/${row.share_token}`;
  return {
    id: Number(row.id),
    displayName: row.display_name || row.original_name,
    originalName: row.original_name,
    // 分享页页脚用：与公开页页脚一致（企业名称 · 平台说明 · 我要制作）
    companyName: row.company_name || null,
    mimeType: row.mime_type,
    fileSize: Number(row.file_size) || 0,
    downloadable,
    viewUrl: `${base}/view`,
    ...(downloadable ? { downloadUrl: `${base}/download` } : {}),
  };
}
