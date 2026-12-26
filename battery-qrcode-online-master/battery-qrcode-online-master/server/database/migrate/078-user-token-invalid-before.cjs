// 078：登录令牌吊销。users.token_invalid_before 记录「令牌失效起始时间」，
// 校验登录态时，签发时间早于该时间的令牌一律拒绝。改密 / 管理员重置密码 / 封禁账号时写入，
// 使被盗或遗忘的旧登录态立即失效（此前 JWT 一经签发 7 天内无法吊销）。
// 幂等：列已存在则跳过。存量用户为 NULL，现有登录态不受影响。
module.exports = {
  id: '078',
  name: 'user-token-invalid-before',
  async up({ conn, log }) {
    const [columns] = await conn.query("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='users' AND COLUMN_NAME='token_invalid_before'");
    if (columns.length) { log('users.token_invalid_before 已存在，跳过'); return; }
    await conn.query("ALTER TABLE users ADD COLUMN token_invalid_before DATETIME NULL COMMENT '令牌失效起始时间：此时间之前签发的登录令牌全部作废（改密 / 重置密码 / 封禁时写入），NULL 表示不限制' AFTER ban_reason");
    log('已添加 users.token_invalid_before');
  },
};
