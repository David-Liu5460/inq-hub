import crypto from 'node:crypto';
import { config } from '../config.js';
import { appendLog, sanitizeValue } from '../services/remoteLogs.js';
import { briefObject, withRequestContext } from '../services/auditLog.js';
import { clientIp } from '../utils.js';
import { parseCookies, TOKEN_COOKIE } from '../middleware/auth.js';

// 日志查看接口自身与健康检查不采集，避免查询日志时产生新日志。
const SKIP_PREFIXES = ['/api/health', '/api/admin/remote-logs'];
// 页面访问只记录返回 HTML 的请求；静态资源与上传文件不记，避免刷屏
const SKIP_PAGE_PREFIXES = ['/uploads', '/assets'];
const STATIC_FILE_RE = /\.[a-z0-9]{2,8}$/i;
const TRACE_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

/** 设备类型摘要：判断是微信内打开、手机还是电脑，排查「用户在什么环境操作」。 */
export function deviceType(userAgent) {
  const ua = String(userAgent || '');
  if (!ua) return '未知';
  if (/MicroMessenger/i.test(ua)) return /MiniProgram/i.test(ua) ? '微信小程序' : '微信';
  if (/AlipayClient/i.test(ua)) return '支付宝';
  if (/Douyin|BytedanceWebview|aweme/i.test(ua)) return '抖音';
  if (/Mobile|Android|iPhone|iPad/i.test(ua)) return '手机浏览器';
  if (/bot|spider|crawler/i.test(ua)) return '爬虫';
  return '电脑浏览器';
}

/**
 * 页面请求不经过鉴权中间件，从会话 Cookie 里读出用户 ID（只解码载荷、不校验签名，
 * 仅用于日志标注，不作为任何权限判断的依据）。
 */
export function sessionUserId(cookieHeader) {
  const token = parseCookies(cookieHeader)[TOKEN_COOKIE];
  if (!token) return null;
  try {
    const payload = JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString('utf8'));
    const id = Number(payload.sub);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}

/**
 * 为每个 API 请求生成 Trace-ID 并在响应结束后写一条结构化日志。
 * 挂载在鉴权之前，用户身份在 finish 阶段从 req.user 补齐。
 * - 所有写请求（POST / PUT / PATCH / DELETE）记录请求体摘要，成功也记，用于还原用户提交了什么；
 * - 返回 HTML 的页面请求记录为「页面访问」，用于还原用户先打开哪个页面、再调了哪些接口。
 */
export function requestLog(req, res, next) {
  // /mcp 是 AI 客户端的接入端点，和 API 一样分配 Trace-ID 并记录访问：MCP 工具调用触发的产品接口调用共用同一个链路
  const isApi = req.path.startsWith('/api/') || req.path === '/mcp' || req.path.startsWith('/mcp/');
  const acceptsHtml = String(req.headers.accept || '').includes('text/html');
  const isPageVisit = !isApi && req.method === 'GET' && acceptsHtml
    && !SKIP_PAGE_PREFIXES.some((prefix) => req.path.startsWith(prefix)) && !STATIC_FILE_RE.test(req.path);
  if (!isApi && !isPageVisit) return next();
  if (isApi && SKIP_PREFIXES.some((prefix) => req.path === prefix || req.path.startsWith(`${prefix}/`))) return next();
  const started = process.hrtime.bigint();
  const incoming = String(req.headers['x-trace-id'] || '');
  const traceId = TRACE_ID_RE.test(incoming) ? incoming : crypto.randomUUID();
  req.traceId = traceId;
  res.setHeader('x-trace-id', traceId);
  res.on('finish', () => {
    const durationMs = Number((process.hrtime.bigint() - started) / 1000000n);
    const status = res.statusCode;
    if (isPageVisit) {
      void appendLog({
        level: 'INFO',
        type: 'page',
        traceId,
        userId: sessionUserId(req.headers.cookie),
        method: req.method,
        path: req.path,
        status,
        durationMs,
        ip: clientIp(req),
        device: deviceType(req.headers['user-agent']),
        referrer: String(req.headers.referer || '').slice(0, 200) || undefined,
        ua: String(req.headers['user-agent'] || '').slice(0, 200) || undefined,
      });
      return;
    }
    const error = res.locals?.logError;
    const slow = durationMs >= config.logs.slowMs;
    const level = error || status >= 500 ? 'ERROR' : status >= 400 ? 'WARN' : slow ? 'WARN' : 'INFO';
    const entry = {
      level,
      traceId,
      userId: req.user?.id ?? null,
      userName: req.user?.name ?? null,
      companyId: req.company?.id ?? null,
      // 免登调用：用访问令牌（AI 客户端经 MCP 接入）代替登录态发起的请求，标出令牌名以便与本人操作区分
      ...(req.user?.apiToken ? { apiTokenId: Number(req.user.apiToken.id), apiTokenName: req.user.apiToken.name } : {}),
      method: req.method,
      path: String(req.originalUrl || req.url).split('?')[0],
      status,
      durationMs,
      ip: clientIp(req),
      device: deviceType(req.headers['user-agent']),
      message: error?.message || (status >= 400 ? `请求返回 ${status}` : slow ? `慢请求 ${durationMs}ms` : ''),
    };
    // 写请求记录请求体摘要（只留形状，不含全文），成功的请求也记
    if (!['GET', 'HEAD'].includes(req.method) && req.body && typeof req.body === 'object') entry.body = briefObject(req.body);
    if (status >= 400 || slow) {
      entry.query = sanitizeValue(req.query);
      entry.params = sanitizeValue(req.body);
    }
    if (error?.stack) entry.stack = String(error.stack).slice(0, 4000);
    void appendLog(entry);
  });
  // 绑定链路上下文：之后各路由、服务层以及由本请求触发的后台任务写日志时自动带上 Trace-ID / 用户 / 企业
  return withRequestContext(req, next);
}
