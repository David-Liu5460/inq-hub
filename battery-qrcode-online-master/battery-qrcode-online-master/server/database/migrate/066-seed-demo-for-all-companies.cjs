// 为全部存量企业播种/升级预置产品模板与示例产品（左图标 + 右文案的逐行板块）。
// 新企业由 POST /companies 自动播种；本迁移随部署由 migrate.js 执行，负责存量企业。
// 注意：播种写入 products 全部字段白名单（含 passport-phase2 新增列），
// 必须排在 065-passport-phase2 之后（原编号 059，因列尚不存在导致播种失败而移到末尾）。
// 幂等：seedDemoForCompany 按新旧预置标识识别数据，模板刷新为最新内容；未发布的旧草稿
// 示例产品升级后补发布并生成型号二维码；企业已发布/修改过的示例产品不再覆盖。
const path = require('node:path');
const { pathToFileURL } = require('node:url');

module.exports = {
  id: '066',
  name: 'seed-demo-for-all-companies',
  async up({ conn, log }) {
    const [companies] = await conn.query(
      'SELECT id,name,created_by FROM companies ORDER BY id');
    const moduleUrl = pathToFileURL(path.resolve(__dirname, '../../src/services/demoSeed.js')).href;
    const { seedDemoForCompany } = await import(moduleUrl);
    let createdTemplate = 0;
    let published = 0;
    let skipped = 0;
    for (const company of companies) {
      const [owners] = await conn.query(
        "SELECT user_id FROM memberships WHERE company_id=? ORDER BY role='owner' DESC, id ASC LIMIT 1", [company.id]);
      const userId = owners[0]?.user_id || company.created_by;
      await conn.beginTransaction();
      try {
        const tx = { query: async (sql, params = []) => (await conn.query(sql, params))[0] };
        const result = await seedDemoForCompany(tx, company.id, userId);
        await conn.commit();
        if (result.createdTemplate) createdTemplate += 1;
        if (result.published) published += 1;
        else skipped += 1;
      } catch (error) {
        await conn.rollback();
        log(`企业 ${company.id}（${company.name}）播种失败：${error.message}`);
        throw error;
      }
    }
    log(`存量企业 ${companies.length} 家：新建模板 ${createdTemplate}、补发布示例 ${published}、已存在跳过 ${skipped}`);
  },
};
