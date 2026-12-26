import test from 'node:test';
import assert from 'node:assert/strict';
import { copyColumnValues, copyProductTranslations, copyTranslatedSource, crossCompanyLinkOverrides, inheritableTranslationStatus, validateCopyTarget } from '../../shared/productCopy.js';

const currentCompanyId = 7;
const otherCompanyId = 9;

const member = (extra = {}) => ({
  id: otherCompanyId,
  name: '目标企业',
  companyStatus: 'active',
  role: 'member',
  permissions: ['edit'],
  subscriptionExpired: false,
  ...extra,
});

const validate = (membership) => validateCopyTarget({
  targetCompanyId: otherCompanyId,
  currentCompanyId,
  membership,
});

test('同企业复制直接放行，不需要额外成员校验', () => {
  assert.deepEqual(
    validateCopyTarget({ targetCompanyId: currentCompanyId, currentCompanyId, membership: null }),
    { ok: true, crossCompany: false, error: '' },
  );
});

test('跨企业复制拒绝非成员、被封禁企业与到期企业', () => {
  assert.match(validate(null).error, /不是该企业的成员/);
  assert.match(validate(member({ companyStatus: 'disabled' })).error, /已被封禁/);
  assert.match(validate(member({ subscriptionExpired: true })).error, /服务已到期/);
  assert.equal(validate(null).ok, false);
  assert.equal(validate(member({ companyStatus: 'disabled' })).ok, false);
  assert.equal(validate(member({ subscriptionExpired: true })).ok, false);
});

test('跨企业复制要求目标企业具备编辑权限', () => {
  assert.equal(validate(member({ permissions: [] })).ok, false);
  assert.match(validate(member({ permissions: [] })).error, /缺少编辑权限/);
  assert.equal(validate(member({ permissions: ['publish'] })).ok, false);
  assert.equal(validate(member({ permissions: ['edit'] })).ok, true);
  assert.equal(validate(member({ role: 'owner', permissions: [] })).ok, true);
  assert.equal(validate(member({ role: 'admin', permissions: [] })).ok, true);
  // 权限字段异常时按无权限处理，不能因为解析失败而放行
  assert.equal(validate(member({ permissions: null })).ok, false);
});

test('合法跨企业复制返回跨企业标记', () => {
  assert.deepEqual(validate(member()), { ok: true, crossCompany: true, error: '' });
});

test('跨企业复制必须断开模板与父产品关联，同企业复制保持原样', () => {
  assert.deepEqual(crossCompanyLinkOverrides(true), { template_id: null, parent_product_id: null });
  assert.deepEqual(crossCompanyLinkOverrides(false), {});
});

test('列取值时显式 null 覆盖必须生效，不能回退成源值', () => {
  const columns = ['product_name', 'model', 'template_id', 'parent_product_id', 'images'];
  const source = {
    product_name: '源产品', model: 'M-001', template_id: 3, parent_product_id: 12, images: '[]',
  };
  const overrides = {
    product_name: '副本',
    ...crossCompanyLinkOverrides(true),
  };
  assert.deepEqual(copyColumnValues(columns, source, overrides), ['副本', 'M-001', null, null, '[]']);
  assert.deepEqual(copyColumnValues(columns, source, { product_name: '副本' }), ['副本', 'M-001', 3, 12, '[]']);
});

test('复制产品译文：名称不变时译文原样带过去，副本不用再翻译', () => {
  const translations = { en: { productName: 'Battery' }, de: { productName: 'Batterie' } };
  assert.deepEqual(copyProductTranslations(translations, false), translations);
  assert.equal(copyProductTranslations(null, false), null);
  // 对象形态（JSON 列读出来）与文本形态都支持
  assert.deepEqual(copyProductTranslations(JSON.stringify(translations), false), JSON.stringify(translations));
});

test('复制产品改名：各语言的旧产品名译文被丢弃，其它译文字段原样保留', () => {
  const translations = {
    en: { productName: 'Battery', overview: { mode: 'list', items: [{ icon: null, text: 'Overview' }] } },
    de: { productName: 'Batterie', safetyWarnings: null },
    fr: { productName: 'Batterie' },
  };
  const next = copyProductTranslations(translations, true);
  assert.equal(next.en.productName, undefined, '旧产品名译文应丢弃，按新名称重翻');
  assert.equal(next.de.productName, undefined);
  assert.equal(next.en.overview.items[0].text, 'Overview');
  // 清空产品名后已无内容的语言整体消失，不留空壳
  assert.deepEqual(Object.keys(next).sort(), ['de', 'en']);
  assert.equal(Object.hasOwn(next, 'fr'), false);
  assert.deepEqual(next.de, { safetyWarnings: null });
});

test('复制产品改名：没有译文时返回空对象，不会制造空译文', () => {
  assert.deepEqual(copyProductTranslations({}, true), {});
  assert.equal(copyProductTranslations(null, true), null);
  assert.equal(copyProductTranslations('{bad', true), null);
  // 文本形态读出的译文也能处理
  assert.equal(copyProductTranslations(JSON.stringify({ en: { productName: 'Battery', category: 'Portable' } }), true).en.category, 'Portable');
});

test('翻译状态只有 done / failed 才随复制继承', () => {
  assert.equal(inheritableTranslationStatus('done'), true);
  assert.equal(inheritableTranslationStatus('failed'), true);
  for (const status of ['idle', 'pending', 'running', '', null, undefined]) {
    assert.equal(inheritableTranslationStatus(status), false);
  }
});

test('复制翻译基线：随译文复制；名称变化时丢弃产品名旧基线', () => {
  const source = JSON.stringify({ productName: '旧名', category: '锂离子电池' });
  assert.deepEqual(copyTranslatedSource(source, false), { productName: '旧名', category: '锂离子电池' });
  assert.deepEqual(copyTranslatedSource(source, true), { category: '锂离子电池' });
  assert.deepEqual(copyTranslatedSource(JSON.stringify({ productName: '旧名' }), true), null);
  assert.equal(copyTranslatedSource(null, false), null);
  assert.equal(copyTranslatedSource('坏数据', false), null);
});
