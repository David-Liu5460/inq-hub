import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildPublicCompany } from '../src/services/publicTrace.js';
import { productPayload } from '../src/services/products.js';

const companyColumns = { company_name: '示例电池制造有限公司', company_brand: 'INMARK', company_logo_url: null };

test('品牌显示方式：沿用企业品牌 / 自定义品牌 / 不显示，公开页实时应用且不暴露设置字段', () => {
  const company = buildPublicCompany({ id: 1, brand_mode: 'company', brand_custom: null, ...companyColumns });
  assert.equal(company.brand, 'INMARK');
  const custom = buildPublicCompany({ id: 1, brand_mode: 'custom', brand_custom: '客户品牌', ...companyColumns });
  assert.equal(custom.brand, '客户品牌');
  const hidden = buildPublicCompany({ id: 1, brand_mode: 'hidden', brand_custom: null, ...companyColumns });
  assert.equal(hidden.brand, null);
  // 历史数据没有设置时按沿用企业品牌处理
  assert.equal(buildPublicCompany({ id: 1, ...companyColumns }).brand, 'INMARK');
  // 自定义方式但名称为空时回退到企业品牌，避免公开页出现空白
  assert.equal(buildPublicCompany({ id: 1, brand_mode: 'custom', brand_custom: '  ', ...companyColumns }).brand, 'INMARK');
});

test('产品表单清洗：自定义品牌必填，其它方式不保留自定义值，非法方式拒绝', () => {
  const base = { productName: '电池', model: 'M-1' };
  assert.equal(productPayload({ ...base, brandMode: 'custom', brandCustom: ' 客户品牌 ' }).brand_custom, '客户品牌');
  assert.equal(productPayload({ ...base, brandMode: 'hidden', brandCustom: '残留值' }).brand_custom, null);
  assert.equal(productPayload({ ...base, brandMode: 'hidden' }).brand_mode, 'hidden');
  assert.equal(productPayload(base).brand_mode, 'company'); // 未传时默认沿用企业品牌
  assert.throws(() => productPayload({ ...base, brandMode: 'custom', brandCustom: '' }), /请填写自定义品牌名称/);
  assert.throws(() => productPayload({ ...base, brandMode: 'whatever' }), /品牌显示方式无效/);
});

test('产品表单清洗：落库为 VARCHAR 的文本字段超过列宽时返回指明字段的 400，而不是数据库报 Data too long', () => {
  const base = { productName: '电池', model: 'M-1' };
  const date = '字'.repeat(120);
  assert.equal(productPayload({ ...base, manufacturingDate: date }).manufacturing_date.length, 120);
  assert.throws(() => productPayload({ ...base, manufacturingDate: `${date}多` }), /「制造日期」最多 120 个字，当前 121 个字/);
  assert.throws(() => productPayload({ ...base, version: 'v'.repeat(81) }), /「法规信息版本」最多 80 个字/);
  assert.throws(() => productPayload({ ...base, model: 'm'.repeat(121) }), /「产品型号」最多 120 个字/);
  // 空值、数字型字段不在校验范围
  assert.equal(productPayload({ ...base, manufacturingDate: '' }).manufacturing_date, null);
  assert.equal(productPayload({ ...base, carbonFootprintKgCo2e: '12.5' }).carbon_footprint_kg_co2e, 12.5);
  // 各语言译文存 JSON，不受中文主字段的列宽限制
  const data = productPayload({ ...base, translations: { en: { productName: 'd'.repeat(250) } } });
  assert.equal(JSON.parse(data.translations).en.productName.length, 250, '英文产品名称超过中文列宽也能保存');
});
