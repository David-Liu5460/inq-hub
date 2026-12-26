// 042 早期版本把未命名主产品回填为「父产品」，现统一改为「主产品」。
// 已执行过 042 的库不会重跑该迁移，故用 043 纠正存量值，并把「主产品」设为列默认值。
module.exports = {
  id: '043',
  name: 'parent-internal-name-default',
  async up({ conn, log }) {
    const [columns] = await conn.query('SHOW COLUMNS FROM products');
    const has = (name) => columns.some((column) => column.Field === name);
    if (!has('parent_product_id') || !has('internal_name')) {
      log('products 缺少 parent_product_id/internal_name（041 未生效），跳过');
      return;
    }
    const [renamed] = await conn.query(
      `UPDATE products SET internal_name='主产品'
       WHERE parent_product_id IS NULL AND internal_name='父产品'`);
    const [defaults] = await conn.query(`SELECT COLUMN_DEFAULT FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='products' AND COLUMN_NAME='internal_name'`);
    const current = String(defaults[0]?.COLUMN_DEFAULT ?? '').replace(/^'|'$/g, '');
    if (current !== '主产品') {
      await conn.query("ALTER TABLE products ALTER COLUMN internal_name SET DEFAULT '主产品'");
      log('products.internal_name 默认值已设为「主产品」');
    }
    log(renamed.affectedRows
      ? `已将 ${renamed.affectedRows} 个主产品的旧默认名「父产品」改为「主产品」`
      : '未发现使用旧默认名「父产品」的主产品');
  },
};
