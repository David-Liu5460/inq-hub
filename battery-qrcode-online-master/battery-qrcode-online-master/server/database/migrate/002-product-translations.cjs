module.exports = {
  id: '002',
  name: 'product-translations',
  async up({ conn, log }) {
    const [rows] = await conn.query(
      'SELECT COUNT(*) AS total FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?',
      ['products', 'translations']);
    if (!rows[0].total) {
      await conn.query("ALTER TABLE products ADD COLUMN translations JSON NULL COMMENT '非中文产品字段，按语言代码组织' AFTER product_name_en");
    }
    log('产品多语言字段已就绪');
  },
};
