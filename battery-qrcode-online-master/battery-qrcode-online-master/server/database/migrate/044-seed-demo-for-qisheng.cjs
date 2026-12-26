// 为存量企业「东莞市旗胜新能源有限公司」补齐/升级示例产品与示例产品模板。
// 新企业由 POST /companies 自动播种；本迁移随部署由 migrate.js 执行，负责存量企业。
// 幂等：seedDemoForCompany 识别新旧预置标识，模板刷新内容、未发布的旧草稿示例产品
// 升级后补发布并生成型号二维码；企业已发布/修改过的示例产品不再改动。
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const TARGET_COMPANY = '东莞市旗胜新能源有限公司';

module.exports = {
  id: '044',
  name: 'seed-demo-for-qisheng',
  async up({ conn, log }) {
    const [companies] = await conn.query(
      'SELECT id,name,created_by FROM companies WHERE name=? LIMIT 1', [TARGET_COMPANY]);
    if (!companies.length) {
      log(`未找到企业「${TARGET_COMPANY}」，跳过示例数据补数`);
      return;
    }
    const company = companies[0];
    const [owners] = await conn.query(
      "SELECT user_id FROM memberships WHERE company_id=? ORDER BY role='owner' DESC, id ASC LIMIT 1", [company.id]);
    const userId = owners[0]?.user_id || company.created_by;
    const moduleUrl = pathToFileURL(path.resolve(__dirname, '../../src/services/demoSeed.js')).href;
    const { seedDemoForCompany } = await import(moduleUrl);
    // 迁移框架不包事务，模板与产品要么同时建成、要么同时回滚
    await conn.beginTransaction();
    try {
      const tx = { query: async (sql, params = []) => (await conn.query(sql, params))[0] };
      const result = await seedDemoForCompany(tx, company.id, userId);
      await conn.commit();
      log(`企业 ${company.id}（${company.name}）：模板${result.createdTemplate ? '已创建' : '已刷新'}、示例产品${result.published ? '已发布并生成型号二维码' : '已存在，跳过'}`);
    } catch (error) {
      await conn.rollback();
      throw error;
    }
  },
};
