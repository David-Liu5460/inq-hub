import { exec, execFile } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import cron from 'node-cron';
import mysql from 'mysql2/promise';
import qiniu from 'qiniu';
import { config } from '../config.js';
import { logSystem } from './auditLog.js';

const execFileAsync = promisify(execFile);
const execAsync = promisify(exec);

// 同一进程内防止重叠执行：上一次备份没跑完时直接跳过本次触发
let running = false;

/** 备份文件名中的时间标记（服务器本地时间，便于按日期辨认） */
export function backupStamp(date = new Date()) {
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

/** 合并备份配置：显式参数 > 环境变量（config.backup）> 默认值 */
export function resolveBackupOptions(overrides = {}) {
  const base = config.backup;
  return {
    ...base,
    ...overrides,
    qiniu: { ...base.qiniu, ...(overrides.qiniu || {}) },
    db: { ...config.db, ...(overrides.db || {}) },
  };
}

/** 七牛配置不完整时直接报错，避免本地导出做完才发现传不出去 */
export function assertBackupConfig(options) {
  const missing = [];
  if (!options.qiniu?.accessKey) missing.push('QINIU_ACCESS_KEY / BACKUP_QINIU_ACCESS_KEY');
  if (!options.qiniu?.secretKey) missing.push('QINIU_SECRET_KEY / BACKUP_QINIU_SECRET_KEY');
  if (!options.qiniu?.bucket) missing.push('BACKUP_QINIU_BUCKET');
  if (!options.qiniu?.prefix) missing.push('BACKUP_QINIU_PREFIX');
  if (missing.length) throw new Error(`七牛备份配置不完整：缺少 ${missing.join('、')}`);
}

/** Shell 单引号转义（本地 mysqlbinlog 命令参数） */
export function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'"'"'`)}'`;
}

/** 生成 mysqldump / mysqlbinlog 共用的客户端凭据文件，权限 600 */
export function writeMysqlCnf(db, dir) {
  const cnfPath = path.join(dir, 'db-backup.cnf');
  const options = {
    host: db.host || '127.0.0.1',
    port: db.port || 3306,
    user: db.user || 'root',
    password: db.password || '',
  };
  const content = `[client]\n${Object.entries(options).map(([key, value]) => `${key}=${JSON.stringify(String(value))}`).join('\n')}\n`;
  fs.writeFileSync(cnfPath, content, { mode: 0o600 });
  return cnfPath;
}

/** 备份状态文件：默认放 logs 目录（发布包排除该目录，不会被部署覆盖） */
export function resolveStateFile(options) {
  return options.stateFile || path.join(config.logs.dir, 'backup-state.json');
}

/** 读取本地备份状态；缺失或损坏时返回 null，触发全量基线 */
export function loadState(stateFile) {
  try {
    const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    if (state?.version !== 1 || !state.binlog?.file || !Number.isInteger(state.binlog.position)) return null;
    return state;
  } catch {
    return null;
  }
}

/**
 * 跨设备安全地落盘本地状态。
 * 备份工作目录在 /tmp、状态文件在 logs（/data），两者是不同文件系统，直接 rename 会报 EXDEV，
 * 导致本地 state 永远写不进去 → 每次都误判为首次全量 → 增量恒为空。
 * 做法：先把内容复制到目标目录的临时文件，再在同一目录内原子 rename（同设备）。
 */
export async function persistStateLocal(sourcePath, stateFile) {
  await fsp.mkdir(path.dirname(stateFile), { recursive: true });
  const tmpPath = path.join(path.dirname(stateFile), `.backup-state-${process.pid}-${Date.now()}.tmp`);
  try {
    await fsp.copyFile(sourcePath, tmpPath);
    await fsp.rename(tmpPath, stateFile);
  } catch (error) {
    await fsp.unlink(tmpPath).catch(() => {});
    throw error;
  }
}

