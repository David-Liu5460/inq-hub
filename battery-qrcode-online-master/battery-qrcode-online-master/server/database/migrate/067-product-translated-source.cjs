// 产品增加 translated_source 列：记录「最后一次翻译完成时对应的中文内容」，
// 作为编辑页「只翻译改动字段」的对比基线。此前基线在打开抽屉时重建（把当前中文
// 视为已翻译），复制产品带过来的旧译文在中文被修改后永远不会重翻（英文串档的根因）。
// 幂等。
module.exports = {
  id: '067',
  name: 'product-translated-source',
  async up({ conn, log }) {
    const [columns] = await conn.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='products' AND COLUMN_NAME='translated_source'");
    if (!columns.length) {
      await conn.query("ALTER TABLE products ADD COLUMN translated_source MEDIUMTEXT NULL COMMENT '最后一次翻译完成时的中文可翻译字段（JSON）' AFTER translations");
      log('products.translated_source 已添加');
    }
    log('产品翻译基线列就绪');
  },
};
