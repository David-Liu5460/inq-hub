import { AsyncLocalStorage } from 'node:async_hooks';
import { appendLog, sanitizeValue } from './remoteLogs.js';
import { maskEmail } from '../utils.js';

/**
 * 行为日志：把「谁在什么时候做了什么、改了什么、后台任务随后做了什么」写成结构化日志，
 * 与请求日志写进同一批按天文件，可在日志查看页按关键字 / 用户 / Trace-ID 检索。
 *
 * 三类记录：
 * - logEvent：业务动作（保存企业配置、发布产品、登录……）及其前后变化；
 * - logSystem：服务层 / 后台任务的运行信息（替代 console.warn，让这类日志也带时间、可检索）；
 * - briefValue / keysByLanguage：只记录「形状」的摘要工具，避免把整篇富文本写进日志。
 */

const SENSITIVE_KEY = /pass|token|secret|authorization|cookie|jwt|api[_-]?key|credential|private|signature/i;
// 邮箱 / 手机号字段名打码，验证码类字段整体隐藏（登录、注册、找回密码的请求体也会被记录）
const EMAIL_KEY = /e-?mail/i;
const PHONE_KEY = /^(phone|mobile|tel|telephone|contact[_-]?phone)$/i;
const CODE_KEY = /^(code|email_?code|verify_?code|captcha|sms_?code)$/i;
const MAX_BRIEF = 40;
const MAX_BRIEF_DEPTH = 4;
const MAX_BRIEF_KEYS = 20;
const MAX_BRIEF_CHARS = 3000;

const compact = (value) => String(value).replace(/\s+/g, ' ').trim();

/**
 * 链路上下文：后台任务在请求结束之后才执行，用 AsyncLocalStorage 把触发它的请求的
 * Trace-ID、操作人、企业带进任务，任务里写日志时不传 context 也能自动带上。
 */
const logContext = new AsyncLocalStorage();

export function bindLogContext(context, fn) {
  return logContext.run({ ...logContext.getStore(), ...context }, fn);
}

/** 绑定请求的链路上下文后继续执行后续中间件；之后由该请求触发的后台任务自动继承同一上下文。 */
export function withRequestContext(req, next) {
  return logContext.run(requestContext(req), next);
}

/**
 * 请求 → 链路上下文视图。用户、企业是在鉴权中间件之后才挂到 req 上的，
 * 这里用取值器在「写日志那一刻」再读取，因此可以在请求一开始就绑定，不必等鉴权完成。
 */
export function requestContext(req) {
  return {
    get traceId() { return req.traceId || null; },
    get user() { return req.user ? { id: req.user.id, name: req.user.name } : null; },
    get companyId() { return req.company?.id ?? req.user?.companyId ?? null; },
    get ip() { return req.ip || null; },
    // 访问令牌调用（AI 客户端经 MCP 接入）：日志里标出是哪个令牌，区分「本人操作」与「AI 代操作」
    get apiToken() { return req.user?.apiToken ? { id: req.user.apiToken.id, name: req.user.apiToken.name } : null; },
  };
}

/** 从请求或显式上下文里取出「谁、在哪个企业、属于哪条链路」；显式参数优先于继承到的链路上下文。 */
function contextOf(context) {
  const source = { ...(logContext.getStore() || {}), ...(context || {}) };
  if (!('traceId' in source) && !('user' in source) && !('req' in source)) return {};
  const req = 'req' in source ? source.req : null;
  return {
    traceId: source.traceId || req?.traceId || null,
    userId: source.user?.id ?? req?.user?.id ?? null,
    userName: source.user?.name ?? req?.user?.name ?? null,
    companyId: source.companyId ?? req?.company?.id ?? null,
    ip: source.ip || req?.ip || null,
    ...(source.apiToken || req?.user?.apiToken
      ? { apiTokenId: Number(source.apiToken?.id ?? req?.user?.apiToken?.id), apiTokenName: source.apiToken?.name ?? req?.user?.apiToken?.name ?? null }
      : {}),
  };
}

/**
 * 值摘要：字符串只留前 40 字并标注原长度，数组记条数与首项，对象按键展开到三层。
 * 凭据类字段名直接隐藏。目的是看出「提交了哪些字段、大概是什么」，不是留存全文。
 */
