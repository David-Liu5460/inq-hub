import crypto from 'node:crypto';
import { config } from '../config.js';

// 未发布产品的预览附件由浏览器（react-pdf 的 fetch / 新窗口 / 下载）直接请求，
// 无法携带 Authorization 头，也不应让浏览器直连对象存储域（CSP 与 CORS 都会拦截）。
// 因此统一走同源代理端点，用短期 HMAC 签名代替令牌；签名与 JWT 共用同一密钥，
// 且只对「某个产品的某个附件 + 某种动作（查看 / 下载）」有效——把签名地址里的 /view 改成 /download 不能通过校验。
const ttlMs = 30 * 60 * 1000;

const KINDS = new Set(['view', 'download']);
const payloadOf = (productId, attachmentId, expiresAt, kind) => `preview:${Number(productId)}:${Number(attachmentId)}:${expiresAt}:${kind}`;
const sign = (payload) => crypto.createHmac('sha256', config.jwtSecret).update(payload).digest('base64url');

/** 生成某一附件的预览签名参数（30 分钟内有效）；kind 为 view（在线预览）或 download（下载）。 */
export function signAttachment(productId, attachmentId, kind = 'view') {
  if (!KINDS.has(kind)) throw new Error('预览签名动作无效');
  const exp = Date.now() + ttlMs;
  return { exp, sig: sign(payloadOf(productId, attachmentId, exp, kind)) };
}

/** 校验签名与有效期，避免猜测即可下载企业未发布材料；签名绑定动作，查看签名不能用于下载端点。 */
export function verifyAttachment(productId, attachmentId, exp, sig, kind = 'view') {
  if (!KINDS.has(kind)) return false;
  const expiresAt = Number(exp);
  if (!Number.isSafeInteger(expiresAt) || expiresAt < Date.now()) return false;
  const expected = Buffer.from(sign(payloadOf(productId, attachmentId, expiresAt, kind)));
  const given = Buffer.from(String(sig || ''));
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

/** 附件是否允许下载：未显式开启时按「不允许下载」处理，与公开页默认值一致。 */
const isDownloadable = (value) => value === true || value === 1 || value === '1' || value === 'true';

/** 未发布产品预览用的同源附件代理地址（带签名）。 */
export function previewAttachmentUrls(productId, attachmentId, downloadable) {
  const base = `/api/public/preview/attachments/${Number(attachmentId)}`;
  const withQuery = (kind) => {
    const { exp, sig } = signAttachment(productId, attachmentId, kind);
    return `${base}/${kind}?pid=${Number(productId)}&exp=${exp}&sig=${encodeURIComponent(sig)}`;
  };
  return {
    viewUrl: withQuery('view'),
    // 不允许下载的附件不提供下载入口，预览效果与公开页保持一致
    ...(isDownloadable(downloadable) ? { downloadUrl: withQuery('download') } : {}),
  };
}

/**
 * 给产品详情的附件列表附加同源预览地址，供发布效果预览使用。
 * shareEnabled / sharePath 表示这份附件有没有单独分享链接及其路径（管理后台不需要企业分享密码，链接直接下发）。
 */
export function attachPreviewUrls(productId, attachments) {
  return attachments.map((item) => {
    const { shareToken, ...rest } = item;
    return {
      ...rest,
      shareEnabled: Boolean(shareToken),
      ...previewAttachmentUrls(productId, item.id, item.downloadable),
      ...(shareToken ? { sharePath: `/share/${shareToken}` } : {}),
    };
  });
}

/**
 * 公开档案的附件地址：不允许下载的附件只给在线预览地址，
 * 公开页据此隐藏下载入口，服务端下载端点也会二次拦截。
 */
export function publicAttachmentUrls(attachmentBase, attachmentId, downloadable) {
  const allowed = downloadable === undefined ? true : Boolean(Number(downloadable));
  return {
    viewUrl: `${attachmentBase}/${attachmentId}/view`,
    ...(allowed ? { downloadUrl: `${attachmentBase}/${attachmentId}/download` } : {}),
  };
}
