module.exports = {
  id: '019',
  name: 'premium-feature',
  async up({ conn, log }) {
    const [columns] = await conn.query("SHOW COLUMNS FROM companies LIKE 'premium_expires_at'");
    if (columns.length) { log('高级功能字段已就绪'); return; }
    await conn.query(
      "ALTER TABLE companies ADD COLUMN premium_expires_at DATETIME NULL COMMENT '高级功能加购到期时间（148元/年）：翻译不限次、线索不打码' AFTER plan_expires_at");
    log('companies.premium_expires_at 字段已添加');
  },
};
