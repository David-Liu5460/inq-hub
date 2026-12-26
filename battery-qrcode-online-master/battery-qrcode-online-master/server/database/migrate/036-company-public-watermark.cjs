// 公开档案水印：企业可选择是否为对外展示的追溯页叠加防复制水印，并自定义水印内容。
// 水印内容留空时默认取「企业中文名 + 英文名」，由服务端统一兜底，前端与预览保持一致。
module.exports = {
  id: '036',
  name: 'company-public-watermark',
  async up({ conn, log }) {
    const [enabled] = await conn.query("SHOW COLUMNS FROM companies LIKE 'watermark_enabled'");
    if (!enabled.length) {
      await conn.query("ALTER TABLE companies ADD COLUMN watermark_enabled TINYINT(1) NOT NULL DEFAULT 0 COMMENT '公开档案是否叠加防复制水印' AFTER theme_config");
      log('companies.watermark_enabled 字段已添加');
    } else {
      log('companies.watermark_enabled 已存在，跳过');
    }
    const [text] = await conn.query("SHOW COLUMNS FROM companies LIKE 'watermark_text'");
    if (!text.length) {
      await conn.query("ALTER TABLE companies ADD COLUMN watermark_text VARCHAR(190) NULL COMMENT '公开档案水印内容，留空时默认取企业中英文名称' AFTER watermark_enabled");
      log('companies.watermark_text 字段已添加');
    } else {
      log('companies.watermark_text 已存在，跳过');
    }
  },
};
