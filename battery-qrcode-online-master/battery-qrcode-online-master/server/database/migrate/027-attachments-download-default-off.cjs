module.exports = {
  id: '027',
  name: 'attachments-download-default-off',
  async up({ conn, log }) {
    // 附件默认不允许下载：列默认值改为 0（存量数据保持原值）
    const [cols] = await conn.query("SHOW COLUMNS FROM attachments LIKE 'downloadable'");
    if (!cols.length) return;
    const current = cols[0].Default;
    if (String(current) === '0') return;
    await conn.query("ALTER TABLE attachments MODIFY downloadable TINYINT(1) NOT NULL DEFAULT 0 COMMENT '公开页是否允许下载（0 仅可在线预览，默认不可下载）'");
    log('attachments.downloadable 列默认值改为 0（默认不允许下载）');
  },
};
