// 产品删除改为软删除：保留产品、子产品、附件、二维码与访问统计，支持在列表回收站中恢复。
// 幂等：列与索引按 information_schema 判断存在性，可随部署重复执行。
module.exports = {
  id: '046',
  name: 'product-soft-delete',
  async up({ conn, log }) {
    const [columns] = await conn.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='products'");
    const existing = new Set(columns.map((row) => row.COLUMN_NAME));
    if (!existing.has('deleted_at')) {
      await conn.query("ALTER TABLE products ADD COLUMN deleted_at DATETIME NULL COMMENT '软删除时间；非 NULL 表示已在回收站，可恢复'");
    }
    if (!existing.has('deleted_by')) {
      await conn.query("ALTER TABLE products ADD COLUMN deleted_by BIGINT UNSIGNED NULL COMMENT '执行删除的用户'");
    }
    const [indexes] = await conn.query(
      "SELECT INDEX_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='products'");
    if (!indexes.some((row) => row.INDEX_NAME === 'idx_product_deleted')) {
      await conn.query('ALTER TABLE products ADD KEY idx_product_deleted (company_id, deleted_at, updated_at)');
    }
    log('products 已支持软删除（deleted_at / deleted_by / idx_product_deleted）');
  },
};
