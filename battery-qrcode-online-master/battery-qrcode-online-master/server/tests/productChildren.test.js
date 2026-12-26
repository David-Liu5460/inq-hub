import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { DEFAULT_PARENT_INTERNAL_NAME, attachExistingProducts, buildPublishedPayload, productFields, productPayload, serializeProduct } from '../src/services/products.js';

const require = createRequire(import.meta.url);

/** 内存版产品表：只实现 attachExistingProducts 用到的几条 SQL，用来验证父子关系改写规则。 */
function fakeTx(initial) {
  const rows = new Map(initial.map((row) => [row.id, { ...row }]));
  const updates = [];
  const tx = {
    updates,
    query: async (sql, params = []) => {
      if (sql.includes('FOR UPDATE')) {
        const row = rows.get(params[0]);
        return row && !row.parent_product_id && (row.company_id ?? 1) === params[1] ? [{ id: row.id }] : [];
      }
      if (sql.startsWith('SELECT id,product_name,internal_name FROM products')) {
        const ids = params.slice(1);
        return [...rows.values()].filter((row) => ids.includes(row.id) && !row.parent_product_id);
      }
      if (sql.startsWith('SELECT COUNT(*) AS total FROM products WHERE parent_product_id=?')) {
        return [{ total: [...rows.values()].filter((row) => row.parent_product_id === params[0]).length }];
      }
      if (sql.startsWith('SELECT id FROM products WHERE company_id=? AND deleted_at IS NULL')) {
        const ids = params.slice(1);
        return [...rows.values()].filter((row) => ids.includes(row.id) || ids.includes(row.parent_product_id)).map((row) => ({ id: row.id }));
      }
      if (sql.startsWith('UPDATE products SET parent_product_id=?,internal_name=?')) {
        const [parentId, internalName, , id] = params;
        const row = rows.get(id);
        if (!row || row.parent_product_id) return { affectedRows: 0 };
        updates.push({ id, from: row.parent_product_id, to: parentId, internalName });
        Object.assign(row, { parent_product_id: parentId, internal_name: internalName });
        return { affectedRows: 1 };
      }
      if (sql.startsWith('UPDATE products SET parent_product_id=?,updated_by=? WHERE company_id=?')) {
        const [parentId, , , oldParent] = params;
        const nested = [...rows.values()].filter((row) => row.parent_product_id === oldParent);
        nested.forEach((row) => { updates.push({ id: row.id, from: oldParent, to: parentId }); Object.assign(row, { parent_product_id: parentId }); });
        return { affectedRows: nested.length };
      }
      throw new Error(`未覆盖的 SQL：${sql}`);
    },
  };
  return { tx, rows, updates };
}

test('关联已有产品：勾选的产品及其子产品都转成目标产品的子产品，默认对内命名改为产品名称', async () => {
  const { tx, rows, updates } = fakeTx([
    { id: 1, parent_product_id: null, product_name: '主电池', internal_name: '主产品' },
    { id: 2, parent_product_id: null, product_name: '客户 A 版', internal_name: '客户 A' },
    { id: 3, parent_product_id: 2, product_name: '客户 A 版', internal_name: '客户 A 子款' },
    { id: 4, parent_product_id: null, product_name: '电池 B', internal_name: DEFAULT_PARENT_INTERNAL_NAME },
    { id: 5, parent_product_id: 1, product_name: '主电池', internal_name: '原生子产品' },
  ]);
  const result = await attachExistingProducts(tx, { companyId: 1, parentId: 1, productIds: [2, 4], userId: 9 });
  assert.deepEqual(result, { directCount: 2, nestedCount: 1 });
  assert.equal(rows.get(2).parent_product_id, 1);
  assert.equal(rows.get(3).parent_product_id, 1); // 2 的子产品一并转过来
  assert.equal(rows.get(4).parent_product_id, 1);
  assert.equal(rows.get(5).parent_product_id, 1); // 原有子产品不受影响
  assert.equal(rows.get(2).internal_name, '客户 A'); // 已有对内命名保留
  assert.equal(rows.get(4).internal_name, '电池 B'); // 默认「主产品」改为产品名称
  assert.equal(rows.get(3).internal_name, '客户 A 子款');
  assert.equal(updates.filter((item) => item.id === 2 && item.from === null).length, 1);
});

