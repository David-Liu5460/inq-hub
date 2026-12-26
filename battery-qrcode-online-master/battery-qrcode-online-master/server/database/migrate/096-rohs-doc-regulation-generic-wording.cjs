// DoC 统一配置「适用法规」的预置条款不再写 RoHS 指令编号与修订指令（原「Directive 2011/65/EU（RoHS），经
// Directive (EU) 2015/863 修订」，现「RoHS 指令」），与「安全与合规」里符合性声明的写法保持一致。
// 只替换仍是预置原文的条款：企业自己改过中文条款的配置整行不动（译文由翻译队列按中文重翻）。
// 覆盖中文条款、各语言固定译文与翻译基线；幂等，部署自动执行。
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const parseJson = (raw) => {
  if (raw == null || raw === '') return null;
  let value = raw;
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { return null; }
  }
  return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
};

module.exports = {
  id: '096',
  name: 'rohs-doc-regulation-generic-wording',

  async up({ conn, log }) {
    const root = path.resolve(__dirname, '../../..');
    const { DOC_FIELD_DEFAULTS } = await import(pathToFileURL(path.join(root, 'shared/docConfig.js')).href);
    const { DOC_TRANSLATION_DEFAULTS } = await import(pathToFileURL(path.join(root, 'shared/docConfigTranslations.js')).href);
    const defaults = { zh: DOC_FIELD_DEFAULTS.docRegulations };
    for (const [language, fields] of Object.entries(DOC_TRANSLATION_DEFAULTS)) defaults[language] = fields.docRegulations;

    const SEPARATORS = [';', '；', '·'];
    /** 条款里 RoHS 之前的法规部分：各语言分隔符不同，取 RoHS 前最后一个分隔符之前的内容 */
    const prefixOf = (value) => {
      const termIndex = value.lastIndexOf('RoHS');
      const start = Math.max(...SEPARATORS.map((separator) => value.lastIndexOf(separator, termIndex)));
      return start < 0 ? null : value.slice(0, start);
    };
    const prefixes = Object.fromEntries(Object.entries(defaults).map(([language, value]) => [language, prefixOf(value)]));

    /** 旧预置条款（带指令编号）→ 现预置条款；不是该语言的预置条款时返回 null */
    const modernize = (value, language) => (
      typeof value === 'string' && value.includes('2011/65') && prefixes[language] && prefixOf(value) === prefixes[language]
        ? defaults[language]
        : null
    );

    const columns = ['doc_regulations', 'translations', 'translated_source'];
    const castColumns = columns.map((column) => `CAST(${column} AS CHAR) AS ${column}`).join(',');
    const likeAny = columns.map((column) => `${column} LIKE '%2011/65/%'`).join(' OR ');
    const [rows] = await conn.query(`SELECT id,company_id,${castColumns} FROM company_compliance_profiles WHERE ${likeAny}`);

    let fixed = 0;
    let skipped = 0;
    for (const row of rows) {
      // 中文条款已被企业改过：整行不动
      if (!modernize(row.doc_regulations, 'zh') && row.doc_regulations !== defaults.zh) {
        skipped += 1;
        continue;
      }
      const assignments = ['updated_at=updated_at'];
      const params = [];
      const regulation = modernize(row.doc_regulations, 'zh');
      if (regulation) { assignments.push('doc_regulations=?'); params.push(regulation); }

      const translations = parseJson(row.translations);
      let translationsChanged = false;
      for (const language of Object.keys(DOC_TRANSLATION_DEFAULTS)) {
        const next = modernize(translations?.[language]?.docRegulations, language);
        if (!next) continue;
        translations[language] = { ...translations[language], docRegulations: next };
        translationsChanged = true;
      }
      if (translationsChanged) { assignments.push('translations=?'); params.push(JSON.stringify(translations)); }

      const baseline = parseJson(row.translated_source);
      const baselineNext = modernize(baseline?.docRegulations, 'zh');
      if (baselineNext) {
        assignments.push('translated_source=?');
        params.push(JSON.stringify({ ...baseline, docRegulations: baselineNext }));
      }
      if (!params.length) continue;
      // 只是预置条款纠偏：不刷新 updated_at、不增加 lock_version，也不触发重新翻译
      params.push(row.id, row.company_id);
      await conn.query(`UPDATE company_compliance_profiles SET ${assignments.join(',')} WHERE id=? AND company_id=?`, params);
      fixed += 1;
      log(`企业 ${row.company_id}（配置 ${row.id}）：适用法规改为「RoHS 指令」`);
    }
    if (skipped) log(`跳过 ${skipped} 份：中文条款已被企业修改`);
    log(`企业统一配置：修正 ${fixed} / ${rows.length} 份`);
  },
};
