module.exports = {
  id: '005',
  name: 'attachment-display-name',
  async up({ conn, log }) {
    const [rows] = await conn.query(
      'SELECT COUNT(*) AS total FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?',
      ['attachments', 'display_name']);
    if (!rows[0].total) {
      await conn.query("ALTER TABLE attachments ADD COLUMN display_name VARCHAR(255) NULL COMMENT '公开页自定义展示名称' AFTER original_name");
    }
    log('附件自定义展示名称字段已就绪');
  },
};
