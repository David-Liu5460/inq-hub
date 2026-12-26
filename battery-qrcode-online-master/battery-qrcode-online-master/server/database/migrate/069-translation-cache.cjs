// 跨产品翻译缓存表 translation_cache：同一段中文翻成同一种语言只调用一次翻译引擎。
// 表不存在时服务会自动关闭缓存，不影响翻译本身。幂等。
module.exports = {
  id: '069',
  name: 'translation-cache',
  async up({ conn, log }) {
    const [tables] = await conn.query("SHOW TABLES LIKE 'translation_cache'");
    if (tables.length) { log('translation_cache 表已就绪'); return; }
    await conn.query(`CREATE TABLE translation_cache (
  cache_key CHAR(64) PRIMARY KEY COMMENT 'sha256(源语言|目标语言|格式|原文)',
  source_language VARCHAR(8) NOT NULL,
  target_language VARCHAR(8) NOT NULL,
  source_chars INT UNSIGNED NOT NULL COMMENT '原文字符数',
  translated_text MEDIUMTEXT NOT NULL,
  provider VARCHAR(20) NOT NULL COMMENT '产出该译文的引擎：qwen / TranslateGeneral / Translate',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_translation_cache_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    log('translation_cache（跨产品翻译缓存）表已创建');
  },
};
