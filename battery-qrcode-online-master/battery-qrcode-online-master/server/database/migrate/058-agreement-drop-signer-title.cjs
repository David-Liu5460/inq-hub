// 服务购买协议签署去掉「签署人职务」：甲方在线签署只需要手写签名与签署人姓名。
// 056 建表时带过 signer_title 列，已执行过 056 的库由本迁移删除；新库（056 已不含该列）直接跳过。幂等。
module.exports = {
  id: '058',
  name: 'agreement-drop-signer-title',
  async up({ conn, log }) {
    const [columns] = await conn.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='company_agreements' AND COLUMN_NAME='signer_title'");
    if (columns.length) {
      await conn.query('ALTER TABLE company_agreements DROP COLUMN signer_title');
      log('company_agreements.signer_title（签署人职务）已移除');
    }
    log('服务购买协议签署信息已不含职务');
  },
};
