// 版本快照表升级：product_revisions 由「覆盖前的快照」改为「保存后的版本快照」，
// 并新增 version_no 版本号。旧记录语义与新版本快照不一致（存的是被覆盖前的内容），
// 这里清空旧记录，迁移后由服务端在每次内容变更时写入新快照（每个产品保留最近 10 个）。
module.exports = {
  id: '038',
  name: 'product-version-snapshots',
  async up({ conn, log }) {
    const [columns] = await conn.query("SHOW COLUMNS FROM product_revisions LIKE 'version_no'");
    if (!columns.length) {
      await conn.query("ALTER TABLE product_revisions ADD COLUMN version_no INT UNSIGNED NOT NULL DEFAULT 0 COMMENT '产品内容版本号（每个产品递增）' AFTER lock_version");
      log('product_revisions.version_no 字段已添加');
    } else {
      log('product_revisions.version_no 已存在，跳过');
    }
    await conn.query("UPDATE product_revisions SET payload=REPLACE(payload, '\\\"mode\\\"', '\\\"mode\\\"') WHERE 1=0");
    const [legacy] = await conn.query('SELECT COUNT(*) AS total FROM product_revisions');
    if (Number(legacy?.total || 0) > 0) {
      await conn.query('DELETE FROM product_revisions');
      log(`已清空 ${legacy.total} 条旧格式修订记录（存的是覆盖前快照，与版本快照语义不一致）`);
    } else {
      log('product_revisions 无旧格式记录，跳过清空');
    }
  },
};
