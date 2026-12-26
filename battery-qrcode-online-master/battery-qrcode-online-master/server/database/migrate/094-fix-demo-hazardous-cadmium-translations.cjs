// 修复 093 漏掉的部分：发布快照/译文里的有害物质英文名仍是预置的 Chromium（及各语言旧译名），
// 正确值应为 Cadmium（镉，化学式 Cd）。093 当时按字典键匹配，命中不到译文数组里的 name 字段。
// 本脚本按 name 值精确替换，只改仍是预置旧译名的项，企业自己改过的不动；幂等，部署时自动执行。
module.exports = {
  id: '094',
  name: 'fix-demo-hazardous-cadmium-translations',

  async up({ conn, log }) {
    const { DEMO_TRANSLATIONS } = await import('../../../shared/demoSeedTranslations.js');
    const OLD_NAMES = {
      en: 'Chromium', de: 'Chrom', fr: 'Chrome', es: 'Cromo', it: 'Cromo', nl: 'Chroom', pt: 'Crómio',
      pl: 'Chrom', sv: 'Krom', da: 'Krom', fi: 'Kromi', no: 'Krom', hr: 'Krom', bg: 'Хром', cs: 'Chrom',
      sk: 'Chróm', sl: 'Krom', hu: 'Króm', ro: 'Crom', et: 'Kroom', lv: 'Hroms', lt: 'Chromas',
      el: 'Χρώμιο', mt: 'Kromju', ga: 'Cróimiam',
    };
    const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    const fixTranslation = (text) => {
      if (typeof text !== 'string' || !text.includes('name')) return { value: text, changed: false };
      let next = text;
      for (const [language, oldName] of Object.entries(OLD_NAMES)) {
        const newName = DEMO_TRANSLATIONS[language]?.cadmium;
        if (!newName || newName === oldName) continue;
        const pattern = new RegExp(`("name"\\s*:\\s*")${escapeRegExp(oldName)}(")`, 'g');
        next = next.replace(pattern, `$1${newName}$2`);
      }
      return { value: next, changed: next !== text };
    };

    const [rows] = await conn.query(
      `SELECT id,company_id,model,published_version_no,
        CAST(published_payload AS CHAR) AS pp,
        CAST(translations AS CHAR) AS tr,
        CAST(translated_source AS CHAR) AS ts
       FROM products
       WHERE published_payload LIKE '%Chromium%' OR translations LIKE '%Chromium%'
          OR published_payload LIKE '%铬%' OR translations LIKE '%铬%'`);

    let products = 0;
    let snapshots = 0;
    let versions = 0;
    for (const row of rows) {
      const pp = fixTranslation(row.pp);
      const tr = fixTranslation(row.tr);
      const ts = fixTranslation(row.ts);
      if (!pp.changed && !tr.changed && !ts.changed) continue;

      // 不刷新 updated_at：只修正预置笔误，不让企业看到「内容被他人修改」
      const assignments = ['updated_at=updated_at'];
      const params = [];
      if (pp.changed) { assignments.push('published_payload=?'); params.push(pp.value); }
      if (tr.changed) { assignments.push('translations=?'); params.push(tr.value); }
      if (ts.changed) { assignments.push('translated_source=?'); params.push(ts.value); }
      params.push(row.id, row.company_id);
      await conn.query(`UPDATE products SET ${assignments.join(',')} WHERE id=? AND company_id=?`, params);
      products += 1;
      if (pp.changed) snapshots += 1;

      // 公开页读发布快照，当前发布版本同步修正，避免「查看已发布版本」仍是 Chromium
      if (pp.changed && row.published_version_no) {
        const [found] = await conn.query(
          'SELECT payload FROM product_versions WHERE product_id=? AND company_id=? AND version_no=?',
          [row.id, row.company_id, row.published_version_no]);
        if (found.length) {
          const version = fixTranslation(found[0].payload);
          if (version.changed) {
            await conn.query(
              'UPDATE product_versions SET payload=? WHERE product_id=? AND company_id=? AND version_no=?',
              [version.value, row.id, row.company_id, row.published_version_no]);
            versions += 1;
          }
        }
      }
      log(`产品 ${row.id}（企业 ${row.company_id}，型号 ${row.model}）：Chromium → Cadmium${pp.changed ? '，含发布快照' : ''}`);
    }
    log(`共修正 ${products} 个产品（其中 ${snapshots} 份发布快照、${versions} 个当前发布版本）`);
  },
};
