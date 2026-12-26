import { Router } from 'express';
import { authenticate } from '../middleware/auth.js';
import { asyncHandler, HttpError, clientIp } from '../utils.js';
import { logEvent } from '../services/auditLog.js';
import { deviceType } from '../middleware/requestLog.js';

const router = Router();

// 前端行为日志只需登录态，不要求超管或企业订阅状态（日志本身失败也不能影响业务）。
router.use(authenticate);

const EVENT_RE = /^client\.[a-z0-9_.-]{1,60}$/;
const MAX_EVENTS = 20;
const MAX_MESSAGE = 200;
const MAX_DETAIL_CHARS = 4000;

/** 过滤并规整前端上报的事件；事件名限定 client.* 前缀，避免前端伪造服务端动作。 */
export function normalizeClientEvents(raw) {
  if (!Array.isArray(raw) || !raw.length) throw new HttpError(400, '缺少日志事件');
  if (raw.length > MAX_EVENTS) throw new HttpError(400, `单次最多上报 ${MAX_EVENTS} 条事件`);
  const result = [];
  for (const item of raw) {
    if (!item || !EVENT_RE.test(String(item.event || ''))) continue;
    const message = String(item.message || '').trim().slice(0, MAX_MESSAGE) || item.event;
    let detail = item.detail && typeof item.detail === 'object' ? item.detail : {};
    try {
      if (JSON.stringify(detail).length > MAX_DETAIL_CHARS) detail = { truncated: true };
    } catch { detail = {}; }
    result.push({ event: item.event, message, detail });
  }
  return result;
}

/**
 * 采集前端行为日志：与服务端请求日志、动作日志写进同一批按天文件，
 * 可在日志查看页按「用户 / 系统动作」类型、事件名（如 client.fill_materials）、用户或 Trace-ID 检索。
 */
router.post('/', asyncHandler(async (req, res) => {
  const events = normalizeClientEvents(req.body?.events);
  const context = { companyId: Number(req.headers['x-company-id']) || null, ip: clientIp(req) };
  const device = deviceType(req.headers['user-agent']);
  for (const item of events) {
    logEvent(item.event, item.message, { ...item.detail, device }, context);
  }
  res.json({ accepted: events.length });
}));

export default router;
