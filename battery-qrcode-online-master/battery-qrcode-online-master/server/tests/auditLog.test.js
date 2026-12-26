import test from 'node:test';
import assert from 'node:assert/strict';
import { briefObject, briefValue, changedKeys, keysByLanguage, logEvent, logSystem, bindLogContext } from '../src/services/auditLog.js';
import { matchLogEntry } from '../src/services/remoteLogs.js';
import { deviceType, sessionUserId } from '../src/middleware/requestLog.js';

test('值摘要：凭据 / 验证码隐藏，邮箱与手机号打码，长文本只留开头并标注长度', () => {
  assert.equal(briefValue('abc', 'password'), '[已隐藏]');
  assert.equal(briefValue('abc', 'accessToken'), '[已隐藏]');
  assert.equal(briefValue('123456', 'code'), '[已隐藏]');
  assert.equal(briefValue('13912345678', 'email_code'), '[已隐藏]');
  assert.equal(briefValue('13812345678', 'phone'), '138****5678');
  assert.equal(briefValue('13812345678', 'contactPhone'), '138****5678');
  assert.equal(briefValue('13812345678', 'note'), '13812345678', '普通文本字段不打码');
  assert.notEqual(briefValue('someone@example.com', 'email'), 'someone@example.com');
  const long = '甲'.repeat(60);
  assert.equal(briefValue(long, 'note'), `${'甲'.repeat(40)}…(60字)`);
  assert.equal(briefValue('  多行\n文本  ', 'note'), '多行 文本');
  assert.equal(briefValue(null), null);
  assert.equal(briefValue('', 'note'), '');
});

test('值摘要：数组记条数与首项，对象按键展开，超过深度只记形状', () => {
  assert.deepEqual(briefValue(['a', 'b'], 'tags'), { count: 2, first: 'a' });
  assert.deepEqual(briefValue({ a: 1, b: { c: 2 } }, 'meta'), { a: 1, b: { c: 2 } });
  assert.equal(briefValue({ a: { b: { c: { d: { e: 1 } } } } }, 'meta').a.b.c.d, '{1个字段}');
  const many = Object.fromEntries(Array.from({ length: 30 }, (_, index) => [`k${index}`, index]));
  assert.equal(Object.keys(briefValue(many, 'meta')).length, 20);
});

test('对象摘要：展开后太长时退化为每个顶层字段的类型与长度', () => {
  const small = { productName: '电池', safetyWarnings: { mode: 'list' } };
  assert.deepEqual(briefObject(small), { productName: '电池', safetyWarnings: { mode: 'list' } });
  const huge = { translations: Object.fromEntries(Array.from({ length: 25 }, (_, index) => [`l${index}`, { text: 'x'.repeat(40) }])) };
  const shape = briefObject(huge, 300);
  assert.equal(shape.translations, 'object(l0,l1,l2,l3,l4,l5,l6,l7,l8,l9,l10,l11,l12,l13,l14,l15,l16,l17,l18,l19,l20,l21,l22,l23,l24)');
  assert.equal(shape.translations.includes('xxxx'), false);
  // 凭据类顶层字段同样隐藏
  assert.equal(briefObject({ password: 'secret' }).password, '[已隐藏]');
  assert.equal(briefObject('text'), 'text');
});

test('译文结构与字段对比：语言 → 板块；空值与缺省视为相同', () => {
  assert.deepEqual(keysByLanguage({ en: { safetyWarnings: 1, complianceStatement: 2 }, de: { complianceStatement: 1 } }), { en: 'complianceStatement,safetyWarnings', de: 'complianceStatement' });
  assert.deepEqual(keysByLanguage(null), {});
  assert.deepEqual(changedKeys({ a: 1, b: null }, { a: 1 }), []);
  assert.deepEqual(changedKeys({ a: 1, b: { x: 1 } }, { a: 2, b: { x: 1 } }), ['a']);
  assert.deepEqual(changedKeys({}, { c: '' }), []);
  assert.deepEqual(changedKeys(null, null), []);
});

