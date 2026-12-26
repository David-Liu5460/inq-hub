module.exports = {
  id: '009',
  name: 'system-leads',
  async up({ conn, log }) {
    await conn.query(`
      CREATE TABLE IF NOT EXISTS system_leads (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        source VARCHAR(20) NOT NULL DEFAULT 'contact' COMMENT 'contact=官网咨询 demo=示例档案',
        company_name VARCHAR(190) NULL COMMENT '公司 / 联系人企业',
        contact_name VARCHAR(80) NULL COMMENT '联系人姓名',
        contact VARCHAR(190) NOT NULL COMMENT '电话或邮箱',
        phone VARCHAR(80) NULL COMMENT '电话（Demo 线索）',
        plan_code VARCHAR(30) NULL COMMENT '意向方案',
        payment_method VARCHAR(20) NULL COMMENT '开通方式',
        message TEXT NULL COMMENT '需求说明',
        email_sent_at DATETIME NULL COMMENT '通知邮件发送时间',
        ip_address VARCHAR(45) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        KEY idx_system_leads_created (created_at),
        KEY idx_system_leads_source (source, created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    log('系统线索表已就绪');
  },
};
