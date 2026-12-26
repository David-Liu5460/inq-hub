// 从已发布快照补回 products.translations 中被历史 bug 抹掉的字段。
// 原为独立的一次性脚本，现统一纳入 migrate：只补缺失字段，不覆盖现有译文，可重复执行。
module.exports = {
  id: '045',
  name: 'restore-translations-from-snapshot',
  async up({ conn, log }) {
    const [rows] = await conn.query(
      'SELECT id, translations, published_payload FROM products WHERE published_payload IS NOT NULL');
    let fixed = 0;
    for (const row of rows) {
      let payload;
      let current;
      try {
        payload = typeof row.published_payload === 'string' ? JSON.parse(row.published_payload) : row.published_payload;
        current = typeof row.translations === 'string' ? JSON.parse(row.translations || '{}') : (row.translations || {});
      } catch { continue; }
      const snapshot = payload?.product?.translations;
      if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) continue;
      const merged = { ...current };
      let changed = false;
      for (const [lang, fields] of Object.entries(snapshot)) {
        if (!fields || typeof fields !== 'object' || Array.isArray(fields)) continue;
        const base = (merged[lang] && typeof merged[lang] === 'object' && !Array.isArray(merged[lang])) ? merged[lang] : {};
        const next = { ...base };
        for (const [key, value] of Object.entries(fields)) {
          // version 已改为共享字段（products.version），不再保留在多语言数据里
          if (key === 'version') continue;
          if (key in next) continue;
          next[key] = value;
          changed = true;
        }
        merged[lang] = next;
      }
      if (!changed) continue;
      await conn.query('UPDATE products SET translations=? WHERE id=?', [JSON.stringify(merged), row.id]);
      fixed += 1;
    }
    log(`已从发布快照补回 ${fixed} 个产品的多语言字段`);
  },
};
