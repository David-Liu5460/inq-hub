import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAINTENANCE_PAGE } from '../services/statusPage.js';

/**
 * 维护开关：服务根目录下的标记文件（.maintenance）。存在即进入「系统升级中」。
 * 按请求探测文件是否存在，开关维护不需要重启；发布脚本在替换线上文件前创建、健康检查通过后删除。
 * 也可手动：touch .maintenance 开启，rm .maintenance 关闭。
 */
export const MAINTENANCE_FLAG = process.env.MAINTENANCE_FILE || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../.maintenance');

export const isMaintenanceOn = () => { try { return fs.existsSync(MAINTENANCE_FLAG); } catch { return false; } };

/** 维护期间：健康检查照常放行（发布脚本靠它判断重启成功）；API 返回 503；页面返回静态维护页。 */
export function maintenance(req, res, next) {
  if (!isMaintenanceOn()) return next();
  if (req.path === '/api/health') return next();
  // 数据库恢复期间靠这个标记挡住其它请求，但恢复任务自身的进度查询必须放行
  if (req.path.startsWith('/api/admin/backup/')) return next();
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Retry-After', '60');
  if (req.path.startsWith('/api/')) return res.status(503).json({ message: '系统升级维护中，请稍后再试' });
  return res.status(503).type('html').send(MAINTENANCE_PAGE());
}
