import assert from 'node:assert/strict';
import test from 'node:test';
import {
  normalizeVerification, publicVerificationSummary, sortVerifications, verificationStatus, VERIFICATION_STATUS,
} from '../../shared/verifications.js';

const base = { verifierName: 'TÜV Rheinland', verifierType: 'third_party', reportNo: 'RPT-2026-001', scope: ['carbonFootprintKgCo2e'], verifiedAt: '2026-10-01' };

test('核验记录：必填项、日期先后、scope 只接受护照字段并去重', () => {
  const ok = normalizeVerification({ ...base, scope: ['carbonFootprintKgCo2e', 'carbonFootprintKgCo2e', 'recycledMetals', 'notAField'], validUntil: '2027-10-01' });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.values.scope, ['carbonFootprintKgCo2e', 'recycledMetals']);
  assert.equal(ok.values.validUntil, '2027-10-01');

  assert.equal(normalizeVerification({ ...base, verifierName: ' ' }).ok, false);
  assert.equal(normalizeVerification({ ...base, verifierType: 'friend' }).ok, false);
  assert.equal(normalizeVerification({ ...base, reportNo: '' }).ok, false);
  assert.equal(normalizeVerification({ ...base, verifiedAt: '2026/10/01' }).ok, false);
  assert.equal(normalizeVerification({ ...base, validUntil: '2026-09-01' }).ok, false);
  assert.equal(normalizeVerification({ ...base, scope: [] }).ok, false);
  assert.equal(normalizeVerification({ ...base, scope: 'nope' }).ok, false);
  assert.equal(normalizeVerification({ ...base, attachmentId: 'abc' }).ok, false);
});

test('状态由撤销与有效期推导，不落库', () => {
  const today = '2026-11-28';
  assert.equal(verificationStatus({ valid_until: '2027-01-01' }, today), VERIFICATION_STATUS.VALID);
  assert.equal(verificationStatus({ valid_until: null }, today), VERIFICATION_STATUS.VALID);
  assert.equal(verificationStatus({ valid_until: '2026-11-27' }, today), VERIFICATION_STATUS.EXPIRED);
  assert.equal(verificationStatus({ valid_until: '2027-01-01', revoked_at: '2026-11-01' }, today), VERIFICATION_STATUS.REVOKED);
});

test('排序：有效的在前，其次按核验日期与 id 倒序', () => {
  const today = '2026-11-28';
  const sorted = sortVerifications([
    { id: 1, verifier_name: 'A', verified_at: '2026-10-01', valid_until: '2026-10-15' },
    { id: 3, verifier_name: 'C', verified_at: '2026-09-01' },
    { id: 2, verifier_name: 'B', verified_at: '2026-11-01' },
  ]);
  // verificationStatus 默认用系统当天，这里传固定日期只验证排序键：有效记录中 11-01 应排在 09-01 之前
  assert.equal(sorted[0].id, 2);
  assert.equal(sorted[1].id, 3);
  assert.equal(verificationStatus(sorted[2], today), VERIFICATION_STATUS.EXPIRED);
});

test('公开摘要只暴露可核验要素，不含备注与附件等内部信息', () => {
  const summary = publicVerificationSummary({
    id: 9, company_id: 3, verifier_name: 'TÜV', verifier_type: 'notified_body', report_no: 'R-1', standard: 'ISO 14067',
    scope: JSON.stringify(['carbonFootprintKgCo2e', 'recycledMetals']), verified_at: '2026-10-01T00:00:00.000Z',
    valid_until: '2027-10-01', remark: '内部备注', attachment_id: 42, created_by: 7,
  }, '2026-11-28');
  assert.deepEqual(summary, {
    verifierName: 'TÜV', verifierType: 'notified_body', verifierTypeLabel: '公告机构', reportNo: 'R-1', standard: 'ISO 14067',
    scope: ['碳足迹', '钴锂镍铅再生料比例'], verifiedAt: '2026-10-01', validUntil: '2027-10-01', status: 'valid',
  });
  assert.equal('remark' in summary, false);
  assert.equal('attachmentId' in summary, false);
});
