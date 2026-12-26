// 注册联系方式合并为单一字段：手机号或微信号填其一即可。
// 兼容已执行过 048 的库（存在 phone / wechat）：先把历史数据合并进 contact，再删除旧列；幂等可重跑。
module.exports = {
  id: '049',
  name: 'merge-user-registration-contact',
  async up({ conn, log }) {
    const [columns] = await conn.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='users'");
    const existing = new Set(columns.map((row) => row.COLUMN_NAME));
    if (!existing.has('contact')) {
      await conn.query("ALTER TABLE users ADD COLUMN contact VARCHAR(190) NULL COMMENT '注册联系方式（手机号或微信号，选填）' AFTER name");
    }
    const legacy = ['phone', 'wechat'].filter((column) => existing.has(column));
    if (legacy.length) {
      const values = legacy.map((column) => `NULLIF(TRIM(${column}), '')`);
      const hasValue = values.map((value) => `${value} IS NOT NULL`).join(' OR ');
      await conn.query(`UPDATE users SET contact=CONCAT_WS(' / ', ${values.join(',')}) WHERE contact IS NULL AND (${hasValue})`);
      for (const column of legacy) {
        await conn.query(`ALTER TABLE users DROP COLUMN ${column}`);
      }
    }
    log('users 注册联系方式已合并为 contact，历史 phone/wechat 数据已迁移并删除旧列');
  },
};