export function briefValue(value, key = '', depth = 0) {
  if (value == null) return null;
  if (key && SENSITIVE_KEY.test(key)) return '[已隐藏]';
  if (key && CODE_KEY.test(key)) return '[已隐藏]';
  if (typeof value === 'string') {
    if (key && EMAIL_KEY.test(key)) return maskEmail(value);
    if (key && PHONE_KEY.test(key)) return String(value).replace(/^(\d{3})\d+(\d{4})$/, '$1****$2');
    if (!compact(value)) return '';
    const text = compact(value);
    return text.length > MAX_BRIEF ? `${text.slice(0, MAX_BRIEF)}…(${value.length}字)` : text;
  }
  if (typeof value !== 'object') return value;
  if (depth >= MAX_BRIEF_DEPTH) return Array.isArray(value) ? `${value.length}项` : `{${Object.keys(value).length}个字段}`;
  if (Array.isArray(value)) {
    return { count: value.length, first: value.length ? briefValue(value[0], '', depth + 1) : undefined };
  }
  return Object.fromEntries(Object.entries(value).slice(0, MAX_BRIEF_KEYS)
    .map(([childKey, child]) => [childKey, briefValue(child, childKey, depth + 1)]));
}

const describeShape = (value) => {
  if (value == null) return null;
  if (typeof value === 'string') return `string(${value.length})`;
  if (Array.isArray(value)) return `array(${value.length})`;
  if (typeof value === 'object') return `object(${Object.keys(value).slice(0, 30).join(',')})`;
  return `${typeof value}(${String(value)})`;
};

/**
 * 对象的简短摘要。展开摘要超过 3000 字（例如带 25 种语言译文的产品保存）时，
 * 退化为只记录每个顶层字段的类型与长度，保证单条日志体积可控。
 */
export function briefObject(value, maxChars = MAX_BRIEF_CHARS) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return briefValue(value);
  const full = Object.fromEntries(Object.entries(value).map(([key, child]) => [key, briefValue(child, key)]));
  if (JSON.stringify(full).length <= maxChars) return full;
  return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, describeShape(child)]));
}

/** 译文结构：语言 → 该语言已有的译文板块，用来一眼看出「保存前后丢了哪些语言 / 哪些板块」。 */
export function keysByLanguage(translations) {
  if (!translations || typeof translations !== 'object') return {};
  return Object.fromEntries(Object.entries(translations)
    .map(([language, fields]) => [language, Object.keys(fields || {}).sort().join(',')]));
}

/** 对比两个对象，返回内容不同的顶层字段名（空值与缺省视为相同）。 */
export function changedKeys(before, after) {
  const empty = (value) => value == null || value === '' || (typeof value === 'object' && !Object.keys(value).length);
  const stable = (value) => {
    if (value == null) return 'null';
    if (typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stable(value[key])}`).join(',')}}`;
  };
  const keys = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
  return [...keys].filter((key) => {
    const a = before?.[key];
    const b = after?.[key];
    if (empty(a) && empty(b)) return false;
    return stable(a) !== stable(b);
  });
}

/**
 * 记录一条业务动作。detail 会被脱敏并截断后写入 params。
 * @param event 动作名，形如 'compliance.save'、'translation.job.finish'
 * @param message 给人看的一句话说明
 * @param detail 需要留痕的数据（前后状态、改动的字段、任务结果等）
 * @param context 请求对象 req，或 { traceId, user, companyId }（后台任务用）；不传时取当前链路上下文
 * @param level 日志级别，默认 INFO；结果有告警时用 WARN，便于在日志页筛出异常动作
 */
export function logEvent(event, message, detail = {}, context = null, level = 'INFO') {
  const entry = { level: ['WARN', 'ERROR'].includes(level) ? level : 'INFO', type: 'action', event, message, ...contextOf(context), params: sanitizeValue(detail) };
  void appendLog(entry);
  return entry;
}

/** 服务层 / 后台任务的运行日志：同时写入结构化日志文件和控制台。 */
export function logSystem(level, message, detail = {}, context = null) {
  const entry = { level: ['WARN', 'ERROR', 'INFO'].includes(level) ? level : 'INFO', type: 'system', message, ...contextOf(context), ...(detail && Object.keys(detail).length ? { params: sanitizeValue(detail) } : {}) };
  void appendLog(entry);
  const print = entry.level === 'ERROR' ? console.error : entry.level === 'WARN' ? console.warn : console.log;
  print(message, detail && Object.keys(detail).length ? detail : '');
  return entry;
}
