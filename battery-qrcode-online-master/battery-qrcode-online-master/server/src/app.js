import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { config } from './config.js';
import { errorHandler, notFound } from './middleware/error.js';
import authRoutes from './routes/auth.js';
import companyRoutes from './routes/companies.js';
import productRoutes from './routes/products.js';
import templateRoutes from './routes/templates.js';
import labelRoutes from './routes/labels.js';
import traceRoutes from './routes/traces.js';
import serialRangeRoutes from './routes/serialRanges.js';
import verificationRoutes from './routes/verifications.js';
import dynamicRecordRoutes from './routes/dynamicRecords.js';
import dataTransferRoutes from './routes/dataTransfers.js';
import publicRoutes from './routes/public.js';
import dashboardRoutes from './routes/dashboard.js';
import adminRoutes from './routes/admin.js';
import uploadRoutes from './routes/uploads.js';
import remoteLogRoutes from './routes/remoteLogs.js';
import clientLogRoutes from './routes/clientLogs.js';
import mcpRoutes from './routes/mcp.js';
import backupRoutes from './routes/backup.js';
import docDeclarationRoutes from './routes/docDeclarations.js';
import { maintenance } from './middleware/maintenance.js';
import { requestLog } from './middleware/requestLog.js';

/**
 * 组装应用（中间件 + 全部 API 路由 + 404），不含静态页面与监听。
 * 线上由 index.js 调用后挂静态资源并启动；接口测试直接调用它启动一个真实服务。
 */
export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  const cdnSources = config.cdnOrigin ? [config.cdnOrigin] : [];
  app.use(helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: {
      directives: {
        scriptSrc: ["'self'", ...cdnSources],
        styleSrc: ["'self'", "'unsafe-inline'", ...cdnSources],
        fontSrc: ["'self'", 'data:', ...cdnSources],
        imgSrc: ["'self'", 'data:', ...cdnSources],
        // PDF、图标等附件统一经同源代理转发（/api/public/preview/...），不直连对象存储域，
        // 显式声明 connect-src 仅允许同源，避免后续误将 CDN 域加入白名单。
        connectSrc: ["'self'"],
      },
    },
  }));
  app.use(cors({ origin: config.env === 'production' ? false : true, credentials: true }));
  app.use(express.json({ limit: '3mb' }));
  app.use(express.urlencoded({ extended: true, limit: '3mb' }));
  // 请求日志要读到 req.body，且必须早于鉴权与路由，才能在 finish 时补齐用户身份和错误堆栈
  app.use(requestLog);
  // 维护开关（标记文件存在即生效）：页面显示静态「系统升级中」，API 返回 503，健康检查放行
  app.use(maintenance);
  // 访问令牌（AI 客户端经 MCP 接入）不占按 IP 的额度：MCP 在服务器内部逐个调用产品接口，
  // 来源 IP 都是本机，按 IP 限流会误伤；令牌有独立的按令牌限流（见 services/apiTokens.js）
  // RATE_LIMIT_MAX=0 时关闭按 IP 限流（仅接口测试使用：测试进程会在一分钟内发起远超额度的请求）
  const apiRateLimit = config.rateLimitMax > 0
    ? rateLimit({
      windowMs: 60 * 1000, limit: config.rateLimitMax, standardHeaders: true, legacyHeaders: false,
      skip: (req) => String(req.headers.authorization || '').startsWith('Bearer bpat_'),
    })
    : (req, res, next) => next();
  app.use('/api', apiRateLimit);

  app.get('/api/health', (req, res) => res.json({ status: 'ok', service: 'battery-qrcode-online' }));
  app.use('/api/auth', authRoutes);
  app.use('/api/companies', companyRoutes);
  app.use('/api/products', productRoutes);
  // DoC：/api/companies/:id/doc/signatures（企业签名库）、/api/products/:id/doc（声明文件实时预览），鉴权只作用于该路径
  app.use('/api/products', docDeclarationRoutes);
  app.use('/api/companies', docDeclarationRoutes);
  app.use('/api/templates', templateRoutes);
  app.use('/api/labels', labelRoutes);
  app.use('/api/traces', traceRoutes);
  app.use('/api/serial-ranges', serialRangeRoutes);
  app.use('/api/verifications', verificationRoutes);
  app.use('/api/dynamic-records', dynamicRecordRoutes);
  app.use('/api/data-transfers', dataTransferRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  // 远程日志与备份恢复挂在 /api/admin 之前，避免被系统管理路由的通用中间件重复处理
  app.use('/api/client-logs', clientLogRoutes);
  app.use('/api/admin/remote-logs', remoteLogRoutes);
  app.use('/api/admin/backup', backupRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/uploads', uploadRoutes);
  app.use('/api/public', publicRoutes);
  // MCP 接入端点（AI 客户端），只接受后台创建的访问令牌
  app.use('/mcp', mcpRoutes);
  app.use('/api', notFound);
  // 接口阶段的统一错误处理：业务错误按状态码返回 JSON，未预期异常返回 500。
  // 页面与静态资源挂在它之后（见 index.js），那边另有同一个错误处理中间件负责返回友好页面。
  app.use(errorHandler);
  return app;
}
