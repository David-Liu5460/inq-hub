// 076：套餐共享组（多家公司共用一份付费套餐，系统管理员配置，公司数不设上限，其中一家为主公司）。
// 注：上线时曾限制每组最多 3 家，2026-12-05 放开，表结构无需变更。
// 1) 新表 company_plan_groups（primary_company_id 主公司）；
// 2) companies.plan_group_id 指向共享组，NULL 表示独立套餐。
// 幂等：表 / 列 / 外键已存在则跳过。套餐字段仍在各公司行上，改主公司套餐时由服务层同步。
module.exports = {
  id: '076',
  name: 'company-plan-groups',
  async up({ conn, log }) {
    await conn.query(`CREATE TABLE IF NOT EXISTS company_plan_groups (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      primary_company_id BIGINT UNSIGNED NOT NULL COMMENT '主公司：改套餐 / 续期 / 凭证审核通过时自动同步到组内其它公司',
      created_by BIGINT UNSIGNED NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    const [columns] = await conn.query("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='companies' AND COLUMN_NAME='plan_group_id'");
    if (!columns.length) {
      await conn.query("ALTER TABLE companies ADD COLUMN plan_group_id BIGINT UNSIGNED NULL COMMENT '所属套餐共享组，NULL 表示独立套餐' AFTER premium_expires_at");
      log('已添加 companies.plan_group_id');
    }
    const [keys] = await conn.query("SELECT COUNT(*) AS total FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='companies' AND INDEX_NAME='idx_company_plan_group'");
    if (!Number(keys[0].total)) {
      await conn.query('ALTER TABLE companies ADD INDEX idx_company_plan_group (plan_group_id)');
      log('已添加索引 idx_company_plan_group');
    }
    const [fks] = await conn.query("SELECT COUNT(*) AS total FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='companies' AND CONSTRAINT_NAME='fk_company_plan_group'");
    if (!Number(fks[0].total)) {
      await conn.query('ALTER TABLE companies ADD CONSTRAINT fk_company_plan_group FOREIGN KEY (plan_group_id) REFERENCES company_plan_groups(id) ON DELETE SET NULL');
      log('已添加外键 fk_company_plan_group');
    }
  },
};
