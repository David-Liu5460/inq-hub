// 付费凭证表 payment_proofs：企业上传付款截图，系统管理员审核；通过后自动开通或续费所选套餐。幂等。
module.exports = {
  id: '070',
  name: 'payment-proofs',
  async up({ conn, log }) {
    const [tables] = await conn.query("SHOW TABLES LIKE 'payment_proofs'");
    if (tables.length) { log('payment_proofs 表已就绪'); return; }
    await conn.query(`CREATE TABLE payment_proofs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  submitted_by BIGINT UNSIGNED NOT NULL,
  plan_code VARCHAR(20) NOT NULL COMMENT '购买的套餐',
  plan_name VARCHAR(60) NOT NULL,
  amount DECIMAL(10,2) NOT NULL COMMENT '实付金额（元），由管理员人工核对',
  screenshots JSON NOT NULL COMMENT '付费截图地址数组（1~3 张）',
  note VARCHAR(500) NULL COMMENT '企业提交时的备注',
  status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  review_remark VARCHAR(500) NULL COMMENT '审核意见（驳回原因 / 通过说明）',
  reviewed_by BIGINT UNSIGNED NULL,
  reviewed_at DATETIME NULL,
  plan_expires_at DATETIME NULL COMMENT '审核通过后生效的服务到期时间',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_payment_proof_company (company_id, id),
  KEY idx_payment_proof_status (status, id),
  CONSTRAINT fk_payment_proof_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_payment_proof_user FOREIGN KEY (submitted_by) REFERENCES users(id),
  CONSTRAINT fk_payment_proof_reviewer FOREIGN KEY (reviewed_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    log('payment_proofs（付费凭证）表已创建');
  },
};
