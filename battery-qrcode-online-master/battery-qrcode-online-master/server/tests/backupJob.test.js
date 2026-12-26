import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  backupStamp,
  dateKeyInTimezone,
  persistStateLocal,
  resolveBackupOptions,
  assertBackupConfig,
  shellQuote,
  writeMysqlCnf,
  runBackup,
  shouldFullBackup,
  parseBinlogPosition,
  parseBackupStamp,
  pickExpiredKeys,
  loadState,
} from '../src/services/backupJob.js';

test('备份时间标记本地时间且补零', () => {
  const date = new Date(2026, 11, 6, 5, 7, 9);
  assert.equal(backupStamp(date), '20261206-050709');
});

test('备份配置合并：显式参数覆盖环境变量，嵌套 qiniu 与 db 不丢失默认值', () => {
  const options = resolveBackupOptions({
    enabled: true,
    qiniu: { bucket: 'other-bucket' },
    db: { database: 'test_db' },
  });
  assert.equal(options.qiniu.bucket, 'other-bucket');
  assert.equal(options.qiniu.prefix, 'battery-qrcode');
  assert.equal(options.qiniu.zone, 'Zone_z2');
  assert.equal(options.db.database, 'test_db');
  assert.equal(options.db.host, '127.0.0.1');
  assert.equal(options.cron, '0 */5 * * *');
  assert.equal(options.timezone, 'Asia/Shanghai');
});

test('七牛配置缺失时明确指出待配置的环境变量', () => {
  assert.throws(
    () => assertBackupConfig(resolveBackupOptions({ qiniu: { accessKey: '', secretKey: '', bucket: '', prefix: '' } })),
    (error) => /BACKUP_QINIU_BUCKET/.test(error.message) && /BACKUP_QINIU_PREFIX/.test(error.message),
  );
  assert.doesNotThrow(() => assertBackupConfig(resolveBackupOptions({
    qiniu: { accessKey: 'ak', secretKey: 'sk', bucket: 'inmark', prefix: 'battery-qrcode' },
  })));
});

test('shell 引号转义命令参数中的单引号', () => {
  assert.equal(shellQuote("/data/a'b"), `'/data/a'"'"'b'`);
});

