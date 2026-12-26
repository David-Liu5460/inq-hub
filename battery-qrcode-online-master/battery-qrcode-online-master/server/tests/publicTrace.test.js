import test from 'node:test';
import assert from 'node:assert/strict';
import { assertSubscriptionActive, buildPublicCompany, mergeSnapshotProduct } from '../src/services/publicTrace.js';
import { applyCompanyCompliance } from '../../shared/companyCompliance.js';
import { PUBLIC_TRACE_GRACE_DAYS, SUBSCRIPTION_PUBLIC_ACTIVE_SQL, SUBSCRIPTION_PUBLIC_EXPIRED_SQL } from '../src/services/subscriptions.js';

const row = {
  company_name: '测试新能源有限公司', company_name_en: 'Test New Energy Co., Ltd.',
  company_brand: 'TY', company_address: '广东深圳', company_address_en: 'Shenzhen, Guangdong',
  company_postal_code: '518000', company_phone: '0755-1234567',
  company_contact_person: '张三', company_contact_person_en: 'Zhang San',
  company_email: 'contact@example.com', company_website: 'example.com',
  company_logo_url: '/uploads/logo.png',
  company_theme: 'plain', company_theme_config: JSON.stringify({ accent: 'jade', style: 'card' }),
  company_watermark_enabled: 1, company_watermark_text: '',
};

test('公开页与预览共用的企业资料包含品牌、邮编等全部公开字段', () => {
  const company = buildPublicCompany(row);
  assert.equal(company.name, '测试新能源有限公司');
  assert.equal(company.nameEn, 'Test New Energy Co., Ltd.');
  assert.equal(company.brand, 'TY');
  assert.equal(company.postalCode, '518000');
  assert.equal(company.address, '广东深圳');
  assert.equal(company.addressEn, 'Shenzhen, Guangdong');
  assert.equal(company.phone, '0755-1234567');
  assert.equal(company.contactPerson, '张三');
  assert.equal(company.contactPersonEn, 'Zhang San');
  assert.equal(company.logoUrl, '/uploads/logo.png');
  assert.equal(company.theme, 'plain');
  // 非法配色由 normalizeThemeConfig 归一为默认 green，证明公开页的清洗逻辑被复用
  assert.equal(company.themeConfig.accent, 'green');
  assert.equal(company.watermarkEnabled, true);
  assert.equal(company.watermarkText, '测试新能源有限公司 Test New Energy Co., Ltd.');
  assert.ok(String(company.website).includes('example.com'));
});

test('水印有自定义内容时不回退企业名称', () => {
  const company = buildPublicCompany({ ...row, company_watermark_text: ' 内部资料 ' });
  assert.equal(company.watermarkText, '内部资料');
});

test('公开档案的订阅门禁：只有试用到期（未开通会员）才拒绝访问，后台预览不受限制', () => {
  // 默认 PUBLIC_TRACE_GRACE_DAYS=0：公开侧 SQL 只把「试用且已到期」判为过期，会员企业到期不判过期
  assert.equal(PUBLIC_TRACE_GRACE_DAYS, 0);
  assert.match(SUBSCRIPTION_PUBLIC_EXPIRED_SQL, /IFNULL\(c\.plan_code,'trial'\)='trial'/);
  assert.match(SUBSCRIPTION_PUBLIC_ACTIVE_SQL, /NOT\(IFNULL\(c\.plan_code,'trial'\)='trial'\)/);
  assert.doesNotThrow(() => assertSubscriptionActive({ subscription_expired: 0 }));
  // 历史企业没有订阅字段时按有效处理，与公开侧 SQL 的 NULL 语义一致
  assert.doesNotThrow(() => assertSubscriptionActive({}));
  assert.doesNotThrow(() => assertSubscriptionActive({ subscription_expired: 1 }, true));
  assert.throws(
    () => assertSubscriptionActive({ subscription_expired: 1 }),
    (error) => error.status === 403 && error.details?.code === 'SUBSCRIPTION_EXPIRED' && /续费/.test(error.message),
  );
});

const listSection = (text) => ({ mode: 'list', items: [{ icon: null, text }], html: '', images: [], texts: [] });
const htmlSection = (html) => ({ mode: 'html', items: [{ icon: null, text: '旧的逐项内容' }], html, images: [], texts: [] });

test('公开页快照合并：引用企业配置的板块列表以产品当前设置为准，不被发布快照冻结', () => {
  // 拓远用户反馈场景：企业配置改成自由编排、产品已改为「使用企业设置」，
  // 但发布快照里的引用方式仍是旧的（未含 complianceStatement），公开页因此一直显示产品自己的逐项旧内容
  const currentRow = {
    id: 1, product_name: '测试电池', model: 'TY-100',
    inherited_fields: JSON.stringify(['carbonFootprintNote', 'complianceStatement']),
    compliance_statement: JSON.stringify(listSection('产品自己的逐项声明')),
  };
  const snapshot = {
    product: {
      inheritedFields: ['carbonFootprintNote'],
      complianceStatement: listSection('产品自己的逐项声明'),
    },
  };
  const merged = mergeSnapshotProduct(currentRow, snapshot);
  assert.deepEqual(merged.inheritedFields, ['carbonFootprintNote', 'complianceStatement']);
  // 内容仍来自发布快照（编辑后需重新发布才更新公开内容的规则不变）
  assert.equal(merged.complianceStatement.mode, 'list');
  // 套用企业配置后：公开页展示企业配置的自由编排内容，而不是快照里的逐项旧内容
  const next = applyCompanyCompliance(merged, {
    complianceStatement: htmlSection('<p>企业统一自由编排声明</p>'),
    translations: {},
  });
  assert.equal(next.complianceStatement.mode, 'html');
  assert.equal(next.complianceStatement.html, '<p>企业统一自由编排声明</p>');
});

test('公开页快照合并：当前设置取消引用时按快照展示产品自己的内容；无快照时直接按当前行', () => {
  const currentRow = { id: 1, inherited_fields: JSON.stringify([]), compliance_statement: JSON.stringify(listSection('当前自定义内容')) };
  const snapshot = { product: { inheritedFields: ['complianceStatement'], complianceStatement: listSection('发布时的自定义内容') } };
  const merged = mergeSnapshotProduct(currentRow, snapshot);
  assert.deepEqual(merged.inheritedFields, []);
  // 取消引用后不再套用企业配置，公开页显示发布时产品自己的内容
  const next = applyCompanyCompliance(merged, { complianceStatement: htmlSection('<p>企业统一声明</p>'), translations: {} });
  assert.equal(next.complianceStatement.items[0].text, '发布时的自定义内容');
  // 草稿（无快照）：继承方式与内容都直接取当前行
  const draft = mergeSnapshotProduct(currentRow, null);
  assert.deepEqual(draft.inheritedFields, []);
  assert.equal(draft.complianceStatement.items[0].text, '当前自定义内容');
});
