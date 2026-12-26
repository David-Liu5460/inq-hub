module.exports = {
  id: '015',
  name: 'lead-recipient-default',
  async up({ conn, log }) {
    // 线索接收账号默认是企业创建人：存量企业补齐，新企业在创建时写入
    const [result] = await conn.query(
      `UPDATE companies SET lead_recipient_id=created_by
       WHERE lead_recipient_id IS NULL AND created_by IN (SELECT id FROM users)`);
    log(`线索接收账号已默认补为企业创建人，更新 ${result.affectedRows} 家`);
  },
};
