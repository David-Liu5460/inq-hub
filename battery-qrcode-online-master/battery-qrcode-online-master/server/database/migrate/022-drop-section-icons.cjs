module.exports = {
  id: '022',
  name: 'drop-section-icons',
  async up({ conn, log }) {
    // 板块图标已改为富文本内联图片，产品上的独立图标字段不再使用
    for (const column of ['safety_icons', 'compliance_icons']) {
      const [columns] = await conn.query('SHOW COLUMNS FROM products LIKE ?', [column]);
      if (!columns.length) { log(`products.${column} 已不存在`); continue; }
      await conn.query(`ALTER TABLE products DROP COLUMN ${column}`);
      log(`products.${column} 已删除`);
    }
  },
};
