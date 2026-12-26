import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReportReminderMail } from '../src/services/reminders.js';

const report = (id, validUntil, overrides = {}) => ({
  id, valid_until: validUntil, product_id: 100 + id, product_name: '聚合物锂电池', model: `M-${id}`, original_name: `报告 ${id}.pdf`, ...overrides,
});

test('报告有效期提醒邮件：同一企业的多份报告合成一封，越紧急越靠前', () => {
  const mail = buildReportReminderMail('江西程疆新能源有限公司', [
    { key: '30d', label: '30 天内到期', item: report(1, '2026-12-30') },
    { key: 'expired', label: '已过期', item: report(2, '2026-11-01') },
    { key: '1d', label: '1 天内到期', item: report(3, '2026-12-04') },
    { key: 'expired', label: '已过期', item: report(4, '2026-11-20') },
    { key: '7d', label: '7 天内到期', item: report(5, '2026-12-09') },
  ]);
  // 过期（按有效期升序）→ 1 天 → 7 天 → 30 天
  const order = [...mail.html.matchAll(/报告 (\d+)\.pdf/g)].map((match) => Number(match[1]));
  assert.deepEqual(order, [2, 4, 3, 5, 1]);
  assert.equal(mail.subject, '[报告有效期提醒] 江西程疆新能源有限公司 · 3 份即将到期，2 份已过期');
  assert.equal((mail.html.match(/<tr>/g) || []).length, 5, '5 行数据（表头的 tr 带 style 属性，不计入）');
  assert.equal((mail.html.match(/products\?edit=102/g) || []).length, 1, '每份报告带各自产品的更新入口');
});

test('报告有效期提醒邮件：只有一类报告时标题不出现另一类；超过 60 份只列 60 份并说明其余数量', () => {
  const onlyExpired = buildReportReminderMail('企业', [{ key: 'expired', label: '已过期', item: report(1, '2026-11-01') }]);
  assert.equal(onlyExpired.subject, '[报告有效期提醒] 企业 · 1 份已过期');
  const onlyExpiring = buildReportReminderMail('企业', [{ key: '3d', label: '3 天内到期', item: report(1, '2026-12-06') }]);
  assert.equal(onlyExpiring.subject, '[报告有效期提醒] 企业 · 1 份即将到期');

  const many = buildReportReminderMail('企业', Array.from({ length: 75 }, (_, index) => ({ key: 'expired', label: '已过期', item: report(index + 1, '2026-10-01') })));
  assert.equal((many.html.match(/<tr>/g) || []).length, 60, '只列 60 行数据');
  assert.equal(many.html.includes('另有 15 份报告未在此列出'), true);
  assert.equal(many.subject, '[报告有效期提醒] 企业 · 75 份已过期');
});

test('报告有效期提醒邮件：企业与报告名里的特殊字符被转义，不会破坏邮件结构', () => {
  const mail = buildReportReminderMail('<b>企业</b>', [{ key: 'expired', label: '已过期', item: report(1, '2026-11-01', { original_name: '<script>alert(1)</script>.pdf' }) }]);
  assert.equal(mail.html.includes('<script>'), false);
  assert.equal(mail.html.includes('&lt;script&gt;'), true);
  assert.equal(mail.html.includes('<b>&lt;b&gt;企业&lt;/b&gt;</b>'), true);
});
