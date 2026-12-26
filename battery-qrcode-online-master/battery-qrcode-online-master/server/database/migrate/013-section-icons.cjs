const COLUMNS = [
  { name: 'safety_icons', comment: '公开页「安全与回收」板块图标，最多 5 个：{type:builtin|upload,key?,url?,name?}' },
  { name: 'compliance_icons', comment: '公开页「合规声明」板块图标，最多 5 个：{type:builtin|upload,key?,url?,name?}' },
];

async function hasColumn(conn, table, column) {
  const [rows] = await conn.query(
    'SELECT COUNT(*) AS total FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?',
    [table, column]);
  return Boolean(rows[0].total);
}

module.exports = {
  id: '013',
  name: 'section-icons',
  async up({ conn, log }) {
    for (const column of COLUMNS) {
      if (await hasColumn(conn, 'products', column.name)) continue;
      await conn.query(`ALTER TABLE products ADD COLUMN ${column.name} JSON NULL COMMENT '${column.comment}' AFTER compliance_statement`);
      log(`products.${column.name} 字段已添加`);
    }
    log('公开档案板块图标字段已就绪');
  },
};
