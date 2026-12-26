import assert from 'node:assert/strict';
import test from 'node:test';
import { isDirectoryListed, projectDirectoryCompany, sortDirectoryCompanies } from '../../shared/companyDirectory.js';

const row = {
  id: 7, name: '宁德示例', name_en: 'Example Energy', brand: 'EX', address: '福建省', address_en: 'Fujian', postal_code: '350000',
  phone: '0591-0000000', email: 'secret@example.com', website: 'example.com', logo_url: 'https://cdn.example.com/logo.png',
  plan_code: 'trial', status: 'active', directory_listed: 1, directory_listed_at: '2026-11-20 10:00:00',
};

test('目录准入：自愿公开 + 企业正常 + 订阅有效三者同时满足', () => {
  assert.equal(isDirectoryListed(row, true), true);
  assert.equal(isDirectoryListed({ ...row, directory_listed: 0 }, true), false);
  assert.equal(isDirectoryListed({ ...row, status: 'banned' }, true), false);
  assert.equal(isDirectoryListed(row, false), false);
  assert.equal(isDirectoryListed(null), false);
});

test('目录投影只含白名单字段：不含电话、邮箱、套餐与创建人', () => {
  const result = projectDirectoryCompany(row, 12);
  assert.equal(result.name, '宁德示例');
  assert.equal(result.nameEn, 'Example Energy');
  assert.equal(result.productCount, 12);
  assert.equal(result.listedAt, '2026-11-20');
  for (const forbidden of ['phone', 'email', 'plan_code', 'planCode', 'addressEn', 'created_by']) {
    assert.equal(forbidden in result, false, `${forbidden} 不应出现在目录`);
  }
  const sparse = projectDirectoryCompany({ id: 2, name: 'B' });
  assert.equal(sparse.website, undefined);
  assert.equal(sparse.productCount, 0);
  assert.equal(sparse.listedAt, null);
});

test('目录排序只按公开时间或名称，不表达优劣', () => {
  const list = [
    { id: 1, name: '丙', directory_listed_at: '2026-11-01' },
    { id: 2, name: '甲', directory_listed_at: '2026-11-20' },
    { id: 3, name: '乙', directory_listed_at: '2026-11-20' },
  ];
  assert.deepEqual(sortDirectoryCompanies(list, 'listedAt').map((item) => item.id), [2, 3, 1]);
  // 名称排序依赖运行环境的 locale 排序规则，用 ASCII 名称验证确定性，避免中文排序因 ICU 版本差异而抖动
  const named = [{ id: 1, name: 'Gamma' }, { id: 2, name: 'Alpha' }, { id: 3, name: 'Beta' }];
  assert.deepEqual(sortDirectoryCompanies(named, 'name').map((item) => item.name), ['Alpha', 'Beta', 'Gamma']);
  assert.deepEqual(list.map((item) => item.id), [1, 2, 3], '排序不修改原数组');
  assert.deepEqual(sortDirectoryCompanies(null), []);
});
