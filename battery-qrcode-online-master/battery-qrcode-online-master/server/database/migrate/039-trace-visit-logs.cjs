// 二维码访问明细表：记录每次公开页访问的 IP 与解析出的地理地区（国家/省/市），
// 供后台「访问统计」按地区聚合展示。幂等：表已存在则跳过。
module.exports = {
  id: '039',
  name: 'trace-visit-logs',
  async up({ conn, log }) {
    const [tables] = await conn.query("SHOW TABLES LIKE 'trace_visit_logs'");
    if (tables.length) {
      log('trace_visit_logs 表已存在，跳过');
      return;
    }
    await conn.query(`CREATE TABLE IF NOT EXISTS trace_visit_logs (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      trace_id BIGINT UNSIGNED NOT NULL,
      ip_address VARCHAR(45) NOT NULL,
      country VARCHAR(64) NULL,
      region VARCHAR(64) NULL,
      city VARCHAR(64) NULL,
      user_agent VARCHAR(255) NULL,
      visited_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_visit_log_trace_time (trace_id, visited_at),
      KEY idx_visit_log_time (visited_at),
      CONSTRAINT fk_visit_log_trace FOREIGN KEY (trace_id) REFERENCES traces(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    log('trace_visit_logs 表已创建');
  },
};