/** 指定业务时区的日期键（YYYY-MM-DD），用于判断是否跨日 */
export function dateKeyInTimezone(date, timeZone = 'Asia/Shanghai') {
  const value = date instanceof Date ? date : new Date(date);
  if (!Number.isFinite(value.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(value);
  const part = (type) => parts.find((item) => item.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/**
 * 判断是否需要全量基线：首次，或业务时区当天还没有全量。
 * 每天零点后首跑生成最新全量，同日其余触发走 binlog 增量；显式 forceFull 另行覆盖。
 */
export function shouldFullBackup(state, now, timeZone = 'Asia/Shanghai') {
  if (!state?.lastFullAt || !state.binlog) return true;
  const lastKey = dateKeyInTimezone(new Date(state.lastFullAt), timeZone);
  return lastKey !== dateKeyInTimezone(now, timeZone);
}

/** 从全量 dump 的 --master-data=2 注释中解析一致性 binlog 位点（只读文件头） */
export function parseBinlogPosition(sqlPath) {
  const fd = fs.openSync(sqlPath, 'r');
  let head;
  try {
    const buffer = Buffer.alloc(16 * 1024);
    const bytes = fs.readSync(fd, buffer, 0, buffer.length, 0);
    head = buffer.subarray(0, bytes).toString('utf8');
  } finally {
    fs.closeSync(fd);
  }
  const match = head.match(/CHANGE MASTER TO MASTER_LOG_FILE='([^']+)',\s*MASTER_LOG_POS=(\d+)/i);
  if (!match) throw new Error('全量 dump 未包含 binlog 位点，请确认 --master-data=2 生效');
  return { file: match[1], position: Number(match[2]) };
}

/** 按时间戳前缀解析备份文件名（backupStamp 的本地时间格式） */
export function parseBackupStamp(name, kind) {
  const match = String(name).match(new RegExp(`^battery-qrcode-${kind}-(\\d{8})-(\\d{6})\\.sql\\.gz$`));
  if (!match) return null;
  const [date, time] = match.slice(1);
  return new Date(
    Number(date.slice(0, 4)), Number(date.slice(4, 6)) - 1, Number(date.slice(6, 8)),
    Number(time.slice(0, 2)), Number(time.slice(2, 4)), Number(time.slice(4, 6)),
  ).getTime();
}

/** 计算需要删除的旧备份 key：全量按份数、增量只保留最新全量之后的部分 */
export function pickExpiredKeys(items, { prefix, kind, maxFullBackups, now, since }) {
  const keys = items
    .map((item) => item.key)
    .filter((key) => key.startsWith(`${prefix}/${kind}/`))
    .filter((key) => path.posix.basename(key).startsWith(`battery-qrcode-${kind}-`) && key.endsWith('.sql.gz'));
  if (kind === 'full') {
    return keys.sort().reverse().slice(maxFullBackups);
  }
  // 最新全量已包含此前所有变更，其之前的增量失去恢复价值，只保留全量之后的增量
  const sinceMs = since ? new Date(since).getTime() : NaN;
  const cutoff = Number.isFinite(sinceMs) ? sinceMs : now.getTime();
  return keys.filter((key) => {
    const stamp = parseBackupStamp(path.posix.basename(key), 'incr');
    return stamp === null || stamp < cutoff;
  });
}

/** 当前 binlog 位点（SHOW MASTER STATUS），root 具备 REPLICATION SLAVE 权限；basePath 是 binlog 文件所在目录（log_bin_basename） */
async function currentBinlog(db) {
  const connection = await mysql.createConnection({ ...db, multipleStatements: false });
  try {
    const [rows] = await connection.query('SHOW MASTER STATUS');
    if (!rows.length) throw new Error('SHOW MASTER STATUS 为空：MySQL 未开启 binlog');
    const [variables] = await connection.query("SHOW VARIABLES LIKE 'log_bin_basename'").catch(() => [[]]);
    return { file: rows[0].File, position: Number(rows[0].Position), basePath: variables[0]?.Value || null };
  } finally {
    await connection.end();
  }
}

async function dumpFullDatabase(db, workDir, stamp, timeoutMs) {
  const cnfPath = writeMysqlCnf(db, workDir);
  const sqlPath = path.join(workDir, `battery-qrcode-full-${stamp}.sql`);
  try {
    // --defaults-extra-file 必须是第一个参数；--master-data=2 把一致性位点写成注释
    await execFileAsync('mysqldump', [
      `--defaults-extra-file=${cnfPath}`,
      '--single-transaction', '--quick', '--routines', '--triggers', '--master-data=2',
      `--result-file=${sqlPath}`,
      db.database,
    ], { timeout: timeoutMs });
    const binlog = parseBinlogPosition(sqlPath);
    await execFileAsync('gzip', ['-f', sqlPath], { timeout: timeoutMs });
    return {
      files: [{ path: `${sqlPath}.gz`, name: `battery-qrcode-full-${stamp}.sql.gz` }],
      binlog,
    };
  } finally {
    await fsp.unlink(cnfPath).catch(() => {});
  }
}

/** mysqlbinlog 的可执行文件：BACKUP_MYSQLBINLOG 指定的优先，其次是 PATH 里的，最后是 MySQL 官方安装的常见位置 */
export function binlogBinaries(env = process.env) {
  return [...new Set([env.BACKUP_MYSQLBINLOG, 'mysqlbinlog', '/usr/local/mysql/bin/mysqlbinlog'].filter(Boolean))];
}

/** 命令报错的原因：取 stderr 的最后一行（mysqlbinlog 把原因写在最后一行） */
const failureReason = (error) => {
  const lines = String(error?.stderr || '').trim().split('\n').map((line) => line.trim()).filter(Boolean);
  return lines.pop() || String(error?.message || error || '未知错误').split('\n').pop();
}

/** 执行一次 mysqlbinlog 导出；成功返回 null，失败返回原因（并清掉可能写了一半的文件） */
async function exportBinlog(args, sqlPath, timeoutMs) {
  try {
    await execAsync(`${args.map(shellQuote).join(' ')} > ${shellQuote(sqlPath)}`, { timeout: timeoutMs });
    return null;
  } catch (error) {
    await fsp.rm(sqlPath, { force: true }).catch(() => {});
    return failureReason(error);
  }
}

/**
 * 导出上次位点至当前位点的 binlog 增量 SQL；binlog 已轮转返回 { rotated }，无新数据返回 null。
 * 依次尝试几种读法，全部失败时抛出汇总各次原因的错误：
 * 1. 从服务器远程读取（--read-from-remote-server）。服务器的 mysqlbinlog 与 MySQL 不是同一家的（如 MySQL 8.0 配了
 *    MariaDB 的客户端工具）时会直接拒绝：Master reported unrecognized MariaDB version；
 * 2. 直接读服务器本地的 binlog 文件（服务进程需要有 binlog 目录的读权限）。
 */
async function dumpBinlogIncrement(db, from, workDir, stamp, timeoutMs) {
  const to = await currentBinlog(db);
  if (to.file !== from.file) return { rotated: true, binlog: to };
  if (to.position <= from.position) return null;
  const cnfPath = writeMysqlCnf(db, workDir);
  const sqlPath = path.join(workDir, `battery-qrcode-incr-${stamp}.sql`);
  const range = [`--defaults-extra-file=${cnfPath}`, `--start-position=${from.position}`, `--stop-position=${to.position}`];
  const localFile = to.basePath ? path.join(path.dirname(to.basePath), from.file) : null;
  try {
    const failures = [];
    for (const binary of binlogBinaries()) {
      const reason = await exportBinlog([binary, ...range, '--read-from-remote-server', `--host=${db.host || '127.0.0.1'}`, `--port=${db.port || 3306}`, from.file], sqlPath, timeoutMs);
      if (!reason) {
        await execFileAsync('gzip', ['-f', sqlPath], { timeout: timeoutMs });
        return { files: [{ path: `${sqlPath}.gz`, name: `battery-qrcode-incr-${stamp}.sql.gz` }], binlog: to };
      }
      failures.push(`${binary} 远程读取失败：${reason}`);
    }
    if (localFile) {
      for (const binary of binlogBinaries()) {
        const reason = await exportBinlog([binary, ...range, localFile], sqlPath, timeoutMs);
        if (!reason) {
          await execFileAsync('gzip', ['-f', sqlPath], { timeout: timeoutMs });
          return { files: [{ path: `${sqlPath}.gz`, name: `battery-qrcode-incr-${stamp}.sql.gz` }], binlog: to };
        }
        failures.push(`${binary} 读取本地文件 ${localFile} 失败：${reason}`);
      }
    }
    throw new Error(failures.join('；'));
  } finally {
    await fsp.unlink(cnfPath).catch(() => {});
  }
}

async function directoryHasFiles(root) {
  try {
    for (const entry of await fsp.readdir(root, { withFileTypes: true })) {
      if (entry.isFile()) return true;
      if (entry.isDirectory() && await directoryHasFiles(path.join(root, entry.name))) return true;
    }
  } catch {
    return false;
  }
  return false;
}

async function archiveUploads(workDir, stamp, timeoutMs) {
  const uploadRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../uploads');
  if (!(await directoryHasFiles(uploadRoot))) return null;
  const name = `battery-qrcode-${stamp}-uploads.tar.gz`;
  const target = path.join(workDir, name);
  const env = { ...process.env, COPYFILE_DISABLE: '1' };
  const extra = process.platform === 'darwin' ? ['--no-xattrs'] : [];
  await execFileAsync('tar', ['-czf', target, ...extra, '-C', uploadRoot, '.'], { timeout: timeoutMs, env });
  return { path: target, name };
}

/** 创建七牛备份存储（上传 / 列举 / 删除） */
export function createQiniuStore({ accessKey, secretKey, bucket, zone = 'Zone_z2' }) {
  const mac = new qiniu.auth.digest.Mac(accessKey, secretKey);
  const qiniuConfig = new qiniu.conf.Config({ zone: qiniu.zone[zone] || qiniu.zone.Zone_z2 });
  const uploader = new qiniu.form_up.FormUploader(qiniuConfig);
  const manager = new qiniu.rs.BucketManager(mac, qiniuConfig);
  return {
    bucket,
    upload(key, localPath) {
      return new Promise((resolve, reject) => {
        const policy = new qiniu.rs.PutPolicy({ scope: `${bucket}:${key}` });
        const token = policy.uploadToken(mac);
        const putExtra = new qiniu.form_up.PutExtra();
        uploader.putFile(token, key, localPath, putExtra, (error, body, info) => {
          if (error) return reject(error);
          if (info.statusCode !== 200) return reject(new Error(`七牛上传失败 HTTP ${info.statusCode}: ${JSON.stringify(body)}`));
          resolve(body);
        });
      });
    },
    list(prefix) {
      return new Promise((resolve, reject) => {
        // SDK 7.15 起 listPrefix 签名为 (bucket, options, callback)，prefix 放在 options 里
        manager.listPrefix(bucket, { prefix, limit: 1000 }, (error, body, info) => {
          if (error) return reject(error);
          if (info.statusCode !== 200) return reject(new Error(`七牛列举失败 HTTP ${info.statusCode}: ${JSON.stringify(body)}`));
          resolve(body.items || []);
        });
      });
    },
    remove(key) {
      return new Promise((resolve) => manager.delete(bucket, key, () => resolve()));
    },
    /** 私有空间下载签名（bucket 无 CDN 域名时用默认源站域名 + 签名 URL） */
    privateDownloadUrl(baseUrl, key, expiresSeconds = 3600) {
      return manager.privateDownloadUrl(baseUrl, key, Math.floor(Date.now() / 1000) + expiresSeconds);
    },
  };
}

/** 默认下载域名：七牛私有空间未绑定 CDN 域名时使用区域源站域名，可被 BACKUP_QINIU_DOWNLOAD_BASE 覆盖 */
export function resolveDownloadBase(options) {
  if (options.qiniu?.downloadBaseUrl) return String(options.qiniu.downloadBaseUrl).replace(/\/+$/, '');
  const zoneSuffix = { Zone_z0: 'z0', Zone_z1: 'z1', Zone_z2: 'z2', Zone_na0: 'na0', Zone_as0: 'as0' }[options.qiniu?.zone] || 'z2';
  return `https://${options.qiniu.bucket}.${zoneSuffix}.qiniu.com`;
}

/**
 * 执行一次备份：按状态自动选择「全量基线」或「binlog 增量」，上传到七牛并更新位点。
 * 每天零点后首跑、首次运行、binlog 轮转或 --full 时走全量；同日其余触发只传增量片段。
 */
export async function runBackup(overrides = {}) {
  if (running) return { skipped: true, reason: 'running' };
  const options = resolveBackupOptions(overrides);
  if (!options.enabled) return { skipped: true, reason: 'disabled' };
  assertBackupConfig(options);
  running = true;
  const now = new Date();
  const stamp = backupStamp(now);
  const stateFile = resolveStateFile(options);
  let workDir;
  try {
    workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'battery-qrcode-backup-'));
    const state = loadState(stateFile);
    let mode = 'full';
    let prepared;
    let incrError = null;
    if (!overrides.forceFull && !shouldFullBackup(state, now, options.timezone)) {
      try {
        prepared = await dumpBinlogIncrement(options.db, state.binlog, workDir, stamp, options.timeoutMs);
        if (prepared?.rotated) prepared = null; // binlog 轮转：降级为全量基线
        if (prepared) mode = 'incremental';
      } catch (error) {
        // 增量导出不可用（如服务器的 mysqlbinlog 与 MySQL 版本不匹配）：本次改做全量，保证每个周期都有可恢复的备份；
        // 原因记进状态文件，备份页面据此提示「增量备份暂不可用」
        prepared = null;
        incrError = error?.message || String(error);
        logSystem('WARN', '增量备份导出失败，本次改为全量备份', { error: incrError });
      }
    }
    if (!prepared) prepared = await dumpFullDatabase(options.db, workDir, stamp, options.timeoutMs);

    const store = createQiniuStore(options.qiniu);
    const prefix = String(options.qiniu.prefix).replace(/\/+$/, '');
    const subDir = mode === 'full' ? 'full' : 'incr';
    const uploaded = [];
    for (const file of prepared.files) {
      const key = `${prefix}/${subDir}/${file.name}`;
      await store.upload(key, file.path);
      uploaded.push(key);
    }
    const uploads = await archiveUploads(workDir, stamp, options.timeoutMs);
    if (uploads) {
      const key = `${prefix}/${uploads.name}`;
      await store.upload(key, uploads.path);
      uploaded.push(key);
    }

    const nextState = {
      version: 1,
      lastFullAt: mode === 'full' ? now.toISOString() : state.lastFullAt,
      lastBackupAt: now.toISOString(),
      binlog: prepared.binlog,
      // 增量导出不可用的原因；增量正常后不再记录
      ...(incrError ? { incrementalError: incrError } : {}),
    };
    const statePath = path.join(workDir, 'backup-state.json');
    fs.writeFileSync(statePath, `${JSON.stringify(nextState, null, 2)}\n`, { mode: 0o600 });
    await store.upload(`${prefix}/backup-state.json`, statePath);

    // 清理在上传成功之后执行；删除失败只记告警，不影响本次备份结果
    // 增量清理以「最新全量时间」为界：全量已整合此前变更，只保留全量之后产生的增量（只留当天）
    try {
      const cleanupArgs = { prefix, maxFullBackups: options.maxFullBackups, now, since: nextState.lastFullAt };
      for (const kind of ['full', 'incr']) {
        const items = await store.list(`${prefix}/${kind}/`);
        for (const key of pickExpiredKeys(items, { ...cleanupArgs, kind })) await store.remove(key);
      }
    } catch (error) {
      logSystem('WARN', '七牛旧备份清理失败', { error: error?.message || String(error) });
    }

    // 远端成功后才落盘本地状态，避免上传失败却推进位点。
    // 用跨设备安全写法：/tmp 工作目录与 logs 目录不同文件系统，直接 rename 会 EXDEV。
    await persistStateLocal(statePath, stateFile);
    const result = {
      ok: true,
      mode,
      stamp,
      files: uploaded,
      binlog: `${prepared.binlog.file}:${prepared.binlog.position}`,
      // 本次本应做增量但导出失败、改为全量时的原因
      ...(incrError ? { incrError } : {}),
      bucket: `${options.qiniu.bucket}/${prefix}`,
    };
    logSystem('INFO', '异地备份完成', result);
    return result;
  } catch (error) {
    logSystem('ERROR', '异地备份失败', { error: error?.stack || String(error) });
    throw error;
  } finally {
    running = false;
    if (workDir) await fsp.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

/** 启动定时任务（默认每 5 小时一次，内部按状态决定全量或增量）。 */
export function startBackupJob() {
  const options = config.backup;
  if (!options.enabled) {
    console.log('异地自动备份已禁用（BACKUP_ENABLED=false）');
    return;
  }
  if (!options.qiniu.bucket || !options.qiniu.prefix) {
    logSystem('WARN', '异地自动备份未启动：未配置七牛 bucket / 前缀（BACKUP_QINIU_BUCKET / BACKUP_QINIU_PREFIX）');
    return;
  }
  cron.schedule(options.cron, () => {
    runBackup().catch((error) => console.error('异地备份任务失败', error?.message || error));
  }, { timezone: options.timezone });
  console.log(`异地自动备份已启动：${options.cron}（${options.timezone}），每日零点全量 / 其余时段增量，全量保留 ${options.maxFullBackups} 份 → 七牛 ${options.qiniu.bucket}/${options.qiniu.prefix}`);
}
