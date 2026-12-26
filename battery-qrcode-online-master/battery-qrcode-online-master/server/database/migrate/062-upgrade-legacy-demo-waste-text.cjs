// 把存量预置模板与示例产品里「废旧电池预防与管理」的上一版文案升级为最新预置文案
// （旧「循环标志」条换成最新文案、旧「免费交回」条删除）。
// 识别方式与播种一致：模板按新旧预置名称，示例产品按全部历史型号。
// 只动文字还与旧预置逐字相同的条目，企业改过的条目不动；已发布快照同步更新，按序号对齐的译文条目同步删除。
// 幂等：升级后的条目不再命中旧文案，重复执行不再变更。
const path = require('node:path');
const { pathToFileURL } = require('node:url');

module.exports = {
  id: '062',
  name: 'upgrade-legacy-demo-waste-text',
  async up({ conn, log }) {
    const serviceUrl = pathToFileURL(path.resolve(__dirname, '../../src/services/demoSeed.js')).href;
    const sharedUrl = pathToFileURL(path.resolve(__dirname, '../../../shared/demoSeed.js')).href;
    const {
      DEMO_PRODUCT_MODELS, LEGACY_TEMPLATE_NAME,
      upgradeLegacyDemoProductRow, upgradeLegacyDemoTemplatePayload,
    } = await import(serviceUrl);
    const { DEMO_TEMPLATE_NAME } = await import(sharedUrl);

    const [templates] = await conn.query(
      'SELECT id,company_id,name,payload FROM product_templates WHERE name IN (?,?) ORDER BY id',
      [DEMO_TEMPLATE_NAME, LEGACY_TEMPLATE_NAME]);
    let upgradedTemplates = 0;
    for (const template of templates) {
      const next = upgradeLegacyDemoTemplatePayload(template.payload);
      if (!next) continue;
      await conn.query('UPDATE product_templates SET payload=? WHERE id=?', [next, template.id]);
      upgradedTemplates += 1;
      log(`模板 ${template.id}（企业 ${template.company_id}）已升级「废旧电池预防与管理」文案`);
    }

    const [rows] = await conn.query(
      `SELECT id,company_id,model,waste_management,translations,published_payload FROM products
       WHERE deleted_at IS NULL AND parent_product_id IS NULL AND model IN (${DEMO_PRODUCT_MODELS.map(() => '?').join(',')})
       ORDER BY id`, DEMO_PRODUCT_MODELS);
    let upgradedProducts = 0;
    let upgradedSnapshots = 0;
    for (const row of rows) {
      const result = upgradeLegacyDemoProductRow(row);
      const columns = Object.keys(result.columns);
      if (!columns.length) continue;
      const params = columns.map((column) => result.columns[column]);
      // 只调预置文案不算企业内容修改：保留 updated_at，避免触发“已被他人修改”之类的编辑冲突提示
      const assignments = [...columns.map((column) => `${column}=?`), 'updated_at=updated_at'];
      if (result.snapshot) { assignments.push('published_payload=?'); params.push(result.snapshot); }
      params.push(row.id);
      await conn.query(`UPDATE products SET ${assignments.join(',')} WHERE id=? AND deleted_at IS NULL`, params);
      upgradedProducts += 1;
      if (result.changes.some((change) => change.where === 'snapshot')) upgradedSnapshots += 1;
      log(`示例产品 ${row.id}（企业 ${row.company_id}）已升级「废旧电池预防与管理」文案${result.snapshot ? '（含已发布快照）' : ''}`);
    }
    log(`预置模板 ${templates.length} 个：升级 ${upgradedTemplates} 个；示例产品 ${rows.length} 个：升级 ${upgradedProducts} 个（其中 ${upgradedSnapshots} 个同步更新了已发布快照）`);
  },
};
