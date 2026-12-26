// 示例数据有害物质项纠正：限用清单里是「镉 Cadmium / Cd」，此前中文名误写成「铬」，英文名误写成 Chromium。
// 兼容迁移 092 是否已执行（无论当前是 铬/Cd 还是 铬/Cr），中文主数据统一改为 镉/Cd；
// 译文数组里各语言的旧译名（Chromium/Chrom/...）改为 Cadmium 对应的译名，同步发布快照与当前发布版本。
// 只改仍是预置值的项（name 精确等于旧译名），企业改过的不动。全库扫描，幂等，可随部署重复执行。
module.exports = {
  id: '093',
  name: 'fix-demo-hazardous-cadmium',

  async up({ conn, log }) {
    // 新译名以固定译文表为准；旧译名只在这里保留一份，用于识别「仍是预置值」的译文项
    const { DEMO_TRANSLATIONS } = await import('../../../shared/demoSeedTranslations.js');
    const OLD_NAMES = {
      en: 'Chromium', de: 'Chrom', fr: 'Chrome', es: 'Cromo', it: 'Cromo', nl: 'Chroom', pt: 'Crómio',
      pl: 'Chrom', sv: 'Krom', da: 'Krom', fi: 'Kromi', no: 'Krom', hr: 'Krom', bg: 'Хром', cs: 'Chrom',
      sk: 'Chróm', sl: 'Krom', hu: 'Króm', ro: 'Crom', et: 'Kroom', lv: 'Hroms', lt: 'Chromas',
      el: 'Χρώμιο', mt: 'Kromju', ga: 'Cróimiam',
    };
    const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    // 只改含「铬」且 formula 为 Cr 或 Cd 的那一项，铅/汞/六价铬等其它项不动
    const fixChromium = (text) => {
      if (typeof text !== 'string' || !text.includes('铬')) return { value: text, changed: false };
      const next = text.replace(/\{[^{}]*"铬"[^{}]*\}/g, (item) => (
        /"formula"\s*:\s*"(?:Cr|Cd)"/.test(item)
          ? item.replace(/"铬"/, '"镉"').replace(/("formula"\s*:\s*")(?:Cr|Cd)(")/, '$1Cd$2')
          : item
      ));
      return { value: next, changed: next !== text };
    };

    // 译文里有害物质是数组：[{name:'Chromium',...},...]，不是名为 chromium 的字典键
    const fixTranslation = (text) => {
      if (typeof text !== 'string' || !text.includes('name')) return { value: text, changed: false };
      let next = text;
      for (const [language, oldName] of Object.entries(OLD_NAMES)) {
        const newName = DEMO_TRANSLATIONS[language]?.cadmium;
        if (!newName || newName === oldName) continue;
        // 只替换 name 字段值精确等于旧预置译名的项；企业改过的名称不匹配
        const pattern = new RegExp(`("name"\\s*:\\s*")${escapeRegExp(oldName)}(")`, 'g');
        next = next.replace(pattern, `$1${newName}$2`);
      }
      return { value: next, changed: next !== text };
    };

    const fixBoth = (text) => {
      const first = fixChromium(text);
      const second = fixTranslation(first.value);
      return { value: second.value, changed: first.changed || second.changed };
    };

    // CAST 成 CHAR 避免 mysql2 把 JSON 列解析成对象后再展开成多个占位符
    const [rows] = await conn.query(
      `SELECT id,company_id,model,published_version_no,
        CAST(hazardous_substances AS CHAR) AS hs,
        CAST(published_payload AS CHAR) AS pp,
        CAST(translations AS CHAR) AS tr,
        CAST(translated_source AS CHAR) AS ts
       FROM products
       WHERE hazardous_substances LIKE '%铬%' OR published_payload LIKE '%铬%'
          OR translations LIKE '%Chromium%' OR translations LIKE '%铬%'
          OR published_payload LIKE '%Chromium%' OR published_payload LIKE '%铬%'`);

    let fixed = 0;
    let snapshots = 0;
    let versions = 0;
    for (const row of rows) {
      const hs = fixChromium(row.hs);
      const pp = fixBoth(row.pp);
      const tr = fixTranslation(row.tr);
      const ts = fixTranslation(row.ts);
      if (!hs.changed && !pp.changed && !tr.changed && !ts.changed) continue;

      // 不刷新 updated_at：只改正预置笔误，不应让企业看到「内容被他人修改」
      const assignments = ['updated_at=updated_at'];
      const params = [];
      if (hs.changed) { assignments.push('hazardous_substances=?'); params.push(hs.value); }
      if (pp.changed) { assignments.push('published_payload=?'); params.push(pp.value); }
      if (tr.changed) { assignments.push('translations=?'); params.push(tr.value); }
      if (ts.changed) { assignments.push('translated_source=?'); params.push(ts.value); }
      params.push(row.id, row.company_id);
      await conn.query(`UPDATE products SET ${assignments.join(',')} WHERE id=? AND company_id=?`, params);
      fixed += 1;
      if (pp.changed) snapshots += 1;

      // 公开页读发布快照，当前发布版本同步修正，避免「查看已发布版本」仍是旧值
      if (pp.changed && row.published_version_no) {
        const [found] = await conn.query(
          'SELECT payload FROM product_versions WHERE product_id=? AND company_id=? AND version_no=?',
          [row.id, row.company_id, row.published_version_no]);
        if (found.length) {
          const version = fixBoth(found[0].payload);
          if (version.changed) {
            await conn.query(
              'UPDATE product_versions SET payload=? WHERE product_id=? AND company_id=? AND version_no=?',
              [version.value, row.id, row.company_id, row.published_version_no]);
            versions += 1;
          }
        }
      }
      log(`产品 ${row.id}（企业 ${row.company_id}，型号 ${row.model}）：铬/Cr → 镉/Cd${pp.changed ? '，含发布快照' : ''}`);
    }
    log(`共修正 ${fixed} 个产品（其中 ${snapshots} 份发布快照、${versions} 个当前发布版本）`);
  },
};
