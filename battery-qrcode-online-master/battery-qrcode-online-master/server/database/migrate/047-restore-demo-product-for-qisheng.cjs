// 旗胜误删预置示例产品后补种：删除发生在软删除上线前，产品行已物理删除，无法直接还原。
// 优先恢复回收站里仍在的示例产品；否则复用 seedDemoForCompany 重新创建并发布（含型号二维码）。
// 幂等：已有正常示例产品时只刷新模板，不重复创建；同企业只保留一份示例产品。
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const TARGET_COMPANY = '东莞市旗胜新能源有限公司';

module.exports = {
  id: '047',
  name: 'restore-demo-product-for-qisheng',
  async up({ conn, log }) {
    const [companies] = await conn.query(
      'SELECT id,name,created_by FROM companies WHERE name=? LIMIT 1', [TARGET_COMPANY]);
    if (!companies.length) {
      log(`未找到企业「${TARGET_COMPANY}」，跳过示例产品恢复`);
      return;
    }
    const company = companies[0];
    const moduleUrl = pathToFileURL(path.resolve(__dirname, '../../src/services/demoSeed.js')).href;
    const { seedDemoForCompany, DEMO_PRODUCT_MODEL, DEMO_PRODUCT_MODELS } = await import(moduleUrl);

    const [deleted] = await conn.query(
      `SELECT id FROM products WHERE company_id=? AND parent_product_id IS NULL
       AND deleted_at IS NOT NULL AND model IN (${DEMO_PRODUCT_MODELS.map(() => '?').join(',')}) LIMIT 1`,
      [company.id, ...DEMO_PRODUCT_MODELS]);
    if (deleted.length) {
      const [result] = await conn.query(
        `UPDATE products SET deleted_at=NULL,deleted_by=NULL
         WHERE company_id=? AND deleted_at IS NOT NULL AND (id=? OR parent_product_id=?)`,
        [company.id, deleted[0].id, deleted[0].id]);
      log(`企业 ${company.id}（${company.name}）：已恢复回收站中的示例产品 ${DEMO_PRODUCT_MODEL}（含 ${Math.max(0, Number(result.affectedRows) - 1)} 个子产品）`);
      return;
    }

    const [owners] = await conn.query(
      "SELECT user_id FROM memberships WHERE company_id=? ORDER BY role='owner' DESC, id ASC LIMIT 1", [company.id]);
    const userId = owners[0]?.user_id || company.created_by;
    // 迁移框架不包事务，模板与产品要么同时建成、要么同时回滚
    await conn.beginTransaction();
    try {
      const tx = { query: async (sql, params = []) => (await conn.query(sql, params))[0] };
      const result = await seedDemoForCompany(tx, company.id, userId);
      await conn.commit();
      log(`企业 ${company.id}（${company.name}）：示例产品 ${DEMO_PRODUCT_MODEL} ${result.createdProduct ? '已重新创建并发布，型号二维码已生成' : '已存在，跳过'}；模板${result.createdTemplate ? '已创建' : '已刷新'}`);
    } catch (error) {
      await conn.rollback();
      throw error;
    }
  },
};
