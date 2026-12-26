// 附件归属标准证书报告清单项：attachments.standard_type。
// 用于在产品附件里核对 16 项常见证书报告是否齐全；清单外的附件该列为空。幂等。
module.exports = {
  id: '054',
  name: 'attachment-standard-type',
  async up({ conn, log }) {
    const [columns] = await conn.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='attachments' AND COLUMN_NAME='standard_type'");
    if (!columns.length) {
      await conn.query("ALTER TABLE attachments ADD COLUMN standard_type VARCHAR(40) NULL COMMENT '所属标准证书报告清单项；清单外的附件为空' AFTER report_type");
    }
    log('attachments.standard_type（证书报告清单项）已就绪');
  },
};
