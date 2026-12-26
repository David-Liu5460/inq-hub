module.exports = {
  id: '031',
  name: 'attachments-display-name-en',
  async up({ conn, log }) {
    // 附件英文公开展示名称：仅英文语种使用，公开页英文环境优先展示
    const [cols] = await conn.query("SHOW COLUMNS FROM attachments LIKE 'display_name_en'");
    if (!cols.length) {
      await conn.query("ALTER TABLE attachments ADD COLUMN display_name_en VARCHAR(255) NULL COMMENT '公开页英文展示名称（仅英文语种）' AFTER display_name");
      log('attachments.display_name_en 字段已添加');
    }
  },
};
