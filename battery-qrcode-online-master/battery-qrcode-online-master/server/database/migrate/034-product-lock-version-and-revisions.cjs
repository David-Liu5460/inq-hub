module.exports = {
  id: '034',
  name: 'product-lock-version-and-revisions',
  async up({ conn, log }) {
    // 多人/多端编辑同一产品时，离线草稿直接保存会覆盖他人最新内容。
    // 这里引入乐观锁版本号（每次保存自增）与修订历史表（保存被覆盖前的快照，可回滚）。
    const [columns] = await conn.query("SHOW COLUMNS FROM products LIKE 'lock_version'");
    if (!columns.length) {
      await conn.query("ALTER TABLE products ADD COLUMN lock_version INT UNSIGNED NOT NULL DEFAULT 1 COMMENT '乐观锁版本号，每次保存自增，用于多人编辑冲突检测' AFTER updated_by");
      log('products.lock_version 字段已添加');
    } else {
      log('products.lock_version 已存在，跳过');
    }

    const [tables] = await conn.query("SHOW TABLES LIKE 'product_revisions'");
    if (!tables.length) {
      await conn.query(`CREATE TABLE IF NOT EXISTS product_revisions (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        company_id BIGINT UNSIGNED NOT NULL,
        product_id BIGINT UNSIGNED NOT NULL,
        lock_version INT UNSIGNED NOT NULL DEFAULT 0 COMMENT '被覆盖前的乐观锁版本号',
        payload LONGTEXT NOT NULL COMMENT '被覆盖前的产品数据快照（JSON）',
        source VARCHAR(32) NOT NULL DEFAULT 'save' COMMENT '来源：save 保存前 / conflict 冲突覆盖前 / restore 回滚前',
        changed_fields VARCHAR(500) NULL COMMENT '本次覆盖涉及的字段（中文名，逗号分隔）',
        operator_id BIGINT UNSIGNED NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        KEY idx_product_revision_product (product_id, id),
        KEY idx_product_revision_company (company_id, product_id, id),
        CONSTRAINT fk_product_revision_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
        CONSTRAINT fk_product_revision_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
        CONSTRAINT fk_product_revision_user FOREIGN KEY (operator_id) REFERENCES users(id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
      log('product_revisions 表已创建');
    } else {
      log('product_revisions 已存在，跳过');
    }
  },
};
