// 二维码删除改为软删除：删除后进入回收站（公开链接立即失效、访问统计保留），支持筛选查看与恢复。
// 幂等：列与索引按 information_schema 判断存在性，可随部署重复执行。
module.exports = {
  id: '089',
  name: 'trace-soft-delete',
  async up({ conn, log }) {
    const [columns] = await conn.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='traces'");
    const existing = new Set(columns.map((row) => row.COLUMN_NAME));
    if (!existing.has('deleted_at')) {
      await conn.query("ALTER TABLE traces ADD COLUMN deleted_at DATETIME NULL COMMENT '软删除时间；非 NULL 表示已移入回收站，公开链接立即失效，可恢复'");
    }
    if (!existing.has('deleted_by')) {
      await conn.query("ALTER TABLE traces ADD COLUMN deleted_by BIGINT UNSIGNED NULL COMMENT '执行删除的用户'");
    }
    const [indexes] = await conn.query(
      "SELECT INDEX_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='traces'");
    if (!indexes.some((row) => row.INDEX_NAME === 'idx_trace_deleted')) {
      await conn.query('ALTER TABLE traces ADD KEY idx_trace_deleted (company_id, deleted_at, created_at)');
    }
    log('traces 已支持软删除（deleted_at / deleted_by / idx_trace_deleted）');
  },
};
