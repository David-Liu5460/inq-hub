// 105：企业资料增加「有害物质标题显示（除镉铅汞外）」开关，控制公开档案有害物质板块标题的括号说明是否显示。
// 默认开启（值为 1），保持历史公开页行为不变；企业资料里关闭后该企业所有产品公开页只显示「有害物质」。
// 幂等：列已存在时跳过。
module.exports = {
  id: '105',
  name: 'company-hazard-exclusion',
  async up({ conn, log }) {
    const [col] = await conn.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='companies' AND COLUMN_NAME='hazard_exclusion_note'");
    if (col.length) {
      log('companies.hazard_exclusion_note 已存在，跳过');
      return;
    }
    await conn.query("ALTER TABLE companies ADD COLUMN hazard_exclusion_note TINYINT(1) NOT NULL DEFAULT 1 COMMENT '公开档案有害物质标题是否显示（除镉铅汞外）说明，默认显示' AFTER watermark_text");
    log('已添加 companies.hazard_exclusion_note');
  },
};
