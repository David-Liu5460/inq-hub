module.exports = {
  id: '010',
  name: 'published-snapshot',
  async up({ conn, log }) {
    const [columns] = await conn.query("SHOW COLUMNS FROM products LIKE 'published_payload'");
    if (!columns.length) {
      await conn.query('ALTER TABLE products ADD COLUMN published_payload LONGTEXT NULL AFTER published_at');
      log('已新增 published_payload 字段');
    }
    // 为历史已发布产品补齐一份快照，保证其被编辑后公开档案仍可访问
    const [rows] = await conn.query("SELECT * FROM products WHERE status='published' AND published_payload IS NULL");
    for (const row of rows) {
      const [attachments] = await conn.query('SELECT * FROM attachments WHERE product_id=? ORDER BY id DESC', [row.id]);
      const payload = JSON.stringify({ product: row, attachments, publishedAt: new Date().toISOString() });
      await conn.query('UPDATE products SET published_payload=? WHERE id=?', [payload, row.id]);
    }
    log(`已为 ${rows.length} 个已发布产品生成发布快照`);
  },
};
