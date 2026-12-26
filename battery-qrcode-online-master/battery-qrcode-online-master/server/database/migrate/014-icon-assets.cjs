module.exports = {
  id: '014',
  name: 'icon-assets',
  async up({ conn, log }) {
    await conn.query(`CREATE TABLE IF NOT EXISTS icon_assets (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      company_id BIGINT UNSIGNED NOT NULL,
      original_name VARCHAR(255) NOT NULL,
      storage_key VARCHAR(500) NOT NULL,
      url VARCHAR(500) NOT NULL,
      file_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
      mime_type VARCHAR(100) NULL,
      created_by BIGINT UNSIGNED NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uk_icon_asset_url (company_id, url),
      KEY idx_icon_asset_company (company_id, id),
      CONSTRAINT fk_icon_asset_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
      CONSTRAINT fk_icon_asset_user FOREIGN KEY (created_by) REFERENCES users(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    log('企业图标资产表 icon_assets 已就绪');
  },
};
