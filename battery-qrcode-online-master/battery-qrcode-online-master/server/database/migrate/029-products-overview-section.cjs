module.exports = {
  id: '029',
  name: 'products-overview-section',
  async up({ conn, log }) {
    // 信息总览板块：内容型（逐项输入 / 自由编排双模式）
    const [cols] = await conn.query("SHOW COLUMNS FROM products LIKE 'overview'");
    if (cols.length) return;
    await conn.query("ALTER TABLE products ADD COLUMN overview JSON NULL COMMENT '信息总览板块内容（双模式：逐项输入 / 自由编排）' AFTER notes");
    log('products.overview 字段已添加');
  },
};
