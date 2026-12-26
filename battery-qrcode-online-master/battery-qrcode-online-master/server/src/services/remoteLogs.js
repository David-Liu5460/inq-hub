import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';
import { config } from '../config.js';
import { maskEmail, maskPhone } from '../utils.js';

// 日志按天分文件，单文件达到上限时自动分片；文件名严格校验，避免查询接口被用作任意文件读取。
const FILE_PATTERN = /^app-(\d{4}-\d{2}-\d{2})(?:\.(\d+))?\.log$/;
const SENSITIVE_KEY = /pass|token|secret|authorization|cookie|jwt|api[_-]?key|credential|private|signature/i;
const EMAIL_KEY = /e-?mail/i;
const PHONE_KEY = /^(phone|mobile|tel|telephone|contact[_-]?phone)$/i;
const MAX_STRING = 500;
const MAX_DEPTH = 4;
const MAX_KEYS = 40;
const MAX_ARRAY = 20;
const MAX_LINE = 20000;
const MAX_ENTRIES = 50000;
const TRACE_LIMIT = 500;
const MAX_SHARDS = 99;

const logDir = (dir) => dir || config.logs.dir;
// 目录只需确认创建一次；页面访问等高频日志每次写文件时不再重复 mkdir
const knownDirs = new Set();

