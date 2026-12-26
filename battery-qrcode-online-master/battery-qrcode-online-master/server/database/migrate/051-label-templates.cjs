// 标签排版：企业自定义的打印标签版式（尺寸单位 mm，elements 为画布元素 JSON）。
module.exports = {
  id: '051',
  name: 'label-templates',
  async up({ conn, log }) {
    const [rows] = await conn.query(
      'SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?', ['label_templates']);
    if (!rows.length) {
      await conn.query(`CREATE TABLE label_templates (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(120) NOT NULL,
  product_id BIGINT UNSIGNED NULL COMMENT '关联产品，用于填充占位符和选择追溯码',
  width_mm DECIMAL(6,2) NOT NULL DEFAULT 60,
  height_mm DECIMAL(6,2) NOT NULL DEFAULT 35,
  elements JSON NOT NULL COMMENT '画布元素列表，坐标单位 px（96dpi）',
  created_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_label_templates_company (company_id),
  CONSTRAINT fk_label_templates_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  CONSTRAINT fk_label_templates_user FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    }
    log('label_templates 表已就绪');
  },
};
