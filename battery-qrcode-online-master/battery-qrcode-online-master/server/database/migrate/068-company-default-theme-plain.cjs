// 新建企业的公开档案默认改用「紧凑卡片」主题：只调整 companies.theme 的列默认值，
// 创建企业的 INSERT 不显式写 theme，因此新企业自动继承该默认值。
// 已有企业的 theme 列为 NOT NULL，早已落库，不受影响、不做回填。幂等。
module.exports = {
  id: '068',
  name: 'company-default-theme-plain',
  async up({ conn, log }) {
    const [rows] = await conn.query(
      "SELECT COLUMN_DEFAULT AS defaultValue FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='companies' AND COLUMN_NAME='theme'");
    const current = rows.length ? String(rows[0].defaultValue ?? '').trim() : '';
    // 列不存在时交由建表迁移处理；已是目标值则跳过
    if (rows.length && current !== 'plain') {
      await conn.query("ALTER TABLE companies ALTER COLUMN theme SET DEFAULT 'plain'");
      log(`companies.theme 默认值 ${current || '(空)'} → plain`);
    } else {
      log('companies.theme 默认值已是 plain');
    }
  },
};
