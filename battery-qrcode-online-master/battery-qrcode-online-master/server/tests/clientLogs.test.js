import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeClientEvents } from '../src/routes/clientLogs.js';

test('前端日志事件只接受 client.* 前缀，过滤非法事件名', () => {
  const events = normalizeClientEvents([
    { event: 'client.fill_materials', message: '按化学体系填充材料', detail: { chemistry: 'Li-ion' } },
    { event: 'product.save', message: '伪造服务端动作' },
    { event: 'client.x'.repeat(20), message: '超长事件名' },
    { event: 'client.diff_discard' },
  ]);
  assert.equal(events.length, 2);
  assert.equal(events[0].event, 'client.fill_materials');
  assert.equal(events[0].detail.chemistry, 'Li-ion');
  assert.equal(events[1].event, 'client.diff_discard');
  assert.equal(events[1].message, 'client.diff_discard');
});

test('超长消息与详情被截断，避免刷屏', () => {
  const events = normalizeClientEvents([
    { event: 'client.window_error', message: 'x'.repeat(500), detail: { blob: 'y'.repeat(5000) } },
  ]);
  assert.equal(events[0].message.length, 200);
  assert.deepEqual(events[0].detail, { truncated: true });
});

test('缺少事件或超过条数上限时拒绝', () => {
  assert.throws(() => normalizeClientEvents([]), /缺少日志事件/);
  assert.throws(() => normalizeClientEvents(null), /缺少日志事件/);
  assert.throws(() => normalizeClientEvents(Array.from({ length: 21 }, () => ({ event: 'client.a' }))), /最多上报 20 条/);
});
