// 预置内容扩充（安全警告 / 废旧电池管理 / 符合性声明）后，把存量企业的预置模板与示例产品升级为最新内容。
// 模板：预置模板（按新旧预置名称识别）一律刷新为最新内容，与播种逻辑一致。
// 示例产品（按全部历史型号识别）：只升级「仍与上一版预置逐条相同」的板块，企业改过的板块不动；
// 已发布快照（公开页读的是快照）与当前发布版本同步更新，译文换成随代码发布的最新固定译文。
// 幂等：升级后的板块不再与上一版预置相同，重复执行不再变更。
// 注意：必须排在 062 之后——更早的三条版「废旧电池预防与管理」先由 062 收敛到上一版预置。
const path = require('node:path');
const { pathToFileURL } = require('node:url');

module.exports = {
  id: '072',
  name: 'refresh-demo-compliance-content',
  async up({ conn, log }) {
    const serviceUrl = pathToFileURL(path.resolve(__dirname, '../../src/services/demoSeed.js')).href;
    const { DEMO_PRODUCT_MODELS, LEGACY_TEMPLATE_NAME, buildDemoTemplateRow, refreshDemoProductRow } = await import(serviceUrl);

    const templateRow = buildDemoTemplateRow();
    const [templates] = await conn.query(
      'SELECT id,company_id FROM product_templates WHERE name IN (?,?) ORDER BY id',
      [templateRow.name, LEGACY_TEMPLATE_NAME]);
    let refreshedTemplates = 0;
    for (const template of templates) {
      await conn.query(
        'UPDATE product_templates SET name=?,description=?,payload=? WHERE id=?',
        [templateRow.name, templateRow.description, JSON.stringify(templateRow.payload), template.id]);
      refreshedTemplates += 1;
      log(`模板 ${template.id}（企业 ${template.company_id}）已刷新为最新预置内容`);
    }

    const [rows] = await conn.query(
      `SELECT id,company_id,model,status,review_status,translation_status,published_version_no,
              safety_warnings,waste_management,compliance_statement,translations,translated_source,published_payload
       FROM products
       WHERE deleted_at IS NULL AND parent_product_id IS NULL AND model IN (${DEMO_PRODUCT_MODELS.map(() => '?').join(',')})
       ORDER BY id`, DEMO_PRODUCT_MODELS);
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
      const columns = Object.keys(result.columns);
      if (!columns.length) {
        skippedCount['已是最新内容或企业改过'] = (skippedCount['已是最新内容或企业改过'] || 0) + 1;
        continue;
      }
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
      const fields = result.changes.filter((change) => change.where === 'product').map((change) => change.field);
      const edited = ['safetyWarnings', 'wasteManagement', 'complianceStatement'].filter((field) => !fields.includes(field));
      log(`示例产品 ${row.id}（企业 ${row.company_id}，型号 ${row.model}）升级板块：${fields.join('、') || '无'}${edited.length ? `；未动（已改过或已最新）：${edited.join('、')}` : ''}${result.snapshot ? '（含已发布快照）' : ''}`);
    }
    for (const [key, count] of Object.entries(skippedCount)) log(`跳过 ${count} 个：${key}`);
    log(`预置模板 ${templates.length} 个：刷新 ${refreshedTemplates} 个；示例产品 ${rows.length} 个：升级 ${upgradedProducts} 个（其中 ${upgradedSnapshots} 个同步更新了已发布快照）`);
  },
};
