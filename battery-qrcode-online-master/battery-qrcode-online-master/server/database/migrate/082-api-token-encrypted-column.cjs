// 082：访问令牌增加可逆加密的明文列 token_encrypted。
// 后台「操作栏 → 复制 MCP 配置」要给出能直接粘贴给 AI 工具的配置（请求头需要令牌明文），
// 因此除 SHA-256 之外再存一份 AES-256-GCM 加密的明文；鉴权仍然只走哈希。幂等：列已存在则跳过。
module.exports = {
  id: '082',
  name: 'api-tokens-encrypted-column',
  async up({ conn, log }) {
    const [columns] = await conn.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='api_tokens' AND COLUMN_NAME='token_encrypted'");
    if (columns.length) { log('token_encrypted 列已存在，跳过'); return; }
    await conn.query("ALTER TABLE api_tokens ADD COLUMN token_encrypted TEXT NULL COMMENT '令牌明文的可逆加密（AES-256-GCM），用于后台「复制 MCP 配置」；鉴权只走 token_hash' AFTER token_prefix");
    log('已为 api_tokens 增加 token_encrypted 列');
  },
};
