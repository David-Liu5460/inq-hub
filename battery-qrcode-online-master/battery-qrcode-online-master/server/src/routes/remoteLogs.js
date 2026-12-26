import { Router } from 'express';
import { authenticate, requireSuperuser } from '../middleware/auth.js';
import { asyncHandler, HttpError, pageParams } from '../utils.js';
import { listLogFiles, queryLogs, traceChain } from '../services/remoteLogs.js';

const router = Router();

// 远程日志含请求参数与错误堆栈，仅系统超级管理员可访问。
router.use(authenticate, requireSuperuser);

const LEVELS = new Set(['INFO', 'WARN', 'ERROR']);
const TYPES = new Set(['request', 'page', 'action', 'system']);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const text = (value, max = 200) => String(value || '').trim().slice(0, max);

function readDate(value) {
  const date = text(value, 10);
  if (date && !DATE_RE.test(date)) throw new HttpError(400, '日期格式应为 YYYY-MM-DD');
  return date;
}

router.get('/list', asyncHandler(async (req, res) => {
  const { page, pageSize } = pageParams(req.query);
  const level = text(req.query.level, 10).toUpperCase();
  if (level && !LEVELS.has(level)) throw new HttpError(400, '日志级别无效');
  const type = text(req.query.type, 10);
  if (type && !TYPES.has(type)) throw new HttpError(400, '日志类型无效');
  // 调用方式筛选：token 仅看免登（访问令牌）调用，session 仅看登录后的操作
  const access = text(req.query.access, 10);
  if (access && !['token', 'session'].includes(access)) throw new HttpError(400, '调用方式无效');
  res.json(await queryLogs({
    level,
    type,
    access,
    date: readDate(req.query.date),
    keyword: text(req.query.keyword),
    traceId: text(req.query.traceId, 64),
    userId: text(req.query.userId, 20),
    companyId: text(req.query.companyId, 20),
    apiPath: text(req.query.apiPath),
    status: text(req.query.status, 3),
    from: text(req.query.from, 30),
    to: text(req.query.to, 30),
    page, pageSize,
  }));
}));

router.get('/files', asyncHandler(async (req, res) => {
  res.json({ items: await listLogFiles() });
}));

router.get('/trace', asyncHandler(async (req, res) => {
  const traceId = text(req.query.traceId, 64);
  if (!traceId) throw new HttpError(400, '缺少 Trace-ID');
  res.json({ items: await traceChain(traceId, { date: readDate(req.query.date) }) });
}));

export default router;
