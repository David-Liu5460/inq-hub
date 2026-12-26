// 服务购买协议签署记录：company_agreements。企业在线签署后保存当时的正文快照。幂等。
module.exports = {
  id: '056',
  name: 'company-agreements',
  async up({ conn, log }) {
    await conn.query(`CREATE TABLE IF NOT EXISTS company_agreements (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  plan_code VARCHAR(20) NOT NULL COMMENT '签署时对应的套餐',
  plan_name VARCHAR(60) NOT NULL,
  plan_price DECIMAL(10,2) NOT NULL DEFAULT 0,
  plan_unit VARCHAR(20) NOT NULL,
  agreement_no VARCHAR(60) NOT NULL,
  content MEDIUMTEXT NOT NULL COMMENT '签署时生成的协议正文 HTML 快照',
  signer_name VARCHAR(80) NOT NULL COMMENT '签署人姓名',
  signed_by BIGINT UNSIGNED NOT NULL,
  signed_at DATETIME NOT NULL,
  sign_ip VARCHAR(64) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_agreement_company (company_id),
  CONSTRAINT fk_agreement_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_agreement_user FOREIGN KEY (signed_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    log('company_agreements（服务购买协议签署记录）已就绪');
  },
};
