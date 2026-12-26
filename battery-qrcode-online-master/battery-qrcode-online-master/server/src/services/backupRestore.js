import crypto from 'node:crypto';
import { exec, execFile } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { config } from '../config.js';
import { HttpError } from '../utils.js';
import { MAINTENANCE_FLAG } from '../middleware/maintenance.js';
import { logSystem } from './auditLog.js';
import { backupStamp, createQiniuStore, loadState, resolveDownloadBase, resolveStateFile, shellQuote, writeMysqlCnf } from './backupJob.js';

const execAsync = promisify(exec);
const execFileAsync = promisify(execFile);

const tasks = new Map();
let activeTaskId = null;
const TASK_TTL = 24 * 60 * 60 * 1000;

/** 校验 key 严格属于本服务的备份前缀，避免任意对象被当作 SQL 导入 */
export function isValidBackupKey(key, kind, prefix) {
  if (typeof key !== 'string') return false;
  if (!key.startsWith(`${prefix}/${kind}/`)) return false;
  const name = path.posix.basename(key);
  return kind === 'full'
    ? /^battery-qrcode-full-\d{8}-\d{6}\.sql\.gz$/.test(name)
    : /^battery-qrcode-incr-\d{8}-\d{6}\.sql\.gz$/.test(name);
}

// 七牛 listPrefix 返回的对象条目：文件大小字段是 fsize（单位字节），没有 size 字段；
// putTime 是 100 纳秒为单位的 Unix 时间戳，换算毫秒须除以 10000（不是 1000）。
export const asBackupItem = (item, kind) => ({
  key: item.key,
  name: path.posix.basename(item.key),
  kind,
  size: Number(item.fsize ?? item.size) || 0,
  createdAt: item.putTime ? new Date(Number(item.putTime) / 10000).toISOString() : null,
});

/** 本机的备份任务状态：最近一次全量 / 备份的时间，以及增量导出不可用的原因（没有则不返回该字段） */
export function backupStateSummary() {
  const state = loadState(resolveStateFile(config.backup));
  if (!state) return null;
  return {
    lastFullAt: state.lastFullAt || null,
    lastBackupAt: state.lastBackupAt || null,
    ...(state.incrementalError ? { incrementalError: state.incrementalError } : {}),
  };
}

/** 列出七牛上可恢复的全量 / 增量 / 恢复前快照，按 key 倒序（最新在前）；state 为本机备份任务的状态 */
export async function listBackups() {
  const options = config.backup;
  const store = createQiniuStore(options.qiniu);
  const prefix = String(options.qiniu.prefix).replace(/\/+$/, '');
  const [full, incr, snapshots] = await Promise.all([
    store.list(`${prefix}/full/`),
    store.list(`${prefix}/incr/`),
    store.list(`${prefix}/pre-restore/`).catch(() => []),
  ]);
  const descending = (items) => [...items].sort((a, b) => b.key.localeCompare(a.key));
  return {
    bucket: options.qiniu.bucket,
    prefix,
    full: descending(full.map((item) => asBackupItem(item, 'full'))),
    incr: descending(incr.map((item) => asBackupItem(item, 'incr'))),
    snapshots: descending(snapshots.map((item) => asBackupItem(item, 'pre-restore'))).slice(0, 8),
    state: backupStateSummary(),
  };
}

async function downloadToLocal(store, key, target, baseUrl, timeoutMs) {
  const url = store.privateDownloadUrl(baseUrl, key, Math.max(600, Math.ceil(timeoutMs / 1000)));
  const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok || !response.body) throw new Error(`下载备份失败 ${key}：HTTP ${response.status}`);
  await pipeline(Readable.fromWeb(response.body), fs.createWriteStream(target));
}

async function decompress(gzPath, sqlPath, timeoutMs) {
  await execAsync(`gzip -dc ${shellQuote(gzPath)} > ${shellQuote(sqlPath)}`, { timeout: timeoutMs });
}

async function importSql(sqlPath, db, timeoutMs) {
  const cnfPath = writeMysqlCnf(db, path.dirname(sqlPath));
  try {
    await execAsync(`mysql --defaults-extra-file=${shellQuote(cnfPath)} ${shellQuote(db.database)} < ${shellQuote(sqlPath)}`, { timeout: timeoutMs });
  } finally {
    await fsp.unlink(cnfPath).catch(() => {});
  }
}

