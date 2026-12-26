async function addColumn(conn) {
  const [rows] = await conn.query(
    'SELECT COUNT(*) AS total FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?',
    ['companies', 'lead_recipient_id']);
  if (rows[0].total) return;
  await conn.query("ALTER TABLE companies ADD COLUMN lead_recipient_id BIGINT UNSIGNED NULL COMMENT '公开页线索接收账号' AFTER logo_url");
}

module.exports = {
  id: '003',
  name: 'consultation-leads',
  async up({ conn, log }) {
    await addColumn(conn);
    const [indexes] = await conn.query(
      'SELECT COUNT(*) AS total FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND INDEX_NAME=?',
      ['companies', 'idx_company_lead_recipient']);
    if (!indexes[0].total) await conn.query('ALTER TABLE companies ADD KEY idx_company_lead_recipient (lead_recipient_id)');
    const [constraints] = await conn.query(
      'SELECT COUNT(*) AS total FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME=? AND CONSTRAINT_NAME=?',
      ['companies', 'fk_company_lead_recipient']);
    if (!constraints[0].total) {
      await conn.query('ALTER TABLE companies ADD CONSTRAINT fk_company_lead_recipient FOREIGN KEY (lead_recipient_id) REFERENCES users(id) ON DELETE SET NULL');
    }
    await conn.query(`CREATE TABLE IF NOT EXISTS consultation_leads (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      company_id BIGINT UNSIGNED NOT NULL,
      product_id BIGINT UNSIGNED NOT NULL,
      trace_id BIGINT UNSIGNED NOT NULL,
      name VARCHAR(80) NOT NULL COMMENT '联系人姓名',
      email VARCHAR(190) NOT NULL COMMENT '联系人邮箱',
      phone VARCHAR(80) NULL,
      company_name VARCHAR(190) NULL COMMENT '联系人企业',
      message TEXT NULL COMMENT '咨询内容',
      recipient_email VARCHAR(190) NOT NULL COMMENT '提交时接收账号邮箱',
      email_sent_at DATETIME NULL COMMENT '通知邮件发送时间',
      ip_address VARCHAR(45) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      KEY idx_lead_company_created (company_id, created_at),
      KEY idx_lead_product (product_id),
      CONSTRAINT fk_lead_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
      CONSTRAINT fk_lead_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
      CONSTRAINT fk_lead_trace FOREIGN KEY (trace_id) REFERENCES traces(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    log('线索接收账号与咨询线索表已就绪');
  },
};
