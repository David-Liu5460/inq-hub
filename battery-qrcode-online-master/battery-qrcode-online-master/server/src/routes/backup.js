import { Router } from 'express';
import { authenticate, requireSuperuser } from '../middleware/auth.js';
import { asyncHandler, HttpError } from '../utils.js';
import { getActiveRestore, getRestoreStatus, listBackups, startRestore } from '../services/backupRestore.js';
import { logEvent } from '../services/auditLog.js';
import { config } from '../config.js';

const router = Router();
router.use(authenticate, requireSuperuser);

function assertRoot(req) {
  if (!req.user?.isRootSuperuser) throw new HttpError(403, '仅主超级管理员可以恢复数据');
}

/** 七牛凭证缺失时直接给出提示，而不是带着空密钥去请求七牛、最后以「服务器异常」收场。 */
function assertBackupConfigured() {
  const { accessKey, secretKey, bucket, prefix } = config.backup.qiniu;
  if (!accessKey || !secretKey || !bucket || !prefix) {
    throw new HttpError(400, '七牛备份配置不完整，无法读取或恢复备份（BACKUP_QINIU_ACCESS_KEY / BACKUP_QINIU_SECRET_KEY / BACKUP_QINIU_BUCKET / BACKUP_QINIU_PREFIX）');
  }
}

/** 列出七牛上可恢复的备份文件 */
router.get('/list', asyncHandler(async (req, res) => {
  assertBackupConfigured();
  res.json(await listBackups());
}));

/** 启动恢复任务（异步，恢复期间自动开启维护页）；仅主超级管理员 */
router.post('/restore', asyncHandler(async (req, res) => {
  assertRoot(req);
  assertBackupConfigured();
  const fullKey = req.body?.fullKey;
  const incrKeys = Array.isArray(req.body?.incrKeys) ? req.body.incrKeys : [];
  const task = startRestore({ fullKey, incrKeys, operatorId: req.user.id });
  logEvent('backup.restore', '发起数据库在线恢复', {
    taskId: task.id, fullKey: task.fullKey, incrKeys: task.incrKeys, operatorId: req.user.id,
  }, req, 'WARN');
  res.json({ ...task, message: '恢复任务已启动，期间站点会进入维护状态' });
}));

/** 查询任务进度：带 taskId 查指定任务，不带则返回当前进行中的任务 */
router.get('/status', asyncHandler(async (req, res) => {
  const task = req.query.taskId ? getRestoreStatus(req.query.taskId) : getActiveRestore();
  res.json({ task });
}));

export default router;
