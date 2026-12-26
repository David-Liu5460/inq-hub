// 示例产品内容扩充后，把「安全警告 / 废旧电池管理 / 符合性声明」仍与上一版预置逐条相同的
// 全部产品（不只是示例型号，含企业用预置模板新建、未改动这几个板块的产品）升级为最新预置内容。
// 只动仍与上一版预置逐条相同的板块，企业改过（文字或图标）的板块不动；
// 已发布快照（公开页读的是快照）与当前发布版本同步更新，译文换成随代码发布的最新固定译文。
// 示例产品本身已在迁移 072 升级，这里再跑一遍不会产生变更（幂等）。
// 注意：必须排在 062 / 072 之后。
const path = require('node:path');
const { pathToFileURL } = require('node:url');

module.exports = {
  id: '073',
  name: 'upgrade-products-with-demo-compliance-content',
  async up({ conn, log }) {
    const serviceUrl = pathToFileURL(path.resolve(__dirname, '../../src/services/demoSeed.js')).href;
    const { refreshDemoProductRow } = await import(serviceUrl);

    const [rows] = await conn.query(
      `SELECT id,company_id,model,translation_status,published_version_no,
              safety_warnings,waste_management,compliance_statement,translations,translated_source,published_payload
       FROM products
       WHERE deleted_at IS NULL ORDER BY id`);
    let upgradedProducts = 0;
    let upgradedSnapshots = 0;
    const skippedCount = {};
    for (const row of rows) {
      // 正在排队或翻译中的产品交给后台任务处理，避免两边同时写译文
      if (['pending', 'running'].includes(row.translation_status)) {
        skippedCount['翻译任务进行中'] = (skippedCount['翻译任务进行中'] || 0) + 1;
        continue;
      }
      const result = refreshDemoProductRow(row);
      if (!Object.keys(result.columns).length) {
        skippedCount['与上一版预置不同或已是最新'] = (skippedCount['与上一版预置不同或已是最新'] || 0) + 1;
        continue;
      }
      const columns = Object.keys(result.columns);
      const params = columns.map((column) => result.columns[column]);
      // 只调预置文案不算企业内容修改：保留 updated_at，避免触发“已被他人修改”之类的编辑冲突提示
      const assignments = [...columns.map((column) => `${column}=?`), 'updated_at=updated_at'];
      if (result.snapshot) { assignments.push('published_payload=?'); params.push(result.snapshot); }
      params.push(row.id, row.company_id);
      await conn.query(`UPDATE products SET ${assignments.join(',')} WHERE id=? AND company_id=? AND deleted_at IS NULL`, params);
      // 当前发布版本与快照保持一致，便于「查看已发布版本」时看到同样的内容；更早的历史版本不动
      if (result.snapshot && row.published_version_no) {
        await conn.query(
          'UPDATE product_versions SET payload=? WHERE product_id=? AND company_id=? AND version_no=?',
          [result.snapshot, row.id, row.company_id, row.published_version_no]);
      }
      upgradedProducts += 1;
      if (result.snapshot) upgradedSnapshots += 1;
      const changed = result.changes.filter((change) => change.where === 'product').map((change) => change.field);
      log(`产品 ${row.id}（企业 ${row.company_id}，型号 ${row.model}）升级板块：${changed.join('、')}${result.snapshot ? '（含已发布快照）' : ''}`);
    }
    for (const [key, count] of Object.entries(skippedCount)) log(`跳过 ${count} 个：${key}`);
    log(`产品 ${rows.length} 个：升级 ${upgradedProducts} 个（其中 ${upgradedSnapshots} 个同步更新了已发布快照）`);
  },
};