function dateTag(date) {
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function logFileName(date, shard = 0) {
  return `app-${dateTag(date)}${shard ? `.${shard}` : ''}.log`;
}

export function isValidLogFile(name) {
  return FILE_PATTERN.test(String(name || ''));
}

/** 递归脱敏：凭据整段隐藏，邮箱/电话打码，超长内容与深层结构截断。 */
export function sanitizeValue(value, depth = 0, key = '') {
  if (value == null) return value;
  if (SENSITIVE_KEY.test(key)) return '[已隐藏]';
  if (typeof value === 'string') {
    if (EMAIL_KEY.test(key)) return maskEmail(value);
    if (PHONE_KEY.test(key)) return maskPhone(value);
    return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (depth >= MAX_DEPTH) return '[已省略]';
  if (Array.isArray(value)) return value.slice(0, MAX_ARRAY).map((item) => sanitizeValue(item, depth + 1));
  if (typeof value === 'object') {
    const result = {};
    for (const [k, v] of Object.entries(value).slice(0, MAX_KEYS)) result[k] = sanitizeValue(v, depth + 1, k);
    return result;
  }
  return String(value);
}

/** 追加一条结构化日志；写失败只告警，绝不影响业务请求。 */
export async function appendLog(entry, options = {}) {
  const dir = logDir(options.dir);
  const now = options.now || new Date();
  // 单元测试（node --test）里没有显式指定目录时不落盘，避免把测试产生的日志写进开发日志
  if (!options.dir && (process.env.NODE_TEST_CONTEXT || process.env.NODE_ENV === 'test')) return;
  try {
    if (!knownDirs.has(dir)) {
      await fsp.mkdir(dir, { recursive: true });
      knownDirs.add(dir);
    }
    let file = path.join(dir, logFileName(now));
    for (let shard = 0; shard < MAX_SHARDS; shard += 1) {
      const stat = await fsp.stat(file).catch(() => null);
      if (!stat || stat.size < config.logs.maxFileSize) break;
      file = path.join(dir, logFileName(now, shard + 1));
    }
    const stat = await fsp.stat(file).catch(() => null);
    if (stat && stat.size >= config.logs.maxFileSize) return;
    const line = `${JSON.stringify({ ...entry, ts: entry.ts || now.toISOString() })}\n`;
    await fsp.appendFile(file, line, 'utf8');
  } catch (error) {
    console.warn('远程日志写入失败', error?.message || error);
  }
}

/** 启动时清理过期日志文件，仅删除本功能生成的文件，不动其它日志。 */
export async function pruneOldLogs(options = {}) {
  const dir = logDir(options.dir);
  const names = await fsp.readdir(dir).catch(() => []);
  const deadline = Date.now() - config.logs.retentionDays * 86400000;
  let removed = 0;
  for (const name of names) {
    if (!isValidLogFile(name)) continue;
    const file = path.join(dir, name);
    const stat = await fsp.stat(file).catch(() => null);
    if (stat && stat.mtimeMs < deadline) {
      await fsp.unlink(file).catch(() => {});
      removed += 1;
    }
  }
  return removed;
}

export async function listLogFiles(options = {}) {
  const dir = logDir(options.dir);
  const names = (await fsp.readdir(dir).catch(() => []))
    .filter(isValidLogFile).sort().reverse();
  const items = [];
  for (const name of names) {
    const stat = await fsp.stat(path.join(dir, name)).catch(() => null);
    if (!stat) continue;
    items.push({
      name,
      date: FILE_PATTERN.exec(name)[1],
      size: stat.size,
      mtime: new Date(stat.mtimeMs).toISOString(),
    });
  }
  return items;
}

export function parseLogLine(line) {
  if (!line || line.length > MAX_LINE) return null;
  try {
    const entry = JSON.parse(line);
    return entry && typeof entry === 'object' && !Array.isArray(entry) && entry.ts ? entry : null;
  } catch { return null; }
}

export function matchLogEntry(entry, filters = {}) {
  const { level, keyword, traceId, userId, companyId, type, apiPath, status, from, to, access } = filters;
  // 调用方式：token 免登（用访问令牌代替登录态发起） / session 登录后的操作
  if (access === 'token' && !entry.apiTokenName) return false;
  if (access === 'session' && entry.apiTokenName) return false;
  if (level && String(entry.level || '').toUpperCase() !== level) return false;
  if (traceId && !String(entry.traceId || '').includes(traceId)) return false;
  if (userId && String(entry.userId ?? '') !== String(userId)) return false;
  if (companyId && String(entry.companyId ?? '') !== String(companyId)) return false;
  // 记录类型：request 接口请求（早期日志没有 type 字段）、page 页面访问、action 用户 / 系统动作、system 服务运行日志
  if (type && (entry.type || (entry.method ? 'request' : 'system')) !== type) return false;
  if (apiPath && !String(entry.path || '').toLowerCase().includes(String(apiPath).toLowerCase())) return false;
  if (status && Number(entry.status) !== Number(status)) return false;
  const ts = Date.parse(entry.ts);
  if (Number.isFinite(ts)) {
    if (from) { const t = Date.parse(from); if (Number.isFinite(t) && ts < t) return false; }
    if (to) { const t = Date.parse(to); if (Number.isFinite(t) && ts > t) return false; }
  }
  if (keyword) {
    // 关键字同时匹配动作名、事件类型、用户名、免登令牌名与请求体摘要，便于按「compliance.save」「翻译任务」「拓远认证」等词检索
    const haystack = `${entry.path || ''} ${entry.message || ''} ${entry.event || ''} ${entry.type || ''} ${entry.userName || ''} ${entry.apiTokenName || ''} ${entry.stack || ''} ${JSON.stringify(entry.params || {})} ${entry.body ? JSON.stringify(entry.body) : ''}`.toLowerCase();
    if (!haystack.includes(String(keyword).toLowerCase())) return false;
  }
  return true;
}

async function selectedFiles(dir, date, order = 'asc') {
  const names = (await fsp.readdir(dir).catch(() => []))
    .filter(isValidLogFile)
    .filter((name) => !date || FILE_PATTERN.exec(name)[1] === date)
    .sort();
  if (order === 'desc') names.reverse();
  return names.map((name) => path.join(dir, name));
}

async function readLogFile(file, filters, onEntry) {
  const stream = fs.createReadStream(file, { encoding: 'utf8' });
  const lines = readline.createInterface({ input: stream, crlfDelay: Infinity });
  try {
    for await (const line of lines) {
      const entry = parseLogLine(line);
      if (entry && matchLogEntry(entry, filters)) onEntry(entry);
    }
  } finally {
    lines.close();
    stream.destroy();
  }
}

/**
 * 组合筛选后按时间倒序分页；日志量有上限，超管低频操作不会拖垮服务。
 * 关键：按文件倒序读取（最新日期优先），确保 MAX_ENTRIES 配额优先留给最新日志。
 * 若按正序读取，历史文件会先吃满配额并 break，导致当天最新日志永远读不到。
 */
export async function queryLogs(filters = {}, options = {}) {
  const entries = [];
  const maxEntries = Math.max(1, Number(options.maxEntries) || MAX_ENTRIES);
  for (const file of await selectedFiles(logDir(options.dir), filters.date, 'desc')) {
    try {
      await readLogFile(file, filters, (entry) => { if (entries.length < maxEntries) entries.push(entry); });
    } catch (error) {
      console.warn('远程日志读取失败', path.basename(file), error?.message || error);
    }
    if (entries.length >= maxEntries) break;
  }
  entries.sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts));
  const page = Math.max(1, Number(filters.page) || 1);
  const pageSize = Math.min(10, Math.max(1, Number(filters.pageSize) || 10));
  return {
    items: entries.slice((page - 1) * pageSize, page * pageSize),
    total: entries.length,
    page,
    pageSize,
  };
}

/** 同一 Trace-ID 的完整请求链路，按时间升序返回。 */
export async function traceChain(traceId, options = {}) {
  const id = String(traceId || '').trim();
  if (!id) return [];
  const entries = [];
  for (const file of await selectedFiles(logDir(options.dir), options.date)) {
    try {
      await readLogFile(file, { traceId: id }, (entry) => {
        if (String(entry.traceId || '') === id && entries.length < TRACE_LIMIT) entries.push(entry);
      });
    } catch { /* 文件轮转中被删除，跳过即可 */ }
    if (entries.length >= TRACE_LIMIT) break;
  }
  return entries.sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
}
