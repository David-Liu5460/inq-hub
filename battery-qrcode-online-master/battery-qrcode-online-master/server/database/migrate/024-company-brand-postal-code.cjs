module.exports = {
  id: '024',
  name: 'company-brand-postal-code',
  async up({ conn, log }) {
    const [brand] = await conn.query("SHOW COLUMNS FROM companies LIKE 'brand'");
    if (!brand.length) {
      await conn.query("ALTER TABLE companies ADD COLUMN brand VARCHAR(190) NULL COMMENT '企业品牌（公开档案制造商板块展示）' AFTER name_en");
      log('companies.brand 字段已添加');
    }
    const [postal] = await conn.query("SHOW COLUMNS FROM companies LIKE 'postal_code'");
    if (!postal.length) {
      await conn.query("ALTER TABLE companies ADD COLUMN postal_code VARCHAR(20) NULL COMMENT '企业邮编（公开档案制造商板块展示）' AFTER address_en");
      log('companies.postal_code 字段已添加');
    }
  },
};