/** 恢复前把当前库快照传到七牛，误恢复时可再用这份快照回滚 */
async function snapshotCurrentDatabase(store, prefix, workDir, stamp, timeoutMs) {
  const cnfPath = writeMysqlCnf(config.db, workDir);
  const sqlPath = path.join(workDir, `pre-restore-${stamp}.sql`);
  try {
    await execFileAsync('mysqldump', [
      `--defaults-extra-file=${cnfPath}`,
      '--single-transaction', '--quick', '--routines', '--triggers',
      `--result-file=${sqlPath}`,
      config.db.database,
    ], { timeout: timeoutMs });
    await execFileAsync('gzip', ['-f', sqlPath], { timeout: timeoutMs });
    const name = `pre-restore-${stamp}.sql.gz`;
    await store.upload(`${prefix}/pre-restore/${name}`, `${sqlPath}.gz`);
    return name;
  } finally {
    await fsp.unlink(cnfPath).catch(() => {});
  }
}

function serializeTask(task) {
  if (!task) return null;
  const { id, status, step, total, done, fullKey, incrKeys, snapshot, error, startedAt, finishedAt, operatorId } = task;
  return { id, status, step, total, done, fullKey, incrKeys, snapshot, error, startedAt, finishedAt, operatorId };
}

async function execute(task) {
  const options = config.backup;
  const store = createQiniuStore(options.qiniu);
  const prefix = String(options.qiniu.prefix).replace(/\/+$/, '');
  const baseUrl = resolveDownloadBase(options);
  let workDir;
  let maintenanceOn = false;
  try {
    workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'battery-qrcode-restore-'));
    task.step = '备份当前数据';
    task.snapshot = await snapshotCurrentDatabase(store, prefix, workDir, backupStamp(), options.timeoutMs);

    // 维护页阻止其它请求写入；恢复 API 自身在中间件里单独放行
    fs.writeFileSync(MAINTENANCE_FLAG, `${task.id}\n`);
    maintenanceOn = true;

    const keys = [task.fullKey, ...task.incrKeys];
    task.total = keys.length;
    for (const key of keys) {
      task.step = `正在恢复 ${path.posix.basename(key)}`;
      const gzPath = path.join(workDir, path.posix.basename(key));
      await downloadToLocal(store, key, gzPath, baseUrl, options.timeoutMs);
      const sqlPath = gzPath.replace(/\.gz$/, '');
      await decompress(gzPath, sqlPath, options.timeoutMs);
      await importSql(sqlPath, config.db, options.timeoutMs);
      task.done += 1;
    }
    task.status = 'done';
    task.step = '恢复完成';
    logSystem('INFO', '数据库在线恢复完成', { taskId: task.id, fullKey: task.fullKey, incrKeys: task.incrKeys, snapshot: task.snapshot, operatorId: task.operatorId });
  } catch (error) {
    task.status = 'failed';
    task.error = error?.message || String(error);
    task.step = '恢复失败';
    logSystem('ERROR', '数据库在线恢复失败', { taskId: task.id, error: error?.stack || String(error), operatorId: task.operatorId });
  } finally {
    if (maintenanceOn) await fsp.rm(MAINTENANCE_FLAG, { force: true }).catch(() => {});
    if (workDir) await fsp.rm(workDir, { recursive: true, force: true }).catch(() => {});
    task.finishedAt = new Date().toISOString();
    activeTaskId = null;
    setTimeout(() => tasks.delete(task.id), TASK_TTL).unref?.();
  }
}

/** 启动异步恢复任务；同时只允许一个任务，增量按文件名时间顺序执行 */
export function startRestore({ fullKey, incrKeys = [], operatorId = null } = {}) {
  if (activeTaskId && tasks.get(activeTaskId)?.status === 'running') throw new HttpError(409, '已有恢复任务正在执行，请等待完成');
  const prefix = String(config.backup.qiniu.prefix).replace(/\/+$/, '');
  if (!isValidBackupKey(fullKey, 'full', prefix)) throw new HttpError(400, '无效的全量备份文件');
  const uniqueIncr = [...new Set(incrKeys)];
  if (uniqueIncr.some((key) => !isValidBackupKey(key, 'incr', prefix))) throw new HttpError(400, '存在无效的增量备份文件');
  const sortedIncr = uniqueIncr.sort();
  const task = {
    id: crypto.randomUUID(),
    status: 'running',
    step: '准备中',
    total: sortedIncr.length + 1,
    done: 0,
    fullKey,
    incrKeys: sortedIncr,
    snapshot: null,
    error: null,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    operatorId,
  };
  tasks.set(task.id, task);
  activeTaskId = task.id;
  void execute(task);
  return serializeTask(task);
}

export function getRestoreStatus(taskId) {
  return serializeTask(tasks.get(String(taskId || '')));
}

export function getActiveRestore() {
  return activeTaskId ? serializeTask(tasks.get(activeTaskId)) : null;
}

const sweep = setInterval(() => {
  const deadline = Date.now() - TASK_TTL;
  for (const [id, task] of tasks) {
    if (task.status !== 'running' && new Date(task.finishedAt || task.startedAt).getTime() < deadline) tasks.delete(id);
  }
}, 60 * 60 * 1000);
sweep.unref?.();
