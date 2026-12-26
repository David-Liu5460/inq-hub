// 附件、标签排版、产品模板、DoC 签名删除改为软删除：保留文件与配置、公开内容立即失效，支持筛选查看与恢复。
// products / traces 已有 deleted_at（迁移 046 / 089），本迁移只处理这四张表。
// 幂等：列与索引按 information_schema 判断存在性，可随部署重复执行。
const TABLES = [
  { name: 'attachments', index: 'idx_attachment_deleted', key: '(company_id, deleted_at, created_at)' },
  { name: 'label_templates', index: 'idx_label_templates_deleted', key: '(company_id, deleted_at, updated_at)' },
  { name: 'product_templates', index: 'idx_product_template_deleted', key: '(company_id, deleted_at, updated_at)' },
  { name: 'doc_signatures', index: 'idx_doc_signature_deleted', key: '(company_id, deleted_at, updated_at)' },
];

module.exports = {
  id: '090',
  name: 'assets-soft-delete',
  async up({ conn, log }) {
    for (const table of TABLES) {
      const [columns] = await conn.query(
        'SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?',
        [table.name]);
      const existing = new Set(columns.map((row) => row.COLUMN_NAME));
      if (!existing.has('deleted_at')) {
        await conn.query(`ALTER TABLE ${table.name} ADD COLUMN deleted_at DATETIME NULL COMMENT '软删除时间；非 NULL 表示已移入回收站，可恢复'`);
      }
      if (!existing.has('deleted_by')) {
        await conn.query(`ALTER TABLE ${table.name} ADD COLUMN deleted_by BIGINT UNSIGNED NULL COMMENT '执行删除的用户'`);
      }
      const [indexes] = await conn.query(
        'SELECT INDEX_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?',
        [table.name]);
      if (!indexes.some((row) => row.INDEX_NAME === table.index)) {
        await conn.query(`ALTER TABLE ${table.name} ADD KEY ${table.index} ${table.key}`);
      }
      log(`${table.name} 已支持软删除（deleted_at / deleted_by / ${table.index}）`);
    }
  },
};
