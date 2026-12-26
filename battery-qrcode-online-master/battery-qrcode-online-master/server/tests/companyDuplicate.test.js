import test from 'node:test';
import assert from 'node:assert/strict';
import { maskName } from '../src/utils.js';
import { assertUniqueCompanyName, findCompanyByName, serializeDuplicateCompany } from '../src/services/companyNames.js';

const existingRow = {
  id: 9,
  name: '示例电池制造有限公司',
  created_by: 42,
  creator_name: '刘林喆',
  creator_email: 'llz3638436@vip.qq.com',
};

test('姓名打码保留首尾字符，短姓名也只露出部分信息', () => {
  assert.equal(maskName('刘林喆'), '刘*喆');
  assert.equal(maskName('刘林'), '刘*');
  assert.equal(maskName('刘'), '*');
  assert.equal(maskName(''), '***');
  assert.equal(maskName('  Alice  '), 'A***e');
});

test('企业名称为空时不查库，查询按去空格忽略大小写匹配并带出创建人', async () => {
  let count = 0;
  assert.equal(await findCompanyByName(async () => { count += 1; return []; }, '   '), null);
  assert.equal(count, 0);

  const calls = [];
  await findCompanyByName(async (sql, params) => { calls.push({ sql, params }); return []; }, '  示例公司  ');
  assert.equal(calls[0].params[0], '示例公司');
  assert.match(calls[0].sql, /LOWER\(TRIM\(c\.name\)\)/);
  assert.match(calls[0].sql, /LEFT JOIN users/);
});

test('查重命中只返回打码后的创建人信息，不泄露完整姓名与邮箱', () => {
  const result = serializeDuplicateCompany(existingRow, 7);
  assert.equal(result.exists, true);
  assert.deepEqual(result.company, { id: 9, name: '示例电池制造有限公司' });
  assert.deepEqual(result.creator, { name: '刘*喆', email: 'l***@vip.qq.com' });
  assert.equal(result.isSelfCreated, false);
  assert.equal(JSON.stringify(result).includes('llz3638436'), false);

  assert.equal(serializeDuplicateCompany(existingRow, 42).isSelfCreated, true);
});

test('创建企业时同名被拦截并带回打码创建人信息', async () => {
  await assert.rejects(
    () => assertUniqueCompanyName(async () => [existingRow], '示例电池制造有限公司', 7),
    (error) => {
      assert.equal(error.status, 409);
      assert.match(error.message, /邀请/);
      assert.equal(error.details.duplicateCompany.creator.name, '刘*喆');
      return true;
    });
  await assert.doesNotReject(() => assertUniqueCompanyName(async () => [], '新公司', 7));
});
