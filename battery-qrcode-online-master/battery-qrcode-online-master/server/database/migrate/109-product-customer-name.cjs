// 109：产品增加「客户名称」内部字段，用于同一主产品下按客户分组子产品。
// 纯内部管理字段，不在公开页 / 二维码 / 译文里展示；存量数据由后台「勾选子产品统一设置客户名称」回填。
// 幂等：列已存在时跳过。
module.exports = {
  id: '109',
  name: 'product-customer-name',
  async up({ conn, log }) {
    const [col] = await conn.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='products' AND COLUMN_NAME='customer_name'");
    if (col.length) {
      log('products.customer_name 已存在，跳过');
      return;
    }
    await conn.query("ALTER TABLE products ADD COLUMN customer_name VARCHAR(190) NULL COMMENT '客户名称，仅内部管理使用，用于按客户分组子产品，不在公开页展示' AFTER internal_name");
    log('已添加 products.customer_name');
  },
};
