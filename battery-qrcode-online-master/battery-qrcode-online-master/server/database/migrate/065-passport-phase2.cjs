// 第二批合规功能：
// 1. 碳足迹方法学与再生料比例（products 四列）
// 2. 企业自愿公开目录开关（companies 两列）
// 3. 第三方核验留痕 product_verifications
// 4. 动态数据层（使用后档案）product_dynamic_records
// 5. 数据出境授权 data_transfer_authorizations
// 幂等：可安全重复执行。
module.exports = {
  id: '065',
  name: 'passport-phase2',
  async up({ conn, log }) {
    const productColumns = [
      ["carbon_footprint_methodology", "VARCHAR(40) NULL COMMENT '碳足迹核算方法学代码，见 shared/carbonFootprint CARBON_METHODOLOGIES'"],
      ["carbon_footprint_declaration_version", "VARCHAR(60) NULL COMMENT '碳足迹声明版本'"],
      ["carbon_footprint_declaration_date", "DATE NULL COMMENT '碳足迹声明日期'"],
      ["recycled_metals", "JSON NULL COMMENT '钴/锂/镍/铅再生料比例（质量百分比），{cobalt,lithium,nickel,lead}'"],
    ];
    for (const [column, definition] of productColumns) {
      const [rows] = await conn.query('SHOW COLUMNS FROM products LIKE ?', [column]);
      if (rows.length) { log(`products.${column} 已存在，跳过`); continue; }
      await conn.query(`ALTER TABLE products ADD COLUMN ${column} ${definition} AFTER carbon_footprint_note`);
      log(`products.${column} 已添加`);
    }

    const [companyCols] = await conn.query("SHOW COLUMNS FROM companies LIKE 'directory_listed'");
    if (!companyCols.length) {
      await conn.query(`ALTER TABLE companies
        ADD COLUMN directory_listed TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否自愿进入公开企业目录（不打分不排名）' AFTER watermark_text,
        ADD COLUMN directory_listed_at DATETIME NULL COMMENT '首次公开到目录的时间'`);
      log('companies.directory_listed 已添加');
    } else {
      log('companies.directory_listed 已存在，跳过');
    }

    await conn.query(`CREATE TABLE IF NOT EXISTS product_verifications (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      company_id BIGINT UNSIGNED NOT NULL,
      product_id BIGINT UNSIGNED NOT NULL,
      verifier_name VARCHAR(190) NOT NULL COMMENT '核验机构名称',
      verifier_type ENUM('third_party','notified_body','lab','customer') NOT NULL COMMENT '机构类型',
      report_no VARCHAR(120) NOT NULL COMMENT '核验报告编号',
      standard VARCHAR(190) NULL COMMENT '核验依据（标准/规范）',
      scope JSON NOT NULL COMMENT '核验覆盖的护照字段 key 数组',
      verified_at DATE NOT NULL COMMENT '核验日期',
      valid_until DATE NULL COMMENT '有效期至；为空表示长期有效',
      attachment_id BIGINT UNSIGNED NULL COMMENT '核验报告附件（attachments.id）',
      remark VARCHAR(500) NULL COMMENT '内部备注，不对外公开',
      revoked_at DATETIME NULL COMMENT '撤销时间；为空表示未撤销',
      created_by BIGINT UNSIGNED NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      KEY idx_verification_product (company_id, product_id, revoked_at, valid_until),
      CONSTRAINT fk_verification_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
      CONSTRAINT fk_verification_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
      CONSTRAINT fk_verification_user FOREIGN KEY (created_by) REFERENCES users(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    log('product_verifications（第三方核验留痕表）已就绪');

    await conn.query(`CREATE TABLE IF NOT EXISTS product_dynamic_records (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      company_id BIGINT UNSIGNED NOT NULL,
      product_id BIGINT UNSIGNED NOT NULL,
      serial_no VARCHAR(80) NULL COMMENT '序列号；与批次号至少一项非空',
      batch_no VARCHAR(120) NULL COMMENT '批次号',
      type ENUM('soh','cycle_count','repair','second_life','recycling','other') NOT NULL COMMENT '记录类型',
      value VARCHAR(120) NULL COMMENT '数值或简短值；SoH 为百分比、循环次数为整数',
      content TEXT NULL COMMENT '文字说明（维修、梯次、回收去向等）',
      occurred_at DATETIME NOT NULL COMMENT '发生时间',
      source ENUM('manual','api','import') NOT NULL DEFAULT 'manual' COMMENT '录入通道',
      status ENUM('active','void') NOT NULL DEFAULT 'active' COMMENT 'active 有效 / void 作废（作废不物理删除）',
      created_by BIGINT UNSIGNED NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      KEY idx_dynamic_product (company_id, product_id, status, occurred_at),
      KEY idx_dynamic_serial (company_id, product_id, serial_no, status),
      CONSTRAINT fk_dynamic_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
      CONSTRAINT fk_dynamic_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
      CONSTRAINT fk_dynamic_user FOREIGN KEY (created_by) REFERENCES users(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    log('product_dynamic_records（动态数据层）已就绪');

    await conn.query(`CREATE TABLE IF NOT EXISTS data_transfer_authorizations (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      company_id BIGINT UNSIGNED NOT NULL,
      purpose VARCHAR(190) NOT NULL COMMENT '授权目的',
      recipient VARCHAR(190) NOT NULL COMMENT '数据接收方',
      recipient_region VARCHAR(80) NULL COMMENT '接收方所在国家/地区',
      legal_basis VARCHAR(190) NOT NULL COMMENT '法律依据（合同、单独同意等）',
      fields JSON NOT NULL COMMENT '允许追加出境的护照字段 key 数组（不含 restricted）',
      expires_at DATE NULL COMMENT '有效期至；为空表示长期有效',
      remark VARCHAR(500) NULL,
      revoked_at DATETIME NULL COMMENT '撤销时间；为空表示未撤销',
      created_by BIGINT UNSIGNED NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      KEY idx_transfer_company (company_id, revoked_at, expires_at),
      CONSTRAINT fk_transfer_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
      CONSTRAINT fk_transfer_user FOREIGN KEY (created_by) REFERENCES users(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    log('data_transfer_authorizations（数据出境授权表）已就绪');
  },
};
