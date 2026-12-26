// 法规信息版本统一为 (EU) 2023/1542。
// 该字段的语义是「本档案适用的法规编号」，与语言无关；此前中文默认写
// 「欧盟标准版 V1.0」、英文默认写「EU Standard V1.0」，同一产品不同语言
// 展示的版本号不一致。这里把存量数据与新建默认值统一为 (EU) 2023/1542。
const DEFAULT_VERSION = '(EU) 2023/1542';

module.exports = {
  id: '035',
  name: 'product-version-default-regulation',
  async up({ conn, log }) {
    // 中文（主字段）
    await conn.query('UPDATE products SET version=? WHERE version IS NULL OR TRIM(version)=\'\' OR version<>?', [DEFAULT_VERSION, DEFAULT_VERSION]);
    const [rows] = await conn.query('SELECT id, translations FROM products WHERE translations IS NOT NULL AND translations <> \'{}\'');
    let updated = 0;
    for (const row of rows) {
      let translations;
      try { translations = typeof row.translations === 'string' ? JSON.parse(row.translations) : row.translations; } catch { continue; }
      if (!translations || typeof translations !== 'object' || Array.isArray(translations)) continue;
      let changed = false;
      for (const fields of Object.values(translations)) {
        if (!fields || typeof fields !== 'object' || Array.isArray(fields)) continue;
        if (fields.version === DEFAULT_VERSION) continue;
        fields.version = DEFAULT_VERSION;
        changed = true;
      }
      if (!changed) continue;
      await conn.query('UPDATE products SET translations=? WHERE id=?', [JSON.stringify(translations), row.id]);
      updated += 1;
    }
    log(`products.version 已统一为 ${DEFAULT_VERSION}，多语言版本同步 ${updated} 条`);
  },
};
