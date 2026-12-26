import test from 'node:test';
import assert from 'node:assert/strict';
import { LOOKUP_KEY_TYPES, normalizeLookupValue, projectPublicCompany, PUBLIC_COMPANY_FIELDS } from '../../shared/enterpriseLookup.js';

test('查询键类型只认 national 与 credit', () => {
  assert.deepEqual([...LOOKUP_KEY_TYPES], ['national', 'credit']);
});

test('查询输入统一去空白并大写', () => {
  assert.equal(normalizeLookupValue('  national12345 '), 'NATIONAL12345');
  assert.equal(normalizeLookupValue('91440300makfecr67t'), '91440300MAKFECR67T');
});

test('公开投影只返回白名单字段并过滤空值', () => {
  const row = {
    name: '示例企业', name_en: '', brand: 'DEMO', address: '深圳', address_en: null,
    postal_code: '518000', website: 'https://example.com', logo_url: null, phone: '',
    // 以下为私有字段，绝不能被投影出去
    email: 'secret@example.com', contact_person: '张三', plan_code: 'lifetime_free', national_code: 'N1',
  };
  const result = projectPublicCompany(row);
  assert.equal(result.name, '示例企业');
  assert.equal(result.brand, 'DEMO');
  assert.equal(result.website, 'https://example.com');
  // 空值字段不出现
  assert.equal('nameEn' in result, false);
  assert.equal('addressEn' in result, false);
  assert.equal('phone' in result, false);
  // 私有字段一律不出现
  assert.equal('email' in result, false);
  assert.equal('contactPerson' in result, false);
  assert.equal('planCode' in result, false);
  assert.equal('nationalCode' in result, false);
  // 输出键集合严格等于白名单中非空字段的子集
  for (const key of Object.keys(result)) {
    assert.ok(Object.values(PUBLIC_COMPANY_FIELDS).includes(key), `非法输出字段 ${key}`);
  }
});

test('空行投影返回 null', () => {
  assert.equal(projectPublicCompany(null), null);
});
