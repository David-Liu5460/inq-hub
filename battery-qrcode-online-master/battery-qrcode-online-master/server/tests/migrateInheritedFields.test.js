import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { buildDemoProductPayload } from '../../shared/demoSeed.js';

const require = createRequire(import.meta.url);
const up = require('../database/migrate/077-default-inherited-fields-for-products.cjs').up;

const section = (texts) => ({ mode: 'list', items: texts.map((text) => ({ icon: null, text })), html: '', images: [], texts: [] });
const snapshot = (inheritedFields) => JSON.stringify({ product: { id: 1, productName: 'x', inheritedFields }, attachments: [] });

/** 只服务 077 的假连接：SELECT 按 WHERE 条件（空数组 / NULL）筛行，UPDATE 把新值写回行。 */
function createFakeConn(products) {
  const state = { products, versions: [] };
  const asList = (value) => {
    let list = value;
    if (typeof list === 'string') list = JSON.parse(list);
    return Array.isArray(list) ? list : null;
  };
  return {
    state,
    async query(sql, params = []) {
      if (/^SELECT/.test(sql)) {
        const rows = sql.includes('JSON_LENGTH')
          ? state.products.filter((row) => asList(row.inherited_fields) && asList(row.inherited_fields).length === 0)
          : state.products.filter((row) => asList(row.inherited_fields) === null);
        return [rows.map((row) => ({ ...row }))];
      }
      if (sql.includes('UPDATE products SET inherited_fields=?')) {
        const row = state.products.find((item) => item.id === params[1]);
        row.inherited_fields = JSON.parse(params[0]);
      } else if (sql.includes('UPDATE products SET published_payload=?')) {
        const row = state.products.find((item) => item.id === params[1]);
        row.published_payload = params[0];
      } else if (sql.includes('UPDATE product_versions')) {
        state.versions.push({ productId: params[1], payload: params[0] });
      }
      return [{ affectedRows: 1 }];
    },
  };
}

const demo = buildDemoProductPayload();
const row = (id, overrides = {}) => ({
  id, published_payload: snapshot([]), published_version_no: 1, inherited_fields: '[]',
  safety_warnings: demo.safetyWarnings, waste_management: demo.wasteManagement, environmental_impact: demo.environmentalImpact,
  carbon_footprint_note: null, compliance_statement: demo.complianceStatement, ...overrides,
});

test('077：引用方式为空数组的存量产品，不是企业自己写内容的板块改为引用企业统一配置，快照同步', async () => {
  const edited = { ...demo.safetyWarnings, items: demo.safetyWarnings.items.map((item, index) => (index ? item : { ...item, text: '企业自己改的第一条' })) };
  const conn = createFakeConn([
    row(1), // 预置示例产品 / 模板打底的新品：四个板块仍是预置文案，碳足迹为空 → 五个全部引用
    row(2, { safety_warnings: edited }), // 企业改过安全警告：该板块保持自定义
    row(3, { safety_warnings: edited, waste_management: edited, environmental_impact: edited, carbon_footprint_note: edited, compliance_statement: edited, published_payload: null }), // 全部自己写的：不动
  ]);
  await up({ conn, log: () => {} });
  const [first, second, third] = conn.state.products;
  assert.deepEqual(first.inherited_fields, ['safetyWarnings', 'wasteManagement', 'environmentalImpact', 'carbonFootprintNote', 'complianceStatement']);
  assert.equal(JSON.parse(first.published_payload).product.inheritedFields.length, 5);
  assert.equal(conn.state.versions.filter((item) => item.productId === 1).length, 1);
  assert.deepEqual(second.inherited_fields, ['wasteManagement', 'environmentalImpact', 'carbonFootprintNote', 'complianceStatement']);
  assert.equal(JSON.parse(second.published_payload).product.inheritedFields.length, 4);
  // 全部自己写过内容且没有快照：引用方式保持原值（未被写库），快照也没动
  assert.equal(third.inherited_fields, '[]');
  assert.equal(third.published_payload, null);
  // 幂等：再跑一遍不再写快照
  conn.state.versions.length = 0;
  await up({ conn, log: () => {} });
  assert.deepEqual(conn.state.products.map((item) => item.inherited_fields), [first.inherited_fields, second.inherited_fields, '[]']);
  assert.equal(conn.state.versions.length, 0);
});

test('077：引用方式为 NULL 的行按同样规则补齐', async () => {
  const conn = createFakeConn([row(9, { inherited_fields: null })]);
  await up({ conn, log: () => {} });
  assert.equal(conn.state.products[0].inherited_fields.length, 5);
});
