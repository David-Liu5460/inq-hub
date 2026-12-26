async function addColumn(conn, table, column, definition) {
  const [rows] = await conn.query(
    'SELECT COUNT(*) AS total FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?',
    [table, column]);
  if (rows[0].total) return;
  await conn.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
}

module.exports = {
  id: '001',
  name: 'super-admin-and-global-moderation',
  async up({ conn, log }) {
    await addColumn(conn, 'users', 'is_superuser', "TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否超级管理员' AFTER name");
    await addColumn(conn, 'users', 'status', "ENUM('active','banned') NOT NULL DEFAULT 'active' COMMENT '账号状态' AFTER is_superuser");
    await addColumn(conn, 'users', 'ban_reason', "VARCHAR(500) NULL COMMENT '封禁原因' AFTER status");
    await addColumn(conn, 'companies', 'status', "ENUM('active','banned') NOT NULL DEFAULT 'active' COMMENT '企业状态' AFTER name_en");
    await addColumn(conn, 'companies', 'ban_reason', "VARCHAR(500) NULL COMMENT '企业封禁原因' AFTER status");
    await addColumn(conn, 'products', 'offline_by', "BIGINT UNSIGNED NULL COMMENT '执行下线的超级管理员' AFTER review_comment");
    await addColumn(conn, 'products', 'offline_at', "DATETIME NULL COMMENT '超级管理员下线时间' AFTER offline_by");
    await addColumn(conn, 'products', 'offline_reason', "VARCHAR(500) NULL COMMENT '强制下线原因' AFTER offline_at");
    log('超级管理员与全局治理字段已就绪');
  },
};
