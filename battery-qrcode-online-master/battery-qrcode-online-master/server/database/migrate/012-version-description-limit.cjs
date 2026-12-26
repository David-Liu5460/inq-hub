module.exports = {
  id: '012',
  name: 'version-description-limit',
  async up({ conn, log }) {
    const [columns] = await conn.query("SHOW COLUMNS FROM product_versions LIKE 'description'");
    if (!columns.length) {
      await conn.query('ALTER TABLE product_versions ADD COLUMN description VARCHAR(500) NULL AFTER payload');
      log('已新增版本描述字段');
    }
    const [products] = await conn.query('SELECT DISTINCT product_id FROM product_versions');
    let removed = 0;
    for (const item of products) {
      const [versions] = await conn.query('SELECT id FROM product_versions WHERE product_id=? ORDER BY version_no DESC', [item.product_id]);
      const staleIds = versions.slice(3).map((version) => version.id);
      if (staleIds.length) {
        await conn.query(`DELETE FROM product_versions WHERE id IN (${staleIds.map(() => '?').join(',')})`, staleIds);
        removed += staleIds.length;
      }
    }
    log(`每个产品仅保留最近 3 个发布版本，已清理 ${removed} 条旧版本`);
  },
};
