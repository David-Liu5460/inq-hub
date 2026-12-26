import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { createApp } from './app.js';
import { errorHandler } from './middleware/error.js';
import { getUploadRoot } from './services/storage.js';
import { startReminderJob } from './services/reminders.js';
import { startVisitStatsJob } from './services/visitStatsJob.js';
import { renderPublicPage, robotsTxt, sitemapXml } from './ssr.js';
import { resumePendingTranslations } from './services/productTranslationQueue.js';
import { logSystem } from './services/auditLog.js';
import { resumeComplianceTranslations } from './services/companyCompliance.js';
import { pruneOldLogs } from './services/remoteLogs.js';
import { startBackupJob } from './services/backupJob.js';

if (config.env === 'production' && config.jwtSecret.startsWith('development-only')) {
  throw new Error('生产环境必须配置 JWT_SECRET');
}

const dirname = path.dirname(fileURLToPath(import.meta.url));
const app = createApp();
app.use('/uploads', express.static(getUploadRoot(), { maxAge: config.env === 'production' ? '1d' : 0 }));

const publicDir = path.resolve(dirname, '../public');
const indexFile = path.join(publicDir, 'index.html');
const ssrEntry = path.resolve(dirname, '../ssr/entry-server.js');
if (fs.existsSync(indexFile)) {
  app.use(express.static(publicDir, {
    maxAge: config.env === 'production' ? '1h' : 0,
    index: false,
    setHeaders(res, filePath) {
      if (filePath === indexFile) res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    },
  }));
  app.get('/robots.txt', (req, res) => res.type('text/plain').send(robotsTxt()));
  app.get('/sitemap.xml', async (req, res, next) => {
    try { res.type('application/xml').send(await sitemapXml()); } catch (error) { next(error); }
  });
  if (fs.existsSync(ssrEntry)) {
    // 短链接 /t/{企业id}/{产品id}/{二维码id} 与 /trace/{令牌} 渲染同一个公开页，地址栏保持短链接不变
    app.get(['/', '/faq', '/demo', '/trace/:token', '/t/:companyId/:productId/:traceId'], (req, res, next) => {
      renderPublicPage(req, res, { indexFile, ssrEntry }).catch(next);
    });
  }
  app.get('*', (req, res) => {
    res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.sendFile(indexFile);
  });
}
// 页面与静态资源阶段的错误处理（接口阶段的已在 createApp 内处理）
app.use(errorHandler);

app.listen(config.port, () => {
  console.log(`硬蚂电池追溯查询服务已启动：http://127.0.0.1:${config.port}`);
  startReminderJob();
  startVisitStatsJob();
  startBackupJob();
  void pruneOldLogs().catch((error) => console.warn('清理过期远程日志失败', error?.message || error));
  // 恢复失败意味着停在 pending / running 的翻译任务没人接手，公开页会一直缺译文：必须留下可检索的记录
  void resumePendingTranslations().catch((error) => logSystem('ERROR', '恢复后台翻译任务失败', { error: error?.stack || String(error) }));
  void resumeComplianceTranslations().catch((error) => logSystem('ERROR', '恢复企业安全与合规配置翻译任务失败', { error: error?.stack || String(error) }));
});
