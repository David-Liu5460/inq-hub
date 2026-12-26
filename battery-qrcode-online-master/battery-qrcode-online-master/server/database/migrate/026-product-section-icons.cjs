module.exports = {
  id: '026',
  name: 'product-section-icons',
  async up({ conn, log }) {
    const [col] = await conn.query("SHOW COLUMNS FROM products LIKE 'section_icons'");
    if (!col.length) {
      await conn.query("ALTER TABLE products ADD COLUMN section_icons JSON NULL COMMENT '板块自定义图标（按板块 key 存图标项）' AFTER images");
      log('products.section_icons 字段已添加');
    }
  },
};
