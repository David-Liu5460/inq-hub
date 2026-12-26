module.exports = {
  id: '004',
  name: 'custom-specifications',
  async up({ conn, log }) {
    const [rows] = await conn.query(
      'SELECT COUNT(*) AS total FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?',
      ['products', 'custom_specifications']);
    if (!rows[0].total) {
      await conn.query("ALTER TABLE products ADD COLUMN custom_specifications JSON NULL COMMENT '自定义规格名称和值数组' AFTER thickness_expansion");
    }
    log('产品自定义规格字段已就绪');
  },
};
