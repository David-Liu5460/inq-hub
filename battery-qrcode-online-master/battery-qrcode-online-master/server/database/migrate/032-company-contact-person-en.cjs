module.exports = {
  id: '032',
  name: 'company-contact-person-en',
  async up({ conn, log }) {
    // 公开制造商联系人英文名：英文语种在公开档案优先展示，未填写时回退中文联系人
    const [cols] = await conn.query("SHOW COLUMNS FROM companies LIKE 'contact_person_en'");
    if (!cols.length) {
      await conn.query("ALTER TABLE companies ADD COLUMN contact_person_en VARCHAR(80) NULL COMMENT '公开制造商联系人（英文）' AFTER contact_person");
      log('companies.contact_person_en 字段已添加');
    }
  },
};
