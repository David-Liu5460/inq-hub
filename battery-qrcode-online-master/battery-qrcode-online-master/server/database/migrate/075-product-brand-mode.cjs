// 075：产品级品牌显示设置
// products.brand_mode：company 沿用企业品牌（默认）/ custom 本产品自定义品牌 / hidden 不显示；
// products.brand_custom：自定义品牌名称（仅 custom 时有值）。
// 幂等：列已存在则跳过。公开页读取时实时应用，不需要重新发布产品。
module.exports = {
  id: '075',
  name: 'product-brand-mode',
  async up({ conn, log }) {
    const [rows] = await conn.query("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='products' AND COLUMN_NAME IN ('brand_mode','brand_custom')");
    const existing = new Set(rows.map((row) => row.COLUMN_NAME));
    if (!existing.has('brand_mode')) {
      await conn.query("ALTER TABLE products ADD COLUMN brand_mode ENUM('company','custom','hidden') NOT NULL DEFAULT 'company' COMMENT '品牌显示方式：company 沿用企业品牌 / custom 本产品自定义品牌 / hidden 不显示' AFTER section_icons");
      log('已添加 products.brand_mode');
    }
    if (!existing.has('brand_custom')) {
      await conn.query("ALTER TABLE products ADD COLUMN brand_custom VARCHAR(60) NULL COMMENT '自定义品牌名称，仅 brand_mode=custom 时使用' AFTER brand_mode");
      log('已添加 products.brand_custom');
    }
  },
};
