import { Router } from 'express';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { authenticate, companyContext } from '../middleware/auth.js';
import { asyncHandler, HttpError } from '../utils.js';
import { briefValue, logEvent } from '../services/auditLog.js';
import { callProductApi, createMcpServer } from '../services/mcpServer.js';
import { PREMIUM_PRICE, PREMIUM_UNIT } from '../../../shared/premium.js';

/**
 * MCP 端点（POST /mcp，Streamable HTTP）。只接受后台创建的访问令牌：
 * 令牌已绑定企业，客户端配置里只需要一个 Authorization 请求头。
 * 无会话状态：每个请求新建一个服务实例，不经 Nginx 做会话粘滞也能水平扩展。
 */
const router = Router();

router.all('/', authenticate, (req, res, next) => {
  if (!req.user.apiToken) return next(new HttpError(403, 'MCP 接入需要访问令牌，请在后台「AI 访问令牌」页创建'));
  // 令牌绑定企业：没带企业头时默认用令牌所属企业
  if (!req.headers['x-company-id']) req.headers['x-company-id'] = String(req.user.apiToken.companyId);
  return companyContext(req, res, next);
}, (req, res, next) => {
  // MCP 是高级功能：企业需加购「高级功能包」。到期后已有的令牌也连不上
  if (!req.company.premiumActive) {
    return next(new HttpError(403, `AI 客户端接入（MCP）是高级功能，需要企业加购「高级功能包」（${PREMIUM_PRICE} 元 / ${PREMIUM_UNIT}）后使用，请联系客服开通`));
  }
  return next();
}, asyncHandler(async (req, res) => {
  const access = { token: req.user.apiToken.raw, companyId: req.company.id, traceId: req.traceId };
  const callApi = (request) => callProductApi(access, request);
  const server = createMcpServer({
    callApi,
    scope: req.user.apiToken.scope,
    // 每次工具调用留痕：谁（令牌）、调了哪个工具、参数摘要，和内部产品接口日志共用同一个 Trace-ID
    onCall: (tool, args) => {
      logEvent('mcp.tool', `MCP 调用工具 ${tool}`, { tool, args: briefValue(args) }, { traceId: req.traceId, user: req.user, companyId: req.company.id, apiToken: req.user.apiToken });
    },
  });
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on('close', () => { void transport.close(); void server.close(); });
  await server.connect(transport);
  // GET / DELETE 不带请求体；只在 POST 时把已解析的请求体交给 SDK
  await transport.handleRequest(req, res, req.method === 'POST' ? req.body : undefined);
}));

export default router;
