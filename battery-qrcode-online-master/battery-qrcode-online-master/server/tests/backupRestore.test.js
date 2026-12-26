import test from 'node:test';
import assert from 'node:assert/strict';
import { asBackupItem, isValidBackupKey } from '../src/services/backupRestore.js';
import { resolveDownloadBase } from '../src/services/backupJob.js';

test('恢复 key 校验：严格限定本服务前缀和文件命名', () => {
  const prefix = 'battery-qrcode';
  assert.equal(isValidBackupKey('battery-qrcode/full/battery-qrcode-full-20261206-050000.sql.gz', 'full', prefix), true);
  assert.equal(isValidBackupKey('battery-qrcode/incr/battery-qrcode-incr-20261206-050000.sql.gz', 'incr', prefix), true);
  assert.equal(isValidBackupKey('battery-qrcode/full/battery-qrcode-incr-20261206-050000.sql.gz', 'full', prefix), false);
  assert.equal(isValidBackupKey('battery-qrcode/incr/battery-qrcode-full-20261206-050000.sql.gz', 'incr', prefix), false);
  assert.equal(isValidBackupKey('other/full/battery-qrcode-full-20261206-050000.sql.gz', 'full', prefix), false);
  assert.equal(isValidBackupKey('battery-qrcode/full/../evil.sql.gz', 'full', prefix), false);
  assert.equal(isValidBackupKey(null, 'full', prefix), false);
  assert.equal(isValidBackupKey('battery-qrcode/full/battery-qrcode-full-20261206-050000.sql.gz', 'incr', prefix), false);
});

test('备份列表条目：大小取七牛 fsize，时间按 100 纳秒时间戳换算', () => {
  // 七牛 listPrefix 真实返回：fsize（字节）与 putTime（100 纳秒），没有 size 字段
  const item = {
    key: 'battery-qrcode/full/battery-qrcode-full-20261207-100000.sql.gz',
    fsize: 60880291,
    putTime: 17966088161661582,
  };
  const row = asBackupItem(item, 'full');
  assert.equal(row.size, 60880291, '大小必须取 fsize，不能是 0');
  assert.equal(row.name, 'battery-qrcode-full-20261207-100000.sql.gz');
  // 100 纳秒 / 10000 = 毫秒，得到 2026 年而非 2539 年
  assert.equal(row.createdAt, new Date(17966088161661582 / 10000).toISOString());
  assert.match(row.createdAt, /^2026-12-07/);

  // 兼容个别地方仍传 size 的调用；两者都缺时归 0，不抛错
  assert.equal(asBackupItem({ key: 'a/b.sql.gz', size: 2048 }, 'incr').size, 2048);
  assert.equal(asBackupItem({ key: 'a/b.sql.gz' }, 'full').size, 0);
  // putTime 缺失时生成时间为 null
  assert.equal(asBackupItem({ key: 'a/b.sql.gz', fsize: 10 }, 'full').createdAt, null);
});

test('私有空间下载域名：按区域拼接默认源站域名，可被显式配置覆盖', () => {
  assert.equal(resolveDownloadBase({ qiniu: { bucket: 'inmark', zone: 'Zone_z2' } }), 'https://inmark.z2.qiniu.com');
  assert.equal(resolveDownloadBase({ qiniu: { bucket: 'inmark', zone: 'Zone_na0' } }), 'https://inmark.na0.qiniu.com');
  assert.equal(resolveDownloadBase({ qiniu: { bucket: 'inmark', zone: 'Zone_unknown' } }), 'https://inmark.z2.qiniu.com');
  assert.equal(resolveDownloadBase({ qiniu: { bucket: 'inmark', zone: 'Zone_z2', downloadBaseUrl: 'https://backup.example.com/' } }), 'https://backup.example.com');
});
