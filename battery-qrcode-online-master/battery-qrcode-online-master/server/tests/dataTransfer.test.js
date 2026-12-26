import assert from 'node:assert/strict';
import test from 'node:test';
import {
  authorizationStatus, fieldsForTransfer, isCrossBorderField, normalizeAuthorization, AUTHORIZATION_STATUS,
} from '../../shared/dataTransfer.js';
import { canView, fieldCoverage, filterProductByVisibility, VISIBILITY } from '../../shared/passportFields.js';

const today = '2026-11-28';
const product = {
  productName: '电池 A', model: 'M-1', carbonFootprintKgCo2e: 42.5, carbonFootprintMethodology: 'pefcr', recycledMetals: { cobalt: 16 },
  batchNo: 'B2401', serialNo: 'S-0001', reportNo: 'RPT-9', internalName: '内部代号', notes: '内部备注',
};

test('出境标记：public 数据点允许出境，interested/notified/restricted 不允许', () => {
  assert.equal(isCrossBorderField('carbonFootprintKgCo2e'), true);
  assert.equal(isCrossBorderField('recycledMetals'), true);
  assert.equal(isCrossBorderField('serialNo'), false);
  assert.equal(isCrossBorderField('reportNo'), false);
  assert.equal(isCrossBorderField('notes'), false);
  assert.equal(isCrossBorderField('nope'), false);
});

test('授权记录：目的/接收方/法律依据必填，restricted 字段不能被授权，有效期不能早于今天', () => {
  const ok = normalizeAuthorization({ purpose: '回收商评估', recipient: 'EuRecycler GmbH', recipientRegion: '德国', legalBasis: '合同第 3 条', fields: ['batchNo', 'serialNo', 'notes', 'unknown'], expiresAt: '2027-01-01' }, today);
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.values.fields, ['batchNo', 'serialNo']);

  assert.equal(normalizeAuthorization({ purpose: 'x', recipient: 'a', legalBasis: 'b', fields: ['batchNo'] }, today).ok, false);
  assert.equal(normalizeAuthorization({ purpose: '回收', recipient: '', legalBasis: 'b', fields: ['batchNo'] }, today).ok, false);
  assert.equal(normalizeAuthorization({ purpose: '回收', recipient: 'a', legalBasis: '', fields: ['batchNo'] }, today).ok, false);
  assert.equal(normalizeAuthorization({ purpose: '回收', recipient: 'a', legalBasis: 'b', fields: ['notes'] }, today).ok, false);
  assert.equal(normalizeAuthorization({ purpose: '回收', recipient: 'a', legalBasis: 'b', fields: ['batchNo'], expiresAt: '2026-01-01' }, today).ok, false);
});

test('授权状态由撤销与有效期推导', () => {
  assert.equal(authorizationStatus({ expires_at: '2027-01-01' }, today), AUTHORIZATION_STATUS.VALID);
  assert.equal(authorizationStatus({ expires_at: null }, today), AUTHORIZATION_STATUS.VALID);
  assert.equal(authorizationStatus({ expires_at: '2026-11-01' }, today), AUTHORIZATION_STATUS.EXPIRED);
  assert.equal(authorizationStatus({ expires_at: '2027-01-01', revoked_at: '2026-11-01' }, today), AUTHORIZATION_STATUS.REVOKED);
});

test('无授权：只下发出境白名单字段，与公开护照视图一致', () => {
  const result = fieldsForTransfer(product, null, today);
  assert.deepEqual(result.fields, filterProductByVisibility(product, VISIBILITY.PUBLIC));
  assert.deepEqual(result.grantedKeys, []);
  assert.equal(result.authorization, null);
  assert.equal('batchNo' in result.fields, false);
  assert.equal('internalName' in result.fields, false);
});

test('有效授权：追加授权范围内的 interested 字段；过期或撤销的授权不追加', () => {
  const auth = { purpose: '回收', recipient: 'EuRecycler', fields: JSON.stringify(['batchNo', 'serialNo', 'reportNo', 'notes']), expires_at: '2027-01-01' };
  const result = fieldsForTransfer(product, auth, today);
  assert.equal(result.fields.batchNo, 'B2401');
  assert.equal(result.fields.serialNo, 'S-0001');
  assert.deepEqual(result.grantedKeys, ['batchNo', 'serialNo']);
  assert.equal('reportNo' in result.fields, false, 'notified 级不在合法利益方可见范围');
  assert.equal('notes' in result.fields, false);
  assert.equal(result.authorization.status, 'valid');

  const expired = fieldsForTransfer(product, { ...auth, expires_at: '2026-11-01' }, today);
  assert.equal('batchNo' in expired.fields, false);
  assert.equal(expired.authorization.status, 'expired');
  const revoked = fieldsForTransfer(product, { ...auth, revoked_at: '2026-11-01' }, today);
  assert.equal('batchNo' in revoked.fields, false);
});

test('可见性方向：请求方特权必须 >= 字段要求等级', () => {
  assert.equal(canView(VISIBILITY.PUBLIC, VISIBILITY.PUBLIC), true);
  assert.equal(canView(VISIBILITY.PUBLIC, VISIBILITY.INTERESTED), false);
  assert.equal(canView(VISIBILITY.INTERESTED, VISIBILITY.INTERESTED), true);
  assert.equal(canView(VISIBILITY.RESTRICTED, VISIBILITY.NOTIFIED), true);
  assert.equal(canView('ghost', VISIBILITY.PUBLIC), false);
});

test('覆盖率：空数组型字段视为未填写', () => {
  const result = fieldCoverage({ productName: 'A', hazardousSubstances: [] }, 'mandatory');
  assert.equal(result.filled, 1);
  assert.equal(result.missing, result.total - 1);
});
