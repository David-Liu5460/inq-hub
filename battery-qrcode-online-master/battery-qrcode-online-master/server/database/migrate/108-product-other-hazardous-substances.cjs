// 108：产品增加「有害物质（除铅镉汞以外）」列表字段，与 hazardous_substances 平行，
// 子结构同为 { name, formula, result }（可翻译，formula 跨语言共享）。
// 幂等：列已存在时跳过。
module.exports = {
  id: '108',
  name: 'product-other-hazardous-substances',
  async up({ conn, log }) {
    const [col] = await conn.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='products' AND COLUMN_NAME='other_hazardous_substances'");
    if (col.length) {
      log('products.other_hazardous_substances 已存在，跳过');
      return;
    }
    await conn.query("ALTER TABLE products ADD COLUMN other_hazardous_substances JSON NULL COMMENT '有害物质（除铅镉汞以外），结构同 hazardous_substances' AFTER hazardous_substances");
    log('已添加 products.other_hazardous_substances');
  },
};
