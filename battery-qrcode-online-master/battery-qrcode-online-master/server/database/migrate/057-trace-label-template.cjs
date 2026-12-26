// 标签的关联对象从「产品」改为「二维码」：二维码本身有型号 / 批次 / 客户单号维度，
// 同一产品的不同二维码可以关联不同的标签。traces.label_template_id → label_templates.id，
// 删除排版时自动取消关联。
// 旧结构里关联在产品上（products.label_template_id）：先平移到该产品的每一张二维码，再删除产品上的列。幂等。
module.exports = {
  id: '057',
  name: 'trace-label-template',
  async up({ conn, log }) {
    const [columns] = await conn.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='traces' AND COLUMN_NAME='label_template_id'");
    if (!columns.length) {
      await conn.query("ALTER TABLE traces ADD COLUMN label_template_id BIGINT UNSIGNED NULL COMMENT '这张二维码关联的标签排版（打印 / 导出标签、公开档案信息总览展示用）；仅后台可见' AFTER trace_value");
    }
    const [indexes] = await conn.query(
      "SELECT INDEX_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='traces' AND COLUMN_NAME='label_template_id'");
    if (!indexes.length) {
      await conn.query('ALTER TABLE traces ADD KEY idx_trace_label_template (label_template_id)');
    }
    const [foreignKeys] = await conn.query(
      "SELECT CONSTRAINT_NAME FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='traces' AND CONSTRAINT_NAME='fk_trace_label_template'");
    if (!foreignKeys.length) {
      await conn.query('ALTER TABLE traces ADD CONSTRAINT fk_trace_label_template FOREIGN KEY (label_template_id) REFERENCES label_templates(id) ON DELETE SET NULL');
    }

    const [legacy] = await conn.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='products' AND COLUMN_NAME='label_template_id'");
    if (legacy.length) {
      // 产品上已关联的标签对该产品的所有二维码生效，平移到每一张二维码上保持原有展示
      const [result] = await conn.query(
        `UPDATE traces t JOIN products p ON p.id=t.product_id AND p.company_id=t.company_id
         SET t.label_template_id=p.label_template_id
         WHERE p.label_template_id IS NOT NULL AND t.label_template_id IS NULL`);
      log(`已把 ${result.affectedRows} 张二维码按原产品关联的标签补齐`);
      // 必须先删外键，再删索引与列
      const [productForeignKeys] = await conn.query(
        "SELECT CONSTRAINT_NAME FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='products' AND CONSTRAINT_NAME='fk_product_label_template'");
      if (productForeignKeys.length) await conn.query('ALTER TABLE products DROP FOREIGN KEY fk_product_label_template');
      const [productIndexes] = await conn.query(
        "SELECT INDEX_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='products' AND COLUMN_NAME='label_template_id'");
      if (productIndexes.length) await conn.query('ALTER TABLE products DROP INDEX idx_product_label_template');
      await conn.query('ALTER TABLE products DROP COLUMN label_template_id');
      log('products.label_template_id（产品级标签关联）已移除');
    }
    log('traces.label_template_id（二维码关联标签）已就绪');
  },
};
