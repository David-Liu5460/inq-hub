module.exports = {
  id: '017',
  name: 'company-theme',
  async up({ conn, log }) {
    const [columns] = await conn.query("SHOW COLUMNS FROM companies LIKE 'theme'");
    if (columns.length) { log('公开档案主题字段已就绪'); return; }
    // 默认主题与 shared/traceThemes.js 的 DEFAULT_TRACE_THEME 保持一致
    await conn.query(
      "ALTER TABLE companies ADD COLUMN theme VARCHAR(20) NOT NULL DEFAULT 'classic' COMMENT '公开档案展示风格：classic/minimal/tech/industrial' AFTER lead_recipient_id");
    log('companies.theme 字段已添加，默认 classic');
  },
};
