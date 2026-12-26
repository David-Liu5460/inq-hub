// 标签与产品的关系合并为一个方向：产品引用标签（products.label_template_id）。
// 标签不再绑定「关联产品」：先把已有的绑定转成产品的引用，再删除 label_templates.product_id。
// 幂等：绑定只转换一次，列不存在时直接跳过。
module.exports = {
  id: '053',
  name: 'label-template-drop-product',
  async up({ conn, log }) {
    const [columns] = await conn.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='label_templates' AND COLUMN_NAME='product_id'");
    if (columns.length) {
      // 产品已经引用了别的标签时保留现有引用，不覆盖
      const [result] = await conn.query(
        `UPDATE label_templates t
         JOIN products p ON p.id=t.product_id AND p.company_id=t.company_id AND p.deleted_at IS NULL
         SET p.label_template_id=t.id
         WHERE t.product_id IS NOT NULL AND p.label_template_id IS NULL`);
      log(`已把 ${result.affectedRows} 个产品的引用标签按原排版关联产品补齐`);
      await conn.query('ALTER TABLE label_templates DROP COLUMN product_id');
    }
    log('label_templates.product_id 已移除（产品与标签只保留「产品引用标签」一种关系）');
  },
};
