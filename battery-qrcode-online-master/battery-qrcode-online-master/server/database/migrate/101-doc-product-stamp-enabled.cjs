// 101：产品可以选择声明文件是否盖章（企业上传电子章后，默认全部产品都盖章，单个产品可以关闭）。
// 调整前：只要企业上传了电子章，所有产品的声明文件都盖章。调整后：products.doc_stamp_enabled 记录产品自己的选择。
// 幂等：列已存在时跳过。
module.exports = {
  id: '101',
  name: 'doc-product-stamp-enabled',
  async up({ conn, log }) {
    const [rows] = await conn.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='products' AND COLUMN_NAME='doc_stamp_enabled'");
    if (rows.length) {
      log('products.doc_stamp_enabled 已存在，跳过');
      return;
    }
    await conn.query("ALTER TABLE products ADD COLUMN doc_stamp_enabled TINYINT(1) NOT NULL DEFAULT 1 COMMENT '声明文件是否盖章：企业上传电子章后，默认盖章，产品可以单独关闭' AFTER doc_signature_id");
    log('已添加 products.doc_stamp_enabled');
  },
};
