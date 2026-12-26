// 同一产品面向不同客户展示不同公开内容：子产品是独立 products 行，各自持有发布快照、附件与二维码。
// 041 是继 040 之后的新编号，避免与 039-trace-visit-logs 撞号被 migrate 去重逻辑跳过。
module.exports = {
  id: '041',
  name: 'product-children',
  async up({ conn, log }) {
    const [columns] = await conn.query('SHOW COLUMNS FROM products');
    const has = (name) => columns.some((column) => column.Field === name);
    if (!has('parent_product_id')) {
      await conn.query("ALTER TABLE products ADD COLUMN parent_product_id BIGINT UNSIGNED NULL COMMENT '父产品 ID，NULL 表示顶层产品' AFTER id");
    }
    if (!has('internal_name')) {
      await conn.query("ALTER TABLE products ADD COLUMN internal_name VARCHAR(190) NULL COMMENT '对内命名，仅内部管理使用，不在公开页展示' AFTER product_name_en");
    }
    const [indexes] = await conn.query("SHOW INDEX FROM products WHERE Key_name='idx_product_parent'");
    if (!indexes.length) {
      await conn.query('ALTER TABLE products ADD KEY idx_product_parent (company_id, parent_product_id)');
    }
    const [foreignKeys] = await conn.query(`SELECT CONSTRAINT_NAME FROM information_schema.TABLE_CONSTRAINTS
      WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='products' AND CONSTRAINT_NAME='fk_product_parent'`);
    if (!foreignKeys.length) {
      await conn.query('ALTER TABLE products ADD CONSTRAINT fk_product_parent FOREIGN KEY (parent_product_id) REFERENCES products(id) ON DELETE CASCADE');
    }
    log('产品父子关系与对内命名字段已就绪');
  },
};
