// 法规信息版本改为共享字段：此前按语言分别存储（translations.*.version），
// 同一产品不同语言的法规版本号可能不一致。现在统一使用 products.version，
// 存量多语言版本号写入共享字段后从 translations 中移除。
const DEFAULT_VERSION = '(EU) 2023/1542';

module.exports = {
  id: '037',
  name: 'shared-regulation-version',
  async up({ conn, log }) {
    const [rows] = await conn.query('SELECT id, version, translations FROM products WHERE translations IS NOT NULL AND translations <> \'{}\'');
    let updated = 0;
    for (const row of rows) {
      let translations;
      try { translations = typeof row.translations === 'string' ? JSON.parse(row.translations) : row.translations; } catch { continue; }
      if (!translations || typeof translations !== 'object' || Array.isArray(translations)) continue;
      let changed = false;
      // 取任一语言里的版本号作为共享版本（优先中文主字段，其次英文，最后默认值）
      let shared = String(row.version || '').trim();
      for (const fields of Object.values(translations)) {
        if (!fields || typeof fields !== 'object' || Array.isArray(fields)) continue;
        const value = String(fields.version || '').trim();
        if (value && !shared) shared = value;
        if ('version' in fields) { delete fields.version; changed = true; }
      }
      if (!shared) shared = DEFAULT_VERSION;
      await conn.query('UPDATE products SET translations=?,version=? WHERE id=?', [JSON.stringify(translations), shared, row.id]);
      updated += 1;
    }
    await conn.query('UPDATE products SET version=? WHERE version IS NULL OR TRIM(version)=\'\'', [DEFAULT_VERSION]);
    log(`products.translations 已移除多语言版本号，共享版本字段已对齐，${updated} 条产品更新`);
  },
};
