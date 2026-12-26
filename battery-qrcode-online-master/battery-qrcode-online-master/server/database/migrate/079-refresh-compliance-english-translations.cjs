// 修复存量企业「安全与合规」配置里过期的英文译文。
// 历史缺陷：企业改动板块中文后，其它语言会被重翻（覆盖），但英文只在「还没有英文译文」时才补，
// 导致改过中文的配置，英文永久停留在旧版文案（公开页默认语言是英文，访客看到的就是旧内容）。
// 这里把每个企业配置里五个板块的英文重翻一遍（覆盖旧译文）；其它语言在改动时已被重翻，不动。
// 幂等性按内容保证：重跑得到同样的最新英文。未配置翻译服务的环境跳过。
const path = require('node:path');
const { pathToFileURL } = require('node:url');

module.exports = {
  id: '079',
  name: 'refresh-compliance-english-translations',
  async up({ conn, log }) {
    const translatorUrl = pathToFileURL(path.resolve(__dirname, '../../src/services/translator.js')).href;
    const queueUrl = pathToFileURL(path.resolve(__dirname, '../../src/services/productTranslationQueue.js')).href;
    const productsUrl = pathToFileURL(path.resolve(__dirname, '../../src/services/products.js')).href;
    const sharedUrl = pathToFileURL(path.resolve(__dirname, '../../../shared/companyCompliance.js')).href;
    const { COMPLIANCE_FIELDS } = await import(sharedUrl);
    const { hasTranslatableContent } = await import(pathToFileURL(path.resolve(__dirname, '../../../shared/autoTranslate.js')).href);
    const { isTranslationConfigured, translateProductFields } = await import(translatorUrl);
    const { mergeFieldTranslations } = await import(queueUrl);
    const { cleanTranslations } = await import(productsUrl);

    if (!isTranslationConfigured()) {
      log('未配置机器翻译服务，跳过（英文译文过期的问题已随代码修复，之后改动板块会自动重翻英文）');
      return;
    }
    const [rows] = await conn.query('SELECT id,company_id FROM company_compliance_profiles ORDER BY id');
    let refreshed = 0;
    let skipped = 0;
    for (const { id, company_id: companyId } of rows) {
      const [found] = await conn.query('SELECT * FROM company_compliance_profiles WHERE id=?', [id]);
      const row = found[0];
      if (!row) continue;
      const product = serializeProductShape(row);
      const fields = Object.fromEntries(COMPLIANCE_FIELDS
        .map((field) => [field, product[field]])
        .filter(([, value]) => hasTranslatableContent(value)));
      if (!Object.keys(fields).length) { skipped += 1; continue; }
      const result = await translateProductFields({ fields, targetLanguages: ['en'], existing: {}, overwrite: true });
      const english = result.translations?.en || {};
      if (!Object.keys(english).length) {
        log(`企业 ${companyId}：英文未译出，保持现状（${(result.warnings || []).join('；') || '无返回'}）`);
        continue;
      }
      const current = typeof row.translations === 'string' ? JSON.parse(row.translations || '{}') : (row.translations || {});
      const merged = cleanTranslations(mergeFieldTranslations(current, { en: english }));
      // 只动译文与翻译时间：updated_at 保留，不改变「配置最近编辑时间」的语义
      await conn.query(
        'UPDATE company_compliance_profiles SET translations=?,translation_updated_at=NOW(),updated_at=updated_at WHERE id=?',
        [merged, id]);
      refreshed += 1;
      log(`企业 ${companyId}：英文译文已重翻（${Object.keys(english).join('、')}）${result.warnings?.length ? `，告警：${result.warnings.join('；')}` : ''}`);
    }
    log(`企业合规配置 ${rows.length} 份：重翻英文 ${refreshed} 份，无内容跳过 ${skipped} 份`);
  },
};

/** 配置行的板块列 → camelCase 对象（与 serializeProduct 同形，但不引入对默认连接池的查询依赖）。 */
function serializeProductShape(row) {
  return {
    safetyWarnings: row.safety_warnings,
    wasteManagement: row.waste_management,
    environmentalImpact: row.environmental_impact,
    carbonFootprintNote: row.carbon_footprint_note,
    complianceStatement: row.compliance_statement,
  };
}
