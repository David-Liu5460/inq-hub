// 085：签名库增加「默认签名」。企业管理员可以把一份签名设为默认，产品开启声明文件时默认选用它。
// 存量企业如果只有一份签名，顺带把它设为默认（多份的不替用户决定）。幂等：列已存在则跳过。
module.exports = {
  id: '085',
  name: 'doc-signature-default',
  async up({ conn, log }) {
    const [rows] = await conn.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='doc_signatures' AND COLUMN_NAME='is_default'");
    if (rows.length) {
      log('doc_signatures.is_default 已存在，跳过');
    } else {
      await conn.query("ALTER TABLE doc_signatures ADD COLUMN is_default TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否企业默认签名：产品开启声明文件时默认选用' AFTER signature");
      // 每个企业只有一份签名时，它就是默认签名
      await conn.query('UPDATE doc_signatures s SET is_default=1 WHERE NOT EXISTS (SELECT 1 FROM (SELECT id FROM doc_signatures x WHERE x.company_id=s.company_id AND x.id<>s.id) others)');
      log('已添加 doc_signatures.is_default，并为企业唯一的签名设置默认');
    }
  },
};
