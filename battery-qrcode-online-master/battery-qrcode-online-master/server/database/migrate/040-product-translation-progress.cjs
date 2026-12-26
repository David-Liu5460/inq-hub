// 产品保存后异步翻译除英文外的语言，进度持久化到产品行，供列表页展示。
// 编号 040：039 已被 trace-visit-logs 占用，共用编号会被 migrate 的去重逻辑静默跳过。
// 注意：部分存量库的 040 记录属于旧脚本 enterprise-website（编号复用），migrate.js 按脚本文件名登记，本脚本会自动补跑。
module.exports = {
  id: '040',
  name: 'product-translation-progress',
  async up({ conn, log }) {
    const [columns] = await conn.query("SHOW COLUMNS FROM products LIKE 'translation_status'");
    if (columns.length) {
      log('products.translation_status 已存在，跳过');
      return;
    }
    await conn.query(`ALTER TABLE products
      ADD COLUMN translation_status VARCHAR(16) NOT NULL DEFAULT 'idle' COMMENT '除英文外后台翻译状态：idle/pending/running/done/failed' AFTER translations,
      ADD COLUMN translation_done SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '已完成后台翻译的语言数' AFTER translation_status,
      ADD COLUMN translation_total SMALLINT UNSIGNED NOT NULL DEFAULT 24 COMMENT '后台翻译的目标语言总数（不含英文）' AFTER translation_done,
      ADD COLUMN translation_error VARCHAR(1000) NULL COMMENT '后台翻译警告或失败原因' AFTER translation_total,
      ADD COLUMN translation_updated_at DATETIME NULL COMMENT '后台翻译状态更新时间' AFTER translation_error`);
    log('产品后台翻译进度字段已添加');
  },
};
