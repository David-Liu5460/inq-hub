module.exports = {
  id: '025',
  name: 'attachments-type-downloadable',
  async up({ conn, log }) {
    const [typeCol] = await conn.query("SHOW COLUMNS FROM attachments LIKE 'report_type'");
    if (typeCol.length && typeCol[0].Type !== 'varchar(20)') {
      await conn.query("ALTER TABLE attachments MODIFY report_type VARCHAR(20) NULL COMMENT '附件类型：report 检测报告 / certificate 证书'");
      log('attachments.report_type 收敛为两值枚举');
    }
    // 存量细分类型归一：证书类归为 certificate，其余归为 report
    const [rows] = await conn.query("SELECT id,report_type FROM attachments WHERE report_type IS NOT NULL AND report_type NOT IN ('report','certificate')");
    for (const row of rows) {
      const isCertificate = /证书|认证|符合性|声明/i.test(row.report_type);
      await conn.query('UPDATE attachments SET report_type=? WHERE id=?', [isCertificate ? 'certificate' : 'report', row.id]);
    }
    if (rows.length) log(`已归一 ${rows.length} 条历史附件类型`);

    const [dl] = await conn.query("SHOW COLUMNS FROM attachments LIKE 'downloadable'");
    if (!dl.length) {
      await conn.query("ALTER TABLE attachments ADD COLUMN downloadable TINYINT(1) NOT NULL DEFAULT 1 COMMENT '公开页是否允许下载（0 仅可在线预览）' AFTER valid_until");
      log('attachments.downloadable 字段已添加');
    }
  },
};
