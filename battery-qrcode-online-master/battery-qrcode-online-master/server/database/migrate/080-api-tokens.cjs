// 080：AI 客户端（WorkBuddy / Claude 等）通过 MCP 接入用的访问令牌表。
// 明文只在创建时返回一次，库里只存 SHA-256；令牌绑定「创建人 + 企业」，权限不超过创建人的成员权限。
// 幂等：表已存在则跳过。新库由 schema.sql 直接建表。scope 枚举的扩充见 081。
module.exports = {
  id: '080',
  name: 'api-tokens',
  async up({ conn, log }) {
    const [tables] = await conn.query("SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='api_tokens'");
    if (tables.length) { log('api_tokens 表已存在，跳过'); return; }
    await conn.query(`CREATE TABLE api_tokens (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      company_id BIGINT UNSIGNED NOT NULL,
      user_id BIGINT UNSIGNED NOT NULL COMMENT '令牌所属账号（创建人）：以该账号的成员身份调用接口',
      name VARCHAR(80) NOT NULL COMMENT '令牌名称，便于识别是哪个客户端在用',
      token_hash CHAR(64) NOT NULL UNIQUE COMMENT '令牌 SHA-256',
      token_prefix VARCHAR(12) NOT NULL COMMENT '令牌前缀，列表里用于识别',
      token_encrypted TEXT NULL COMMENT '令牌明文的可逆加密（AES-256-GCM），用于后台「复制 MCP 配置」；鉴权只走 token_hash',
      scope ENUM('read','write','publish') NOT NULL DEFAULT 'write' COMMENT 'read 只读 / write 可修改 / publish 另可发布',
      expires_at DATETIME NULL COMMENT '过期时间，NULL 为永不过期',
      last_used_at DATETIME NULL,
      revoked_at DATETIME NULL COMMENT '吊销时间，非空即失效',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      KEY idx_api_tokens_user (user_id),
      CONSTRAINT fk_api_token_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
      CONSTRAINT fk_api_token_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    log('已创建 api_tokens 表');
  },
};