test('行为日志：显式上下文优先，后台任务在绑定上下文后自动带上 Trace-ID / 用户 / 企业', async () => {
  const detail = { password: 'secret', note: 'x'.repeat(600) };
  const entry = logEvent('product.save', '保存产品', detail, { traceId: 'trace-1', companyId: 3, user: { id: 5, name: '拓远认证' } });
  assert.equal(entry.type, 'action');
  assert.equal(entry.event, 'product.save');
  assert.equal(entry.level, 'INFO');
  assert.equal(entry.traceId, 'trace-1');
  assert.equal(entry.userId, 5);
  assert.equal(entry.userName, '拓远认证');
  assert.equal(entry.companyId, 3);
  assert.equal(entry.params.password, '[已隐藏]');
  assert.equal(entry.params.note.length < 600, true, '长文本截断');
  assert.equal(logEvent('x', 'y', {}, null, 'weird').level, 'INFO', '未知级别按 INFO');
  assert.equal(logEvent('x', 'y', {}, null, 'warn').level, 'INFO', '级别区分大小写');
  assert.equal(logEvent('x', 'y', {}, null, 'WARN').level, 'WARN');
  assert.equal(logSystem('ERROR', '出错了', { a: 1 }).type, 'system');
  assert.equal(Object.hasOwn(logSystem('INFO', '无参数')), false);
  await bindLogContext({ traceId: 'trace-2', companyId: 9, user: { id: 7, name: '后台' } }, async () => {
    await Promise.resolve();
    const inherited = logEvent('translation.run', '任务日志', {});
    assert.equal(inherited.traceId, 'trace-2');
    assert.equal(inherited.companyId, 9);
    assert.equal(inherited.userName, '后台');
    // 显式上下文覆盖继承到的企业（跨企业复制等场景）
    assert.equal(logEvent('product.copy', '复制', {}, { companyId: 12 }).companyId, 12);
  });
  assert.equal(logEvent('x', 'y', {}).traceId ?? null, null, '上下文之外不串号');
});

test('日志检索：按记录类型、企业筛选；关键字可匹配动作名与用户名', () => {
  const request = { ts: '2026-12-03T01:00:00Z', method: 'PUT', path: '/api/products/1', status: 200, userId: 5 };
  const action = { ts: '2026-12-03T01:00:01Z', type: 'action', event: 'product.save', message: '保存产品', companyId: 3, userName: '拓远认证', params: { changed: ['a'] } };
  const system = { ts: '2026-12-03T01:00:02Z', type: 'system', message: '翻译引擎 qwen 暂不可用' };
  const page = { ts: '2026-12-03T01:00:03Z', type: 'page', method: 'GET', path: '/products' };
  assert.equal(matchLogEntry(request, { type: 'request' }), true, '早期日志没有 type 字段，带 method 的按请求算');
  assert.equal(matchLogEntry(action, { type: 'request' }), false);
  assert.equal(matchLogEntry(action, { type: 'action' }), true);
  assert.equal(matchLogEntry(system, { type: 'system' }), true);
  assert.equal(matchLogEntry(system, { type: 'action' }), false);
  assert.equal(matchLogEntry(page, { type: 'page' }), true);
  assert.equal(matchLogEntry(action, { companyId: 3 }), true);
  assert.equal(matchLogEntry(action, { companyId: 4 }), false);
  assert.equal(matchLogEntry(action, { companyId: 3, type: 'action' }), true);
  assert.equal(matchLogEntry(action, { keyword: 'product.save' }), true);
  assert.equal(matchLogEntry(action, { keyword: '拓远' }), true);
  assert.equal(matchLogEntry(action, { keyword: 'changed' }), true, '参数可检索');
  assert.equal(matchLogEntry(request, { keyword: '拓远' }), false);
});

test('页面访问标注：从会话 Cookie 读用户 ID，按 UA 判断设备类型', () => {
  const token = `a.${Buffer.from(JSON.stringify({ sub: 42 })).toString('base64url')}.c`;
  assert.equal(sessionUserId(`bp_token=${token}`), 42);
  assert.equal(sessionUserId('bp_token=a.broken.c'), null);
  assert.equal(sessionUserId(''), null);
  assert.equal(deviceType('Mozilla/5.0 MicroMessenger/8.0'), '微信');
  assert.equal(deviceType('Mozilla/5.0 MicroMessenger miniProgram'), '微信小程序');
  assert.equal(deviceType('Mozilla/5.0 iPhone'), '手机浏览器');
  assert.equal(deviceType('Mozilla/5.0 Baiduspider'), '爬虫');
  assert.equal(deviceType('Mozilla/5.0 Chrome'), '电脑浏览器');
  assert.equal(deviceType(''), '未知');
});
