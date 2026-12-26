import crypto from 'node:crypto';
import { isEmail, isPhone } from '../../shared/contactValidation.js';

// 邮箱 / 电话规则与前端表单共用同一份极简定义，避免前后端判定不一致
export { isEmail, isPhone };

export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
export const randomToken = (bytes = 24) => crypto.randomBytes(bytes).toString('base64url');

// 二维码追溯码专用字符集：只用小写字母和数字，并剔除 0/1/2/o/l/i/z，
// 避免扫码识别、PDF 复制或人工抄写时把 0↔o、1↔l/I、2↔z 看错。
const TRACE_TOKEN_ALPHABET = '3456789abcdefghjkmnpqrstuvwxy';

/**
 * 生成无歧义追溯码。用拒绝采样丢弃落在字符集整除边界外的字节，保证每个字符均匀无模偏置。
 * @param {number} length 码长度，默认 24，与原先 base64url(18) 等长
 * @returns {string} 只含 3-9 与不含 i/l/o/z 的小写字母
 */
export function randomTraceToken(length = 24) {
  const alphabet = TRACE_TOKEN_ALPHABET;
  const limit = 256 - (256 % alphabet.length);
  let token = '';
  while (token.length < length) {
    for (const byte of crypto.randomBytes(length * 2)) {
      if (byte >= limit) continue;
      token += alphabet[byte % alphabet.length];
      if (token.length === length) break;
    }
  }
  return token;
}

export const hashToken = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');
export const normalizeEmail = (email) => String(email || '').trim().toLowerCase();

/** 邮箱打码：保留首字符与域名，如 a***@example.com。 */
export function maskEmail(email) {
  const value = String(email || '').trim();
  if (!value || !value.includes('@')) return '***';
  const [local, domain] = value.split('@');
  return `${local.slice(0, 1) || '*'}***@${domain}`;
}

/** 电话打码：保留前 3 位与后 2 位，其余以 * 代替。 */
export function maskPhone(phone) {
  const digits = String(phone || '').trim();
  if (!digits) return '';
  if (digits.length <= 5) return '*'.repeat(digits.length);
  return `${digits.slice(0, 3)}${'*'.repeat(Math.max(4, digits.length - 5))}${digits.slice(-2)}`;
}

/** 姓名打码：保留首尾字符，如「刘林喆」→「刘*喆」，避免向陌生人暴露创建人全名。 */
export function maskName(name) {
  const chars = Array.from(String(name || '').trim());
  if (!chars.length) return '***';
  if (chars.length === 1) return '*';
  if (chars.length === 2) return `${chars[0]}*`;
  return `${chars[0]}${'*'.repeat(chars.length - 2)}${chars[chars.length - 1]}`;
}

/** 注册、找回密码与管理员重置密码统一使用的强度规则：至少 8 位，含字母和数字。 */
export const isStrongPassword = (value) => typeof value === 'string' && value.length >= 8 && /[A-Za-z]/.test(value) && /\d/.test(value);

/** 所有分页接口每页最多 10 条。 */
export function pageParams(searchParams) {
  const page = Math.max(1, Number.parseInt(searchParams.page, 10) || 1);
  const pageSize = Math.min(10, Math.max(1, Number.parseInt(searchParams.pageSize, 10) || 10));
  return { page, pageSize, offset: (page - 1) * pageSize };
}

export function parseJson(value, fallback) {
  if (value == null || value === '') return fallback;
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch { return fallback; }
}

export function required(value, message) {
  if (value == null || String(value).trim() === '') throw new HttpError(400, message);
  return String(value).trim();
}

/** 选填文本：去首尾空格并按列宽截断，空值统一落库为 NULL。 */
export function optionalText(value, maxLength) {
  const text = String(value ?? '').trim().slice(0, maxLength);
  return text || null;
}

export function clientIp(req) {
  return String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
}

/**
 * 机器翻译与 Office 粘贴常把空格写成不换行空格（U+00A0 等），
 * 浏览器会把它当成不可断行的连接符，导致整段文字按 max-content 宽度排版、溢出所在区块。
 * 统一还原为普通空格；HTML 实体 &nbsp; 同样处理。
 */
const NBSP_PATTERN = /[\u00a0\u202f\u2007\u2009\u200b]/g;

export function normalizeSpaces(value) {
  if (typeof value !== 'string') return value;
  return value.replace(NBSP_PATTERN, ' ').replace(/&nbsp;/gi, ' ');
}

/** 递归处理对象/数组中的所有字符串。 */
export function normalizeSpacesDeep(value) {
  if (typeof value === 'string') return normalizeSpaces(value);
  if (Array.isArray(value)) return value.map((item) => normalizeSpacesDeep(item));
  if (value && typeof value === 'object') {
    const result = {};
    for (const [key, item] of Object.entries(value)) result[key] = normalizeSpacesDeep(item);
    return result;
  }
  return value;
}
