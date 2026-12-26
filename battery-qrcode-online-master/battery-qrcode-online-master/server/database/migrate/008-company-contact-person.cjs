module.exports = {
  id: '008',
  name: 'company-contact-person',
  async up({ conn, log }) {
    const [rows] = await conn.query(
      'SELECT COUNT(*) AS total FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?',
      ['companies', 'contact_person']);
    if (!rows[0].total) {
      await conn.query("ALTER TABLE companies ADD COLUMN contact_person VARCHAR(80) NULL COMMENT '公开制造商联系人' AFTER phone");
    }
    log('企业公开联系人字段已就绪');
  },
};
