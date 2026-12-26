// 一池一码号段管理：companies.national_code（国家溯源平台企业编码）+ product_serial_ranges。
// 明码结构 = 电池类型 + 企业号(国家溯源平台编码) + 批次号 + 流水号；号段按批次登记，不逐节存。
// 幂等：可安全重复执行。
module.exports = {
  id: '064',
  name: 'serial-ranges',
  async up({ conn, log }) {
    const [companyCols] = await conn.query("SHOW COLUMNS FROM companies LIKE 'national_code'");
    if (!companyCols.length) {
      await conn.query(`ALTER TABLE companies
        ADD COLUMN national_code VARCHAR(80) NULL COMMENT '国家溯源平台企业编码（一池一码中的企业号）' AFTER credit_code`);
      log('companies.national_code 已添加');
    } else {
      log('companies.national_code 已存在，跳过');
    }

    await conn.query(`CREATE TABLE IF NOT EXISTS product_serial_ranges (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,
  battery_type VARCHAR(8) NOT NULL COMMENT '电池类型码，见 shared/batteryCode BATTERY_TYPE_CODES',
  batch_no VARCHAR(120) NOT NULL COMMENT '批次号（明码第三段）',
  prefix VARCHAR(40) NOT NULL DEFAULT '' COMMENT '流水号前缀，空串表示无前缀',
  start_no VARCHAR(40) NOT NULL COMMENT '起始流水号（保留前导零的原样字符串）',
  end_no VARCHAR(40) NOT NULL COMMENT '结束流水号（含端点）',
  start_num BIGINT UNSIGNED NOT NULL COMMENT '起始流水号数值，用于区间比较',
  end_num BIGINT UNSIGNED NOT NULL COMMENT '结束流水号数值，用于区间比较',
  status ENUM('active','void') NOT NULL DEFAULT 'active' COMMENT '号段状态：active 有效 / void 作废（作废不物理删除）',
  created_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_range_company_product (company_id, product_id),
  KEY idx_range_lookup (company_id, product_id, batch_no, start_num, end_num),
  CONSTRAINT fk_serial_range_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_serial_range_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  CONSTRAINT fk_serial_range_user FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    log('product_serial_ranges（批次流水号号段表）已就绪');

    await conn.query(`CREATE TABLE IF NOT EXISTS enterprise_lookup_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NULL COMMENT '被查询的企业；未命中时为 NULL',
  lookup_type VARCHAR(16) NOT NULL COMMENT 'national / credit',
  lookup_value_hash CHAR(64) NOT NULL COMMENT '查询值哈希，不存原文，避免日志泄露完整编码',
  hit TINYINT(1) NOT NULL DEFAULT 0,
  ip_address VARCHAR(45) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_lookup_log_time (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    log('enterprise_lookup_logs（企业编码查询审计表）已就绪');
  },
};
