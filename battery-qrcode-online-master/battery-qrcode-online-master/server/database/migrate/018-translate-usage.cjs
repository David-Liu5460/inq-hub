module.exports = {
  id: '018',
  name: 'translate-usage',
  async up({ conn, log }) {
    const [tables] = await conn.query("SHOW TABLES LIKE 'translate_usage'");
    if (tables.length) { log('自动翻译用量表已就绪'); return; }
    await conn.query(`
      CREATE TABLE IF NOT EXISTS translate_usage (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        company_id BIGINT UNSIGNED NOT NULL,
        user_id BIGINT UNSIGNED NOT NULL,
        languages INT UNSIGNED NOT NULL DEFAULT 0 COMMENT '本次翻译的语言数',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        KEY idx_translate_usage_company (company_id, created_at),
        CONSTRAINT fk_translate_usage_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
        CONSTRAINT fk_translate_usage_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    log('translate_usage 表已创建，用于统计自动翻译配额用量');
  },
};
