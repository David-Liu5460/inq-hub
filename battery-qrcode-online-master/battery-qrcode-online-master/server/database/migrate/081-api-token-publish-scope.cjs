// 081：访问令牌权限新增 publish 等级（可修改并发布）。080 建表时 scope 只有 read / write，
// 已经执行过 080 的环境需要扩枚举；新库由 schema.sql 直接带 publish，这里幂等跳过。
module.exports = {
  id: '081',
  name: 'api-tokens-publish-scope',
  async up({ conn, log }) {
    const [columns] = await conn.query(
      "SELECT COLUMN_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='api_tokens' AND COLUMN_NAME='scope'");
    if (!columns.length) { log('api_tokens 表不存在，跳过（由 080 建表）'); return; }
    if (columns[0].COLUMN_TYPE.includes("'publish'")) { log('scope 已含 publish，跳过'); return; }
    await conn.query("ALTER TABLE api_tokens MODIFY scope ENUM('read','write','publish') NOT NULL DEFAULT 'write' COMMENT 'read 只读 / write 可修改 / publish 另可发布'");
    log('scope 已扩展为 read / write / publish');
  },
};
