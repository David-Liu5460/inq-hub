module.exports = {
  id: '030',
  name: 'products-product-type',
  async up({ conn, log }) {
    // 产品类型：公开档案型号卡下方展示，与「化学体系」拆分为独立字段
    const [cols] = await conn.query("SHOW COLUMNS FROM products LIKE 'product_type'");
    if (!cols.length) {
      await conn.query("ALTER TABLE products ADD COLUMN product_type VARCHAR(190) NULL COMMENT '产品类型（公开档案型号卡下方展示）' AFTER category");
      log('products.product_type 字段已添加');
    }
    // 存量回填：顶部原本展示的是化学体系，复制一份到产品类型，保证公开档案展示不变
    const [result] = await conn.query(
      "UPDATE products SET product_type = chemistry WHERE (product_type IS NULL OR product_type = '') AND chemistry IS NOT NULL AND chemistry <> ''");
    if (result.affectedRows) log(`products.product_type 已回填 ${result.affectedRows} 条`);
  },
};
