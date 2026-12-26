module.exports = {
  id: '007',
  name: 'subscription-reminders',
  async up({ conn, log }) {
    await conn.query(`CREATE TABLE IF NOT EXISTS subscription_reminder_logs (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      company_id BIGINT UNSIGNED NOT NULL,
      user_id BIGINT UNSIGNED NOT NULL,
      remind_days SMALLINT NOT NULL,
      send_date DATE NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uk_subscription_reminder (company_id,user_id,remind_days,send_date),
      KEY idx_subscription_reminder_date (send_date),
      CONSTRAINT fk_subscription_reminder_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
      CONSTRAINT fk_subscription_reminder_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    log('企业套餐续期邮件提醒记录表已就绪');
  },
};