test('mysqldump 凭据文件权限 600 且包含连接信息', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-cnftest-'));
  try {
    const file = writeMysqlCnf({ host: '127.0.0.1', port: 3306, user: 'root', password: 'p@ss"word' }, dir);
    const content = fs.readFileSync(file, 'utf8');
    assert.match(content, /^\[client\]\n/);
    assert.match(content, /host="127\.0\.0\.1"/);
    assert.match(content, /password="p@ss\\"word"/);
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('备份被关闭时直接跳过，不触发任何 dump 或上传', async () => {
  const result = await runBackup({ enabled: false });
  assert.deepEqual(result, { skipped: true, reason: 'disabled' });
});

test('业务时区日期键：按 Asia/Shanghai 区分自然日', () => {
  // 北京时间 2026-12-06 07:09 对应 UTC 2026-12-05 23:09，日期键应归属 12-06
  const t = new Date('2026-12-05T23:09:00Z');
  assert.equal(dateKeyInTimezone(t, 'Asia/Shanghai'), '2026-12-06');
  assert.equal(dateKeyInTimezone(t, 'UTC'), '2026-12-05');
});

test('全量基线判定：首次、跨自然日或时间无效时触发全量，同日增量不重复全量', () => {
  const now = new Date('2026-12-06T15:00:00+08:00');
  const binlog = { file: 'mysql-bin.000006', position: 569133349 };
  assert.equal(shouldFullBackup(null, now), true);
  // 同一天 10:00 刚做过全量，15:00 这次应走增量
  assert.equal(shouldFullBackup({ lastFullAt: '2026-12-06T10:00:00+08:00', binlog }, now), false);
  // 跨天（昨天）已做全量，今天零点后首跑应重做全量
  assert.equal(shouldFullBackup({ lastFullAt: '2026-12-05T20:00:00+08:00', binlog }, now), true);
  assert.equal(shouldFullBackup({ lastFullAt: 'invalid', binlog }, now), true);
  assert.equal(shouldFullBackup({ lastFullAt: '2026-12-06T10:00:00+08:00', binlog: null }, now), true);
});

test('本地状态跨设备落盘：先写目标目录临时文件再原子替换，内容完整', async () => {
  const srcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'state-src-'));
  const dstDir = fs.mkdtempSync(path.join(os.tmpdir(), 'state-dst-'));
  try {
    const source = path.join(srcDir, 'backup-state.json');
    const content = JSON.stringify({ version: 1, binlog: { file: 'mysql-bin.000006', position: 100 } });
    fs.writeFileSync(source, content);
    const target = path.join(dstDir, 'nested', 'backup-state.json');
    await persistStateLocal(source, target);
    assert.equal(fs.readFileSync(target, 'utf8'), content);
    // 临时文件应被 rename 消费，不残留
    assert.equal(fs.readdirSync(path.join(dstDir, 'nested')).filter((f) => f.endsWith('.tmp')).length, 0);
  } finally {
    fs.rmSync(srcDir, { recursive: true, force: true });
    fs.rmSync(dstDir, { recursive: true, force: true });
  }
});

test('从全量 dump 头部解析一致性 binlog 位点', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dump-head-'));
  try {
    const file = path.join(dir, 'dump.sql');
    fs.writeFileSync(file, [
      '-- MySQL dump 10.13  Distrib 8.0.36',
      'CHANGE MASTER TO MASTER_LOG_FILE=\'mysql-bin.000006\', MASTER_LOG_POS=569133349;',
      'CREATE TABLE `x` (`id` int);',
    ].join('\n'));
    assert.deepEqual(parseBinlogPosition(file), { file: 'mysql-bin.000006', position: 569133349 });
    fs.writeFileSync(file, '-- no binlog here');
    assert.throws(() => parseBinlogPosition(file), /未包含 binlog 位点/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('备份状态文件：损坏或字段缺失返回 null，正常状态可读', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-state-'));
  try {
    const file = path.join(dir, 'backup-state.json');
    assert.equal(loadState(file), null);
    fs.writeFileSync(file, '{ broken');
    assert.equal(loadState(file), null);
    const state = { version: 1, lastFullAt: '2026-12-06T10:00:00.000Z', lastBackupAt: '2026-12-06T15:00:00.000Z', binlog: { file: 'mysql-bin.000006', position: 100 } };
    fs.writeFileSync(file, JSON.stringify(state));
    assert.deepEqual(loadState(file), state);
    delete state.binlog.file;
    fs.writeFileSync(file, JSON.stringify(state));
    assert.equal(loadState(file), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('备份文件名时间戳解析与非法名回退', () => {
  assert.equal(parseBackupStamp('battery-qrcode-incr-20261206-050709.sql.gz', 'incr'), new Date(2026, 11, 6, 5, 7, 9).getTime());
  assert.equal(parseBackupStamp('battery-qrcode-full-20261206-050709.sql.gz', 'full'), new Date(2026, 11, 6, 5, 7, 9).getTime());
  assert.equal(parseBackupStamp('bad-name', 'incr'), null);
});

test('七牛旧备份筛选：全量按份数、增量只留最新全量之后，且只匹配本前缀', () => {
  const now = new Date(2026, 11, 6, 12, 0, 0);
  const prefix = 'battery-qrcode';
  const fullItems = [
    { key: `${prefix}/full/battery-qrcode-full-20261101-000000.sql.gz` },
    { key: `${prefix}/full/battery-qrcode-full-20261108-000000.sql.gz` },
    { key: `${prefix}/full/battery-qrcode-full-20261115-000000.sql.gz` },
    { key: 'other/full/battery-qrcode-full-20260101-000000.sql.gz' },
  ];
  assert.deepEqual(
    pickExpiredKeys(fullItems, { prefix, kind: 'full', maxFullBackups: 2, now }),
    [`${prefix}/full/battery-qrcode-full-20261101-000000.sql.gz`],
  );
  // 最新全量时间：12-05 20:00（北京时间），之前的增量应清理，之后的保留
  const since = new Date(2026, 11, 5, 20, 0, 0).toISOString();
  const incrItems = [
    { key: `${prefix}/incr/battery-qrcode-incr-20261205-100000.sql.gz` }, // 全量前，应删
    { key: `${prefix}/incr/battery-qrcode-incr-20261206-000000.sql.gz` }, // 零点全量后，保留
    { key: `${prefix}/incr/battery-qrcode-incr-20261206-050000.sql.gz` }, // 全量后，保留
    { key: 'other/incr/battery-qrcode-incr-20260101-000000.sql.gz' }, // 非本前缀，忽略
  ];
  assert.deepEqual(
    pickExpiredKeys(incrItems, { prefix, kind: 'incr', maxFullBackups: 2, now, since }),
    [`${prefix}/incr/battery-qrcode-incr-20261205-100000.sql.gz`],
  );
});
