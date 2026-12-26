// 107：企业资料增加「公开档案模块顺序」配置（JSON 数组），控制公开页各模块展示顺序。
// 为空时按默认顺序展示，保持历史公开页行为不变；企业级配置作用于全部已发布产品，实时生效。
// 幂等：列已存在时跳过。
module.exports = {
  id: '107',
  name: 'company-section-order',
  async up({ conn, log }) {
    const [col] = await conn.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='companies' AND COLUMN_NAME='section_order'");
    if (col.length) {
      log('companies.section_order 已存在，跳过');
      return;
    }
    await conn.query("ALTER TABLE companies ADD COLUMN section_order JSON NULL COMMENT '公开档案模块展示顺序（JSON 数组，元素为模块 key；为空时按默认顺序）' AFTER theme_config");
    log('已添加 companies.section_order');
  },
};
