import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  appendLog, isValidLogFile, listLogFiles, matchLogEntry, parseLogLine,
  pruneOldLogs, queryLogs, sanitizeValue, traceChain,
} from '../src/services/remoteLogs.js';

const tempDir = () => fsp.mkdtemp(path.join(os.tmpdir(), 'remote-logs-'));

test('请求参数脱敏：凭据隐藏、联系方式打码、超长与深层内容截断', () => {
  const masked = sanitizeValue({
    password: '123456',
    token: 'abc',
    Authorization: 'Bearer xxx',
    email: 'alice@example.com',
    phone: '13800138000',
    nested: { apiKey: 'secret', title: 'x'.repeat(600) },
    list: Array.from({ length: 30 }, (_, index) => index),
    deep: { a: { b: { c: { d: { e: 'too deep' } } } } },
  });
  assert.equal(masked.password, '[已隐藏]');
  assert.equal(masked.token, '[已隐藏]');
  assert.equal(masked.Authorization, '[已隐藏]');
  assert.equal(masked.nested.apiKey, '[已隐藏]');
  assert.equal(masked.email, 'a***@example.com');
  assert.equal(masked.phone, '138******00');
  assert.equal(masked.nested.title.length, 501);
  assert.equal(masked.list.length, 20);
  assert.equal(masked.deep.a.b.c, '[已省略]');
});

test('日志行解析忽略非法内容与数组', () => {
  const entry = { ts: '2026-11-06T10:00:00.000Z', level: 'INFO' };
  assert.deepEqual(parseLogLine(JSON.stringify(entry)), entry);
  assert.equal(parseLogLine('not json'), null);
  assert.equal(parseLogLine('[]'), null);
  assert.equal(parseLogLine('{}'), null);
  assert.equal(parseLogLine(''), null);
});

test('日志文件名严格校验，阻止任意路径读取', () => {
  assert.equal(isValidLogFile('app-2026-11-06.log'), true);
  assert.equal(isValidLogFile('app-2026-11-06.2.log'), true);
  assert.equal(isValidLogFile('../../etc/passwd'), false);
  assert.equal(isValidLogFile('app-2026-11-06.log.bak'), false);
  assert.equal(isValidLogFile('server.log'), false);
});

test('筛选条件覆盖级别、关键词、Trace-ID、用户、路径、状态与时间', () => {
  const entry = {
    ts: '2026-11-06T10:00:00.000Z', level: 'ERROR', traceId: 'trace-a', userId: 7,
    path: '/api/products/9', status: 500, message: '数据库失败', params: { model: 'QLX' },
  };
  assert.equal(matchLogEntry(entry, {}), true);
  assert.equal(matchLogEntry(entry, { level: 'ERROR' }), true);
  assert.equal(matchLogEntry(entry, { level: 'WARN' }), false);
  assert.equal(matchLogEntry(entry, { keyword: '数据库' }), true);
  assert.equal(matchLogEntry(entry, { keyword: 'QLX' }), true);
  assert.equal(matchLogEntry(entry, { keyword: '无关内容' }), false);
  assert.equal(matchLogEntry(entry, { traceId: 'trace' }), true);
  assert.equal(matchLogEntry(entry, { userId: '7' }), true);
  assert.equal(matchLogEntry(entry, { apiPath: 'PRODUCTS' }), true);
  assert.equal(matchLogEntry(entry, { status: 500 }), true);
  assert.equal(matchLogEntry(entry, { status: 404 }), false);
  assert.equal(matchLogEntry(entry, { from: '2026-11-06T11:00:00.000Z' }), false);
  assert.equal(matchLogEntry(entry, { to: '2026-11-06T09:00:00.000Z' }), false);
});

test('日志写入后可按日期筛选、倒序分页并按 Trace-ID 串联链路', async () => {
  const dir = await tempDir();
  try {
    const now = new Date('2026-11-06T12:00:00.000Z');
    await appendLog({
      ts: '2026-11-06T10:00:00.000Z', level: 'INFO', traceId: 'trace-a', userId: 3,
      method: 'GET', path: '/api/products', status: 200, durationMs: 12, message: '',
    }, { dir, now });
    await appendLog({
      ts: '2026-11-06T10:00:01.000Z', level: 'ERROR', traceId: 'trace-a', userId: 3,
      method: 'PUT', path: '/api/products/9', status: 500, durationMs: 1200,
      message: '数据库失败', stack: 'Error: boom',
    }, { dir, now });

    const files = await listLogFiles({ dir });
    assert.equal(files.length, 1);
    assert.equal(files[0].date, '2026-11-06');

    const all = await queryLogs({}, { dir });
    assert.equal(all.total, 2);
    assert.equal(all.items[0].level, 'ERROR');

    assert.equal((await queryLogs({ level: 'ERROR', keyword: '数据库' }, { dir })).total, 1);
    assert.equal((await queryLogs({ date: '2026-11-05' }, { dir })).total, 0);
    assert.equal((await queryLogs({ page: 2, pageSize: 1 }, { dir })).items[0].level, 'INFO');

    const chain = await traceChain('trace-a', { dir });
    assert.equal(chain.length, 2);
    assert.equal(chain[0].level, 'INFO');
    assert.equal(chain[1].stack, 'Error: boom');
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test('查询配额优先分配给最新日期日志，历史文件不会挤掉当天日志', async () => {
  const dir = await tempDir();
  try {
    // 模拟线上：老文件条数多，最新文件条数少；配额被限制得很小
    for (let i = 0; i < 5; i += 1) {
      await appendLog({ ts: `2026-12-06T1${i}:00:00.000Z`, level: 'INFO', traceId: `old6-${i}`, message: '历史' }, { dir, now: new Date('2026-12-06T12:00:00Z') });
    }
    for (let i = 0; i < 5; i += 1) {
      await appendLog({ ts: `2026-12-07T1${i}:00:00.000Z`, level: 'INFO', traceId: `old7-${i}`, message: '历史' }, { dir, now: new Date('2026-12-07T12:00:00Z') });
    }
    for (let i = 0; i < 2; i += 1) {
      await appendLog({ ts: `2026-12-08T0${i}:00:00.000Z`, level: 'INFO', traceId: `new8-${i}`, message: '最新日志' }, { dir, now: new Date('2026-12-08T12:00:00Z') });
    }

    // 配额只有 3 条：倒序读取应先拿到 12-08 的 2 条，再拿 12-07 的 1 条
    const capped = await queryLogs({}, { dir, maxEntries: 3 });
    assert.equal(capped.total, 3);
    assert.equal(capped.items[0].traceId, 'new8-1');
    assert.ok(capped.items.some((item) => item.message === '最新日志'));
    assert.ok(!capped.items.some((item) => item.traceId?.startsWith('old6')), '不应被更早的 12-06 文件挤占');
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test('过期清理只删除本功能生成的日志文件', async () => {
  const dir = await tempDir();
  try {
    const stale = path.join(dir, 'app-2020-01-01.log');
    const other = path.join(dir, 'server.log');
    await fsp.writeFile(stale, '{}\n');
    await fsp.writeFile(other, 'keep');
    const old = new Date('2020-01-01T00:00:00.000Z');
    await fsp.utimes(stale, old, old);
    await fsp.utimes(other, old, old);
    assert.equal(await pruneOldLogs({ dir }), 1);
    assert.equal(fs.existsSync(stale), false);
    assert.equal(fs.existsSync(other), true);
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});
