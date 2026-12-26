// traces 增加自动维护的 updated_at，供按时间条件的增量备份/导出使用。
// 存量行回填最后已知变更时间（删除时间优先，否则创建时间），避免全部落到迁移执行时刻。
// 幂等：列与索引按 information_schema 判断存在性，可随部署重复执行。
module.exports = {
  id: '091',
  name: 'traces-updated-at',
  async up({ conn, log }) {
    const [columns] = await conn.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='traces'");
    const existing = new Set(columns.map((row) => row.COLUMN_NAME));
    if (!existing.has('updated_at')) {
      await conn.query("ALTER TABLE traces ADD COLUMN updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '最后变更时间；按时间条件的增量备份位点'");
      await conn.query('UPDATE traces SET updated_at=COALESCE(deleted_at, created_at)');
    }
    const [indexes] = await conn.query(
      "SELECT INDEX_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='traces'");
    if (!indexes.some((row) => row.INDEX_NAME === 'idx_trace_updated')) {
      await conn.query('ALTER TABLE traces ADD KEY idx_trace_updated (updated_at)');
    }
    log('traces 已支持 updated_at 自动更新时间（idx_trace_updated）');
  },
};
