// 100：企业可以上传透明底的电子章，DoC 符合性声明文件落款处自动盖章（全企业共用一个章）。
// 调整前：声明文件只有签名。调整后：companies.doc_stamp 保存电子章 PNG data URL，为空表示不盖章。
// 幂等：列已存在时跳过。
module.exports = {
  id: '100',
  name: 'doc-company-stamp',
  async up({ conn, log }) {
    const [rows] = await conn.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='companies' AND COLUMN_NAME='doc_stamp'");
    if (rows.length) {
      log('companies.doc_stamp 已存在，跳过');
      return;
    }
    await conn.query("ALTER TABLE companies ADD COLUMN doc_stamp MEDIUMTEXT NULL COMMENT 'DoC 声明文件盖章：透明底电子章 PNG data URL，盖在声明文件落款的签名旁；NULL 表示不盖章' AFTER eu_rep_email");
    log('已添加 companies.doc_stamp');
  },
};
