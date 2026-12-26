module.exports = {
  id: '020',
  name: 'product-images',
  async up({ conn, log }) {
    const [columns] = await conn.query("SHOW COLUMNS FROM products LIKE 'images'");
    if (columns.length) { log('产品图片字段已就绪'); return; }
    await conn.query(
      "ALTER TABLE products ADD COLUMN images JSON NULL COMMENT '产品图片（选填，最多 5 张，字符串 URL 数组）' AFTER translations");
    log('products.images 字段已添加');
  },
};
