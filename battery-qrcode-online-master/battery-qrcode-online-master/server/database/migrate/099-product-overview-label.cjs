// 099：标签的「展示在信息总览」改为产品级设置。
// 调整前：每张二维码各自关联标签（traces.label_template_id），标签上另有 show_in_overview 开关。
// 调整后：标签管理只保存版式；产品在编辑页选择一个版式，用于公开档案「信息总览」（products.label_template_id）；
// 打印标签改为在二维码列表里临时选版式打印，不再保存二维码与标签的关联。
// 数据平移：产品下有二维码关联着「已开启展示」的标签时，按最近一张这样的二维码，把标签记到产品上，公开页保持原有展示不变。
// 幂等：列 / 索引 / 外键已处理过的跳过；traces.label_template_id 已删除时不再平移。
module.exports = {
  id: '099',
  name: 'product-overview-label',
  async up({ conn, log }) {
    const column = async (table, name) => {
      const [rows] = await conn.query(
        "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?", [table, name]);
      return rows.length > 0;
    };

    // 1. 产品上记录「信息总览」展示的标签版式
    if (!(await column('products', 'label_template_id'))) {
      await conn.query("ALTER TABLE products ADD COLUMN label_template_id BIGINT UNSIGNED NULL COMMENT '公开档案「信息总览」里展示的标签版式（label_templates.id）；NULL 表示不展示；仅后台可见' AFTER overview");
      log('已添加 products.label_template_id');
    }
    const [indexes] = await conn.query(
      "SELECT INDEX_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='products' AND INDEX_NAME='idx_product_label_template'");
    if (!indexes.length) await conn.query('ALTER TABLE products ADD KEY idx_product_label_template (label_template_id)');
    const [foreignKeys] = await conn.query(
      "SELECT CONSTRAINT_NAME FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='products' AND CONSTRAINT_NAME='fk_product_label_template'");
    if (!foreignKeys.length) {
      await conn.query('ALTER TABLE products ADD CONSTRAINT fk_product_label_template FOREIGN KEY (label_template_id) REFERENCES label_templates(id) ON DELETE SET NULL');
    }

    // 2. 平移旧的二维码关联：每个产品取最近一张关联着「可展示」标签的二维码
    if (await column('traces', 'label_template_id')) {
      // 极早期的库可能没有 show_in_overview（迁移 055 之前），这时所有已关联的标签都视为可展示
      const [templateColumns] = await conn.query(
        "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='label_templates' AND COLUMN_NAME='show_in_overview'");
      const visible = templateColumns.length ? ' AND tpl.show_in_overview=1' : '';
      const [result] = await conn.query(
        `UPDATE products p
         JOIN (
           SELECT t.product_id, SUBSTRING_INDEX(GROUP_CONCAT(t.label_template_id ORDER BY t.id DESC), ',', 1) AS label_id
           FROM traces t JOIN label_templates tpl ON tpl.id=t.label_template_id AND tpl.deleted_at IS NULL${visible}
           WHERE t.label_template_id IS NOT NULL
           GROUP BY t.product_id
         ) latest ON latest.product_id=p.id
         JOIN label_templates lt ON lt.id=latest.label_id AND lt.company_id=p.company_id
         SET p.label_template_id=latest.label_id
         WHERE p.label_template_id IS NULL`);
      log(`已把 ${result.affectedRows} 个产品按原二维码关联的标签补上「信息总览」标签`);

      // 3. 二维码不再保存标签关联：必须先删外键，再删索引与列
      const [traceForeignKeys] = await conn.query(
        "SELECT CONSTRAINT_NAME FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='traces' AND CONSTRAINT_NAME='fk_trace_label_template'");
      if (traceForeignKeys.length) await conn.query('ALTER TABLE traces DROP FOREIGN KEY fk_trace_label_template');
      const [traceIndexes] = await conn.query(
        "SELECT INDEX_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='traces' AND INDEX_NAME='idx_trace_label_template'");
      if (traceIndexes.length) await conn.query('ALTER TABLE traces DROP INDEX idx_trace_label_template');
      await conn.query('ALTER TABLE traces DROP COLUMN label_template_id');
      log('traces.label_template_id（二维码关联标签）已移除');
    }

    // 4. 是否展示改由产品决定，版式上的开关不再需要
    if (await column('label_templates', 'show_in_overview')) {
      await conn.query('ALTER TABLE label_templates DROP COLUMN show_in_overview');
      log('label_templates.show_in_overview（版式级展示开关）已移除');
    }
    log('信息总览标签已改为产品级设置（products.label_template_id）');
  },
};
