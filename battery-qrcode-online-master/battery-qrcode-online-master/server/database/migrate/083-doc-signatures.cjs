// 083：在线 DoC 符合性声明（按当前数据实时生成）的前置能力。
// - companies 增加欧盟授权代表（名称/地址/联系人/电话/邮箱）
// - products 增加 doc_enabled 开关与 doc_signature_id（企业签名库里选用的签名）
// - company_compliance_profiles 增加 DoC 统一条款（与「安全与合规」共用一行配置和译文列）
// - 新建 doc_signatures：企业签名库，签名一次多个产品复用
// - 存量企业的 DoC 条款补齐：中文预置文案 + 24 种语言的固定默认译文（只补空缺，不覆盖已有译文）
// 幂等：逐列查 information_schema，表用 CREATE TABLE IF NOT EXISTS。
const path = require('node:path');
const { pathToFileURL } = require('node:url');

module.exports = {
  id: '083',
  name: 'doc-signatures',
  async up({ conn, log }) {
    const addColumn = async (table, column, definition) => {
      const [rows] = await conn.query(
        'SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?',
        [table, column]);
      if (rows.length) { log(`${table}.${column} 已存在，跳过`); return; }
      await conn.query(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
      log(`已添加 ${table}.${column}`);
    };
    await addColumn('companies', 'eu_rep_name', "VARCHAR(190) NULL COMMENT '欧盟授权代表名称（DoC 符合性声明用）' AFTER contact_person_en");
    await addColumn('companies', 'eu_rep_address', "TEXT NULL COMMENT '欧盟授权代表地址' AFTER eu_rep_name");
    await addColumn('companies', 'eu_rep_contact', "VARCHAR(80) NULL COMMENT '欧盟授权代表联系人' AFTER eu_rep_address");
    await addColumn('companies', 'eu_rep_phone', "VARCHAR(80) NULL COMMENT '欧盟授权代表电话' AFTER eu_rep_contact");
    await addColumn('companies', 'eu_rep_email', "VARCHAR(190) NULL COMMENT '欧盟授权代表邮箱' AFTER eu_rep_phone");
    await addColumn('products', 'doc_enabled', "TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否开启在线生成 DoC 符合性声明文件' AFTER compliance_statement");
    await addColumn('products', 'doc_signature_id', "BIGINT UNSIGNED NULL COMMENT '声明文件使用的签名（企业签名库 doc_signatures.id）' AFTER doc_enabled");
    await addColumn('company_compliance_profiles', 'doc_responsibility', "TEXT NULL COMMENT 'DoC 统一条款：声明责任' AFTER compliance_statement");
    await addColumn('company_compliance_profiles', 'doc_regulations', "TEXT NULL COMMENT 'DoC 统一条款：适用法规' AFTER doc_responsibility");
    await addColumn('company_compliance_profiles', 'doc_standards', "TEXT NULL COMMENT 'DoC 统一条款：引用标准' AFTER doc_regulations");
    await addColumn('company_compliance_profiles', 'doc_notified_body', "TEXT NULL COMMENT 'DoC 统一条款：公告机构' AFTER doc_standards");
    await conn.query(`CREATE TABLE IF NOT EXISTS doc_signatures (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      company_id BIGINT UNSIGNED NOT NULL,
      name VARCHAR(80) NOT NULL COMMENT '签署人姓名',
      title VARCHAR(120) NULL COMMENT '签署人职务',
      place VARCHAR(190) NULL COMMENT '签署地点',
      signature MEDIUMTEXT NOT NULL COMMENT '手写签名 PNG data URL',
      signed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '签署日期（写入声明文件的日期）',
      created_by BIGINT UNSIGNED NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      KEY idx_doc_signature_company (company_id),
      CONSTRAINT fk_doc_signature_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    log('doc_signatures 表已就绪');
    await addColumn('doc_signatures', 'name_en', "VARCHAR(80) NULL COMMENT '签署人姓名（拼音/英文），非中文声明文件使用' AFTER name");
    await addColumn('doc_signatures', 'translations', "JSON NULL COMMENT '职务、地点的各语言译文（添加签名时自动翻译）' AFTER signature");
    // 存量企业的配置行补上预置条款，否则新建企业有默认文案、老企业却是空白
    const [filled] = await conn.query(
      "UPDATE company_compliance_profiles SET doc_responsibility=?,doc_regulations=?,doc_standards=?,doc_notified_body=? WHERE doc_responsibility IS NULL",
      ['本符合性声明由制造商承担全部责任。',
        'Regulation (EU) 2023/1542（欧盟电池与废电池法规，OJ L 191, 28.7.2023, p. 1），特别是第 6—10、12、13、14 条及附件 IX；Directive 2011/65/EU（RoHS），经 Directive (EU) 2015/863 修订。',
        'IEC 62133-2；UN 38.3（联合国《试验和标准手册》第 38.3 节）。',
        '不适用（附件 VIII 模块 A：内部生产控制）。']);
    log(`已为 ${filled.affectedRows} 行存量配置补齐 DoC 默认条款`);

    // 固定默认译文：只给该企业已有译文的语言补 DoC 条款，已有的译文（可能人工改过）不覆盖
    const { DOC_COLUMN_OF, DOC_FIELDS } = await import(pathToFileURL(path.resolve(__dirname, '../../../shared/docConfig.js')).href);
    const { mergeDocTranslationDefaults } = await import(pathToFileURL(path.resolve(__dirname, '../../../shared/docConfigTranslations.js')).href);
    // mysql2 默认把 JSON 列解析成对象返回；只有拿到的还是字符串时才需要解析
    const parse = (value) => {
      if (value == null) return null;
      if (typeof value !== 'string') return value;
      try { return JSON.parse(value); } catch { return null; }
    };
    const [rows] = await conn.query('SELECT company_id,translations,translated_source,doc_responsibility,doc_regulations,doc_standards,doc_notified_body FROM company_compliance_profiles');
    let translatedRows = 0;
    let baselineRows = 0;
    for (const row of rows) {
      const translations = parse(row.translations) || {};
      const merged = mergeDocTranslationDefaults(translations, Object.keys(translations));
      if (JSON.stringify(merged) !== JSON.stringify(translations)) {
        await conn.query('UPDATE company_compliance_profiles SET translations=? WHERE company_id=?', [JSON.stringify(merged), row.company_id]);
        translatedRows += 1;
      }
      // 翻译基线里记下 DoC 条款：否则下次保存会把这些条款当成「有改动」而触发机翻，覆盖默认译文
      const source = parse(row.translated_source);
      if (source && DOC_FIELDS.some((field) => source[field] === undefined)) {
        for (const field of DOC_FIELDS) {
          if (source[field] === undefined) source[field] = row[DOC_COLUMN_OF[field]] ?? '';
        }
        await conn.query('UPDATE company_compliance_profiles SET translated_source=? WHERE company_id=?', [JSON.stringify(source), row.company_id]);
        baselineRows += 1;
      }
    }
    log(`已为 ${translatedRows} 行存量配置补齐 DoC 默认译文，${baselineRows} 行补齐翻译基线`);
  },
};
