// 086：附件「单独分享」。给一份附件生成可以单独发给客户的链接（/share/:token）；
// 附件本身在公开追溯页照常显示，不受影响。share_token 为空表示没有分享链接。幂等：列已存在则跳过。
module.exports = {
  id: '086',
  name: 'attachment-share-token',
  async up({ conn, log }) {
    const [rows] = await conn.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='attachments' AND COLUMN_NAME='share_token'");
    if (rows.length) {
      log('attachments.share_token 已存在，跳过');
      return;
    }
    await conn.query("ALTER TABLE attachments ADD COLUMN share_token VARCHAR(64) NULL COMMENT '单独分享令牌：非空时可通过 /share/:token 单独访问该附件（不影响公开页展示）' AFTER downloadable, ADD UNIQUE KEY uk_attachment_share_token (share_token)");
    log('已添加 attachments.share_token');
  },
};
