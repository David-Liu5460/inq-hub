// 产品引用标签排版：products.label_template_id → label_templates.id。
// 标签被删除时自动取消引用（ON DELETE SET NULL），引用它的产品不受影响。
module.exports = {
  id: '052',
  name: 'product-label-template',
  async up({ conn, log }) {
    const [columns] = await conn.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='products' AND COLUMN_NAME='label_template_id'");
    if (!columns.length) {
      await conn.query("ALTER TABLE products ADD COLUMN label_template_id BIGINT UNSIGNED NULL COMMENT '引用的标签排版（信息总览里选择），打印 / 导出产品标签时使用；仅后台可见' AFTER overview");
    }
    const [indexes] = await conn.query(
      "SELECT INDEX_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='products' AND COLUMN_NAME='label_template_id'");
    if (!indexes.length) {
      await conn.query('ALTER TABLE products ADD KEY idx_product_label_template (label_template_id)');
    }
    const [foreignKeys] = await conn.query(
      "SELECT CONSTRAINT_NAME FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='products' AND CONSTRAINT_NAME='fk_product_label_template'");
    if (!foreignKeys.length) {
      await conn.query('ALTER TABLE products ADD CONSTRAINT fk_product_label_template FOREIGN KEY (label_template_id) REFERENCES label_templates(id) ON DELETE SET NULL');
    }
    log('products.label_template_id（产品引用标签）已就绪');
  },
};
