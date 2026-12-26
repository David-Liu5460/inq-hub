// 企业级「安全与合规」统一配置：
// 1) 新表 company_compliance_profiles：每个企业一份安全警告 / 废旧电池管理 / 有害物质的环境与健康影响 /
//    碳足迹核算说明 / 符合性声明，只翻译一次，产品默认引用；
// 2) products.inherited_fields：产品引用企业配置的板块（数组）；
// 3) 每个企业播种一份预置配置（与示例产品模板同一份文案，译文用随代码发布的固定译文）；
// 4) 存量产品：自己没有内容的板块、仍是系统默认文案的板块（不是企业自己填的）改为引用企业配置
//    （默认使用公共配置）；已发布快照里的引用方式同步更新，不需要逐个重新发布。企业自己写过内容的板块保持不变。
// 幂等。
const path = require('node:path');
const { pathToFileURL } = require('node:url');

module.exports = {
  id: '074',
  name: 'company-compliance-profile',
  async up({ conn, log }) {
    const moduleUrl = pathToFileURL(path.resolve(__dirname, '../../src/services/companyCompliance.js')).href;
    const service = await import(moduleUrl);
    const { normalizeSectionContent, sectionHasContent } = await import(pathToFileURL(path.resolve(__dirname, '../../../shared/sectionContent.js')).href);
    const { isLegacySystemDefaultSection } = await import(pathToFileURL(path.resolve(__dirname, '../../../shared/companyCompliance.js')).href);

    const [tables] = await conn.query("SHOW TABLES LIKE 'company_compliance_profiles'");
    if (!tables.length) {
      await conn.query(`CREATE TABLE company_compliance_profiles (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  company_id BIGINT UNSIGNED NOT NULL,
  safety_warnings JSON NULL COMMENT '安全警告',
  waste_management TEXT NULL,
  environmental_impact TEXT NULL,
  carbon_footprint_note TEXT NULL,
  compliance_statement TEXT NULL,
  translations JSON NULL COMMENT '非中文译文，按语言代码组织（与产品相同结构）',
  translated_source MEDIUMTEXT NULL COMMENT '译文对应的中文源基线（{字段:中文内容}），用于只重翻改动过的板块',
  translation_status VARCHAR(16) NOT NULL DEFAULT 'idle' COMMENT '后台翻译状态：idle/pending/running/done/failed',
  translation_done SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '本轮已完成翻译的语言数',
  translation_total SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '本轮后台翻译的目标语言总数',
  translation_error VARCHAR(1000) NULL COMMENT '后台翻译警告或失败原因',
  translation_updated_at DATETIME NULL,
  lock_version INT UNSIGNED NOT NULL DEFAULT 1 COMMENT '乐观锁版本号',
  created_by BIGINT UNSIGNED NOT NULL,
  updated_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_compliance_company (company_id),
  CONSTRAINT fk_compliance_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
      log('company_compliance_profiles（企业安全与合规配置）表已创建');
    }

    const [columns] = await conn.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='products' AND COLUMN_NAME='inherited_fields'");
    if (!columns.length) {
      await conn.query("ALTER TABLE products ADD COLUMN inherited_fields JSON NULL COMMENT '引用企业「安全与合规」统一配置的板块（数组）' AFTER section_icons");
      log('products.inherited_fields 已添加');
    }

    // 每个企业一份预置配置（没有的企业才建，已改过的不动）
    const tx = { query: async (sql, params = []) => (await conn.query(sql, params))[0] };
    const [companies] = await conn.query('SELECT c.id,COALESCE(c.created_by,0) AS created_by FROM companies c LEFT JOIN company_compliance_profiles p ON p.company_id=c.id WHERE p.id IS NULL ORDER BY c.id');
    for (const company of companies) {
      await service.seedCompanyCompliance(tx.query, company.id, company.created_by);
    }
    log(`企业 ${companies.length} 个：已播种预置「安全与合规」配置`);

    // 存量产品：没有内容的板块、仍是系统默认文案的板块（不是企业自己填的）改为引用企业配置（默认使用公共配置）；
    // 企业自己写过内容的板块保持「自定义内容」。
    const columnOf = {
      safetyWarnings: 'safety_warnings', wasteManagement: 'waste_management', environmentalImpact: 'environmental_impact',
      carbonFootprintNote: 'carbon_footprint_note', complianceStatement: 'compliance_statement',
    };
    const fields = Object.keys(columnOf);
    let scanned = 0;
    let inherited = 0;
    let snapshots = 0;
    const counts = Object.fromEntries(fields.map((field) => [field, 0]));
    for (;;) {
      const [rows] = await conn.query(
        `SELECT id,published_payload,published_version_no,${fields.map((field) => columnOf[field]).join(',')} FROM products WHERE inherited_fields IS NULL ORDER BY id LIMIT 500`);
      if (!rows.length) break;
      for (const row of rows) {
        scanned += 1;
        const list = fields.filter((field) => {
          const raw = row[columnOf[field]];
          return !sectionHasContent(normalizeSectionContent(raw)) || isLegacySystemDefaultSection(field, raw);
        });
        if (list.length) {
          for (const field of list) counts[field] += 1;
          inherited += 1;
        }
        // 只调引用方式不算内容修改：保留 updated_at
        await conn.query('UPDATE products SET inherited_fields=?,updated_at=updated_at WHERE id=?', [JSON.stringify(list), row.id]);
        // 已发布产品的公开页读的是快照：快照里的引用方式同步更新，不用逐个重新发布就能生效
        const payload = typeof row.published_payload === 'string' ? JSON.parse(row.published_payload) : row.published_payload;
        if (list.length && payload?.product && typeof payload.product === 'object'
          && JSON.stringify(payload.product.inheritedFields || []) !== JSON.stringify(list)) {
          payload.product.inheritedFields = list;
          const next = JSON.stringify(payload);
          await conn.query('UPDATE products SET published_payload=? WHERE id=?', [next, row.id]);
          if (row.published_version_no) {
            await conn.query('UPDATE product_versions SET payload=? WHERE product_id=? AND version_no=?', [next, row.id, row.published_version_no]);
          }
          snapshots += 1;
        }
      }
      if (rows.length < 500) break;
    }
    log(`存量产品 ${scanned} 个：${inherited} 个产品有板块改为引用企业配置（${fields.map((field) => `${field} ${counts[field]}`).join('，')}）`);
    log(`已发布快照同步更新引用方式 ${snapshots} 个`);
    log('企业级「安全与合规」统一配置就绪');
  },
};
