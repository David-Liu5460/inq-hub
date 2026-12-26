module.exports = {
  id: '006',
  name: 'company-subscription',
  async up({ conn, log }) {
    const columns = [
      ['plan_code', "VARCHAR(20) NULL COMMENT '企业套餐：trial/monthly/yearly' AFTER ban_reason"],
      ['plan_expires_at', "DATETIME NULL COMMENT '套餐到期时间' AFTER plan_code"],
    ];
    for (const [column, definition] of columns) {
      const [rows] = await conn.query(
        'SELECT COUNT(*) AS total FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?',
        ['companies', column]);
      if (!rows[0].total) await conn.query(`ALTER TABLE companies ADD COLUMN ${column} ${definition}`);
    }
    log('企业套餐与到期时间字段已就绪；存量企业保持 NULL');
  },
};
