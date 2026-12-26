module.exports = {
  id: '011',
  name: 'product-version-history',
  async up({ conn, log }) {
    const [columns] = await conn.query("SHOW COLUMNS FROM products LIKE 'published_version_no'");
    if (!columns.length) {
      await conn.query('ALTER TABLE products ADD COLUMN published_version_no INT UNSIGNED NULL AFTER published_payload');
      log('已新增 published_version_no 字段');
    }
    await conn.query(`
      CREATE TABLE IF NOT EXISTS product_versions (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        company_id BIGINT UNSIGNED NOT NULL,
        product_id BIGINT UNSIGNED NOT NULL,
        version_no INT UNSIGNED NOT NULL,
        payload LONGTEXT NOT NULL COMMENT '该次发布的完整产品与附件快照',
        created_by BIGINT UNSIGNED NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_product_version (product_id, version_no),
        KEY idx_product_version_company (company_id, product_id, version_no),
        CONSTRAINT fk_product_version_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
        CONSTRAINT fk_product_version_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
        CONSTRAINT fk_product_version_user FOREIGN KEY (created_by) REFERENCES users(id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    const [rows] = await conn.query('SELECT id,company_id,updated_by,published_payload FROM products WHERE published_payload IS NOT NULL');
    for (const row of rows) {
      await conn.query(
        'INSERT IGNORE INTO product_versions(company_id,product_id,version_no,payload,created_by) VALUES(?,?,1,?,?)',
        [row.company_id, row.id, row.published_payload, row.updated_by]);
      await conn.query('UPDATE products SET published_version_no=1 WHERE id=?', [row.id]);
    }
    log(`产品发布版本历史表已就绪，已迁移 ${rows.length} 个公开版本`);
  },
};
