module.exports = {
  id: '021',
  name: 'theme-config',
  async up({ conn, log }) {
    const [columns] = await conn.query("SHOW COLUMNS FROM companies LIKE 'theme_config'");
    if (columns.length) { log('主题配置字段已就绪'); return; }
    await conn.query(
      "ALTER TABLE companies ADD COLUMN theme_config JSON NULL COMMENT '公开档案主题细分配置（JSON）：{accent,style}，紧凑卡片主题的配色与版式' AFTER theme");
    log('companies.theme_config 字段已添加');
  },
};
