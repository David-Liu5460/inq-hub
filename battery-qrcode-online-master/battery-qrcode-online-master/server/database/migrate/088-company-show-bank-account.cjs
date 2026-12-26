// 088：企业级「对公账户公开」开关。平台对公收款账户默认不对任何企业公开，
// 由系统管理员在「系统管理 → 企业管理」里逐家企业开启后，该企业才能在「付费凭证」和服务购买协议里看到账户。幂等：列已存在则跳过。
module.exports = {
  id: '088',
  name: 'company-show-bank-account',
  async up({ conn, log }) {
    const [rows] = await conn.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='companies' AND COLUMN_NAME='show_bank_account'");
    if (rows.length) {
      log('companies.show_bank_account 已存在，跳过');
      return;
    }
    await conn.query("ALTER TABLE companies ADD COLUMN show_bank_account TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否向该企业公开平台对公收款账户（系统管理里逐家企业开启）' AFTER share_password_hash");
    log('已添加 companies.show_bank_account');
  },
};
