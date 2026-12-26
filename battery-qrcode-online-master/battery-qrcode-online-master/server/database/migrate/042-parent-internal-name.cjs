// 子产品功能上线前创建的顶层产品没有「对内命名」，主产品列表与二维码列表无法与子产品区分。
// 统一回填为「主产品」；只处理仍为空的主产品，不覆盖人工填写的命名（可重复执行）。
module.exports = {
  id: '042',
  name: 'parent-internal-name',
  async up({ conn, log }) {
    const [columns] = await conn.query('SHOW COLUMNS FROM products');
    const has = (name) => columns.some((column) => column.Field === name);
    if (!has('parent_product_id') || !has('internal_name')) {
      log('products 缺少 parent_product_id/internal_name（041 未生效），跳过回填');
      return;
    }
    const [result] = await conn.query(
      `UPDATE products SET internal_name = ?
       WHERE parent_product_id IS NULL
         AND (internal_name IS NULL OR TRIM(internal_name) = '')`,
      ['主产品']);
    log(result.affectedRows
      ? `已为 ${result.affectedRows} 个未命名主产品回填对内命名「主产品」`
      : '未发现未命名的主产品，无需处理');
  },
};