test('关联已有产品：不能关联自己、勾选了非主产品或超过子产品上限时拒绝', async () => {
  const base = [{ id: 1, parent_product_id: null, product_name: '主电池', internal_name: '主产品' }];
  await assert.rejects(
    attachExistingProducts(fakeTx(base).tx, { companyId: 1, parentId: 1, productIds: [1], userId: 9 }),
    /自己下面/);
  await assert.rejects(
    attachExistingProducts(fakeTx(base).tx, { companyId: 1, parentId: 1, productIds: [99], userId: 9 }),
    /刷新后重试/);
  await assert.rejects(
    attachExistingProducts(fakeTx([{ id: 1, parent_product_id: null }]).tx, { companyId: 2, parentId: 1, productIds: [1], userId: 9 }),
    /父产品不存在/);
  const crowded = [{ id: 1, parent_product_id: null }, ...Array.from({ length: 50 }, (_, index) => ({ id: 100 + index, parent_product_id: 1 })), { id: 7, parent_product_id: null }];
  await assert.rejects(
    attachExistingProducts(fakeTx(crowded).tx, { companyId: 1, parentId: 1, productIds: [7], userId: 9 }),
    /超过单个产品 50 个子产品/);
});

test('对内命名纳入产品字段并随主数据持久化', () => {
  assert.equal(productFields.internalName, 'internal_name');
  const data = productPayload({ productName: '聚合物锂离子电池', model: 'QLX124065', internalName: '客户 A · 欧盟版' });
  assert.equal(data.internal_name, '客户 A · 欧盟版');
  assert.equal(data.product_name, '聚合物锂离子电池');
  assert.equal(data.parent_product_id, undefined); // 父子关系只由添加子产品接口维护，表单不可改
});

test('主产品对内命名默认为「主产品」', () => {
  assert.equal(DEFAULT_PARENT_INTERNAL_NAME, '主产品');
});

test('产品行序列化输出对内命名与父产品 ID 供后台管理', () => {
  const item = serializeProduct({ id: 7, parent_product_id: 3, internal_name: '客户 A', translations: '{}' });
  assert.equal(item.internalName, '客户 A');
  assert.equal(item.parentProductId, 3);
});

test('发布快照不包含对内命名与父子关系', () => {
  const row = {
    id: 7, parent_product_id: 3, company_id: 1, product_name: '电池', model: 'QLX124065',
    internal_name: '客户 A · 欧盟版', translations: '{}', status: 'published',
    published_payload: null, published_version_no: null,
  };
  const payload = JSON.parse(buildPublishedPayload(row, []));
  assert.equal(payload.product.internalName, undefined);
  assert.equal(payload.product.parentProductId, undefined);
  assert.equal(payload.product.productName, '电池');
  assert.ok(payload.publishedAt);
});

test('迁移编号唯一且与文件名前缀一致', () => {
  const dir = path.resolve(new URL('../database/migrate/', import.meta.url).pathname);
  const files = fs.readdirSync(dir).filter((name) => name.endsWith('.cjs') && !name.startsWith('._')).sort();
  const ids = new Map();
  for (const file of files) {
    const { id } = require(path.join(dir, file));
    assert.equal(ids.has(id), false, `迁移编号重复：${ids.get(id)} 与 ${file} 都使用 ${id}`);
    assert.ok(file.startsWith(`${id}-`), `${file} 的文件名与编号 ${id} 不一致`);
    ids.set(id, file);
  }
  for (const id of ['041', '042', '043']) assert.ok(ids.has(id), `缺少迁移 ${id}`);
});
