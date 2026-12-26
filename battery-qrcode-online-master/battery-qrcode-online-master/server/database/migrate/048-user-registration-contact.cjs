// 注册账号可选填写手机号 / 微信号，便于后续联系；列按 information_schema 判断存在性，幂等可重跑。
module.exports = {
  id: '048',
  name: 'user-registration-contact',
  async up({ conn, log }) {
    const [columns] = await conn.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='users'");
    const existing = new Set(columns.map((row) => row.COLUMN_NAME));
    if (!existing.has('phone')) {
      await conn.query("ALTER TABLE users ADD COLUMN phone VARCHAR(40) NULL COMMENT '注册手机号（选填，支持国际号码）' AFTER name");
    }
    if (!existing.has('wechat')) {
      await conn.query("ALTER TABLE users ADD COLUMN wechat VARCHAR(80) NULL COMMENT '微信号（选填）' AFTER phone");
    }
    log('users 已支持注册手机号与微信号（选填）');
  },
};
