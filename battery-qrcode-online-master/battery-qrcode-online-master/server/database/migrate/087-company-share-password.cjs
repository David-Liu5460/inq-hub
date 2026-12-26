// 087：企业「分享密码」。企业管理员可以给企业设置一个分享密码；
// 设置后，成员在公开追溯页生成或查看附件的单独分享链接前必须输入这个密码（管理后台不受影响）。只存哈希，不存明文。幂等：列已存在则跳过。
module.exports = {
  id: '087',
  name: 'company-share-password',
  async up({ conn, log }) {
    const [rows] = await conn.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='companies' AND COLUMN_NAME='share_password_hash'");
    if (rows.length) {
      log('companies.share_password_hash 已存在，跳过');
      return;
    }
    await conn.query("ALTER TABLE companies ADD COLUMN share_password_hash VARCHAR(255) NULL COMMENT '附件分享密码（bcrypt 哈希）：非空时在公开页生成或查看附件分享链接需输入此密码' AFTER watermark_text");
    log('已添加 companies.share_password_hash');
  },
};
