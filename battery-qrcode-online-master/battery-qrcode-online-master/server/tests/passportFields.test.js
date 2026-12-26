import test from 'node:test';
import assert from 'node:assert/strict';
import { canView, FIELD_STATUS, fieldCoverage, filterProductByVisibility, PASSPORT_FIELDS, VISIBILITY } from '../../shared/passportFields.js';

test('四级可见性：public 视角只能看 public 字段，restricted 视角可看全部', () => {
  assert.equal(canView(VISIBILITY.PUBLIC, VISIBILITY.PUBLIC), true);
  assert.equal(canView(VISIBILITY.PUBLIC, VISIBILITY.INTERESTED), false);
  assert.equal(canView(VISIBILITY.PUBLIC, VISIBILITY.RESTRICTED), false);
  assert.equal(canView(VISIBILITY.INTERESTED, VISIBILITY.PUBLIC), true);
  assert.equal(canView(VISIBILITY.INTERESTED, VISIBILITY.INTERESTED), true);
  assert.equal(canView(VISIBILITY.INTERESTED, VISIBILITY.NOTIFIED), false);
  assert.equal(canView(VISIBILITY.NOTIFIED, VISIBILITY.NOTIFIED), true);
  assert.equal(canView(VISIBILITY.RESTRICTED, VISIBILITY.RESTRICTED), true);
});

test('非法可见性取值一律拒绝，不能因脏数据放行', () => {
  assert.equal(canView('hacker', VISIBILITY.PUBLIC), false);
  assert.equal(canView(VISIBILITY.PUBLIC, 'unknown'), false);
  assert.equal(canView(undefined, undefined), false);
});

test('公开过滤只下发 public 字段，内部字段与私有字段均被剔除', () => {
  const product = {
    productName: '电池', model: 'X1', chemistry: 'LFP', internalName: '内部名', notes: '备注',
    batchNo: 'B1', serialNo: '0001', reportNo: 'R1', secretToken: 'should-never-leak',
  };
  const publicView = filterProductByVisibility(product, VISIBILITY.PUBLIC);
  assert.equal(publicView.productName, '电池');
  assert.equal(publicView.chemistry, 'LFP');
  assert.equal('internalName' in publicView, false);
  assert.equal('notes' in publicView, false);
  assert.equal('batchNo' in publicView, false);
  assert.equal('reportNo' in publicView, false);
  // 不在护照字段清单里的字段一律不下发
  assert.equal('secretToken' in publicView, false);

  const restrictedView = filterProductByVisibility(product, VISIBILITY.RESTRICTED);
  assert.equal(restrictedView.internalName, '内部名');
  assert.equal(restrictedView.batchNo, 'B1');
  assert.equal(restrictedView.reportNo, 'R1');
  // 即便 restricted 视角，清单外字段仍不下发
  assert.equal('secretToken' in restrictedView, false);
});

test('字段包每个字段都具备状态、可见性与口径来源', () => {
  for (const field of PASSPORT_FIELDS) {
    assert.ok(field.key && field.label, '字段必须有 key 与 label');
    assert.ok(Object.values(FIELD_STATUS).includes(field.status), `${field.key} 状态非法`);
    assert.ok(Object.values(VISIBILITY).includes(field.visibility), `${field.key} 可见性非法`);
    assert.ok(field.source, `${field.key} 缺少口径来源`);
  }
});

test('字段覆盖率按强制字段统计，空值不计入已填', () => {
  const coverage = fieldCoverage({ productName: '电池', model: 'X1', category: '', chemistry: 'LFP' }, FIELD_STATUS.MANDATORY);
  assert.equal(coverage.total, PASSPORT_FIELDS.filter((f) => f.status === FIELD_STATUS.MANDATORY).length);
  assert.equal(coverage.filled, 3);
  assert.equal(coverage.missing, coverage.total - 3);
});
