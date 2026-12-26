// 标签「展示在信息总览」开关：label_templates.show_in_overview。
// 打开后，引用该标签的产品在公开档案的「信息总览」里显示按该产品信息渲染的标签。幂等。
module.exports = {
  id: '055',
  name: 'label-show-in-overview',
  async up({ conn, log }) {
    const [columns] = await conn.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='label_templates' AND COLUMN_NAME='show_in_overview'");
    if (!columns.length) {
      await conn.query("ALTER TABLE label_templates ADD COLUMN show_in_overview TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1：引用本标签的产品在公开档案「信息总览」里显示标签' AFTER elements");
    }
    log('label_templates.show_in_overview（展示在信息总览）已就绪');
  },
};
