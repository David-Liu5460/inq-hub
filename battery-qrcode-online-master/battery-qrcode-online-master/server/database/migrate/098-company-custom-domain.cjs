// 098：企业域名。企业创建人可设置企业域名，验证「该域名的请求已转发到本平台」后，
// 该企业新生成的追溯二维码、短链接与标签二维码改用 https://{企业域名}/trace/{码}。
// 平台域名下的同一地址始终可用（同一条数据，只是入口域名不同）；已印制的旧码不受影响。
// custom_domain_token 是验证令牌：验证时经企业域名回传到本平台并比对。
// 幂等：列 / 索引已存在则跳过。
module.exports = {
  id: '098',
  name: 'company-custom-domain',
  async up({ conn, log }) {
    const [columns] = await conn.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='companies' AND COLUMN_NAME IN ('custom_domain','custom_domain_verified_at','custom_domain_token')");
    const existing = new Set(columns.map((row) => row.COLUMN_NAME));
    const definitions = [
      ['custom_domain', "VARCHAR(190) NULL COMMENT '企业域名（验证转发通过后生效）：新生成的追溯二维码链接使用此域名'"],
      ['custom_domain_verified_at', "DATETIME NULL COMMENT '企业域名最近一次验证转发成功的时间；修改域名后清空，需重新验证'"],
      ['custom_domain_token', "VARCHAR(64) NULL COMMENT '企业域名验证令牌：验证时经企业域名回传到平台比对'"],
    ];
    for (const [name, definition] of definitions) {
      if (existing.has(name)) {
        log(`companies.${name} 已存在，跳过`);
      } else {
        await conn.query(`ALTER TABLE companies ADD COLUMN ${name} ${definition} AFTER lead_recipient_id`);
        log(`已添加 companies.${name}`);
      }
    }

    const [indexes] = await conn.query(
      "SELECT INDEX_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='companies' AND INDEX_NAME='uk_company_custom_domain' LIMIT 1");
    if (indexes.length) {
      log('uk_company_custom_domain 已存在，跳过');
    } else {
      await conn.query("ALTER TABLE companies ADD UNIQUE KEY uk_company_custom_domain (custom_domain)");
      log('已添加唯一索引 uk_company_custom_domain');
    }
  },
};
