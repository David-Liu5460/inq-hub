// 106：版本快照表增加「回退自哪个版本」。
// 版本回退会生成一条新的版本快照（source=restore），原先只标「版本回退」，看不出内容取自哪个版本。
// 新增 restored_from_version 记录来源版本号，版本列表据此显示「回退自版本 N」；非回退产生的版本为 NULL。
// 历史回退记录无法追溯来源，保持 NULL，列表按「版本回退」显示。
// 幂等：列已存在时跳过。
module.exports = {
  id: '106',
  name: 'revision-restored-from',
  async up({ conn, log }) {
    const [col] = await conn.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='product_revisions' AND COLUMN_NAME='restored_from_version'");
    if (col.length) {
      log('product_revisions.restored_from_version 已存在，跳过');
      return;
    }
    await conn.query("ALTER TABLE product_revisions ADD COLUMN restored_from_version INT UNSIGNED NULL COMMENT '版本回退时：内容取自哪个版本号（version_no），非回退版本为空' AFTER source");
    log('已添加 product_revisions.restored_from_version');
  },
};
