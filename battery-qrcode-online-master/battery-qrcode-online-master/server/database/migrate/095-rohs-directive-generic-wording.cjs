// 系统预置文案里的 RoHS 指令不再写具体年份与编号（原「（2011/65/EU）」，现「及后续修订」），
// 避免法规修订后文案显得过时。只替换仍是预置原文的条目：企业自己改过的文字一个字都不动。
// 覆盖企业统一配置、产品当前内容 / 已发布快照 / 当前发布版本、翻译基线与预置模板；幂等，部署自动执行。
const path = require('node:path');
const { pathToFileURL } = require('node:url');

// 各语言上一版 / 现版预置里的指令短语，用于还原旧文案并精确替换。
const DIRECTIVES = {
  waste8: {
    en: ['the EU RoHS Directive (2011/65/EU)', 'the EU RoHS Directive and its subsequent amendments'],
    de: ['der EU‑Richtlinie RoHS (2011/65/EU)', 'der EU‑Richtlinie RoHS und ihren späteren Änderungen'],
    fr: ['la Directive européenne RoHS (2011/65/UE)', 'la Directive européenne RoHS et ses modifications ultérieures'],
    es: ['la Directiva RoHS de la UE (2011/65/UE)', 'la Directiva RoHS de la UE y sus posteriores modificaciones'],
    it: ['la Direttiva UE RoHS (2011/65/UE)', 'la Direttiva UE RoHS e le successive modifiche'],
    nl: ['de EU‑RoHS‑richtlijn (2011/65/EU)', 'de EU‑RoHS‑richtlijn en de latere wijzigingen daarvan'],
    pt: ['a Diretiva RoHS da UE (2011/65/EU)', 'a Diretiva RoHS da UE e as suas alterações posteriores'],
    pl: ['dyrektywą UE RoHS (2011/65/EU)', 'dyrektywą UE RoHS i jej późniejszymi zmianami'],
    sv: ['EU:s RoHS-direktiv (2011/65/EU)', 'EU:s RoHS-direktiv och dess senare ändringar'],
    da: ["EU's RoHS-direktiv (2011/65/EU)", "EU's RoHS-direktiv og dets senere ændringer"],
    fi: ['EU:n RoHS-direktiivin (2011/65/EU)', 'EU:n RoHS-direktiivin ja sen myöhempien muutosten'],
    no: ['EU RoHS-direktiv (2011/65/EU)', 'EU RoHS-direktiv og dets senere endringer'],
    hr: ['Direktive EU RoHS (2011/65/EU)', 'Direktive EU RoHS i njezinih naknadnih izmjena'],
    bg: ['Директива RoHS на ЕС (2011/65/EU)', 'Директива RoHS на ЕС и последващите ѝ изменения'],
    cs: ['Směrnicí EU RoHS (2011/65/EU)', 'Směrnicí EU RoHS a jejími pozdějšími změnami'],
    sk: ['smernici EÚ RoHS (2011/65/EU)', 'smernici EÚ RoHS a jej neskorších zmien'],
    sl: ['direktive EU RoHS (2011/65/EU)', 'direktive EU RoHS in njenih naknadnih spremembah'],
    hu: ['uniós RoHS irányelv (2011/65/EU)', 'uniós RoHS irányelv és későbbi módosításai'],
    ro: ['Directiva UE RoHS (2011/65/EU)', 'Directiva UE RoHS și modificările sale ulterioare'],
    et: ['EL-i RoHS direktiivi (2011/65/EU)', 'EL-i RoHS direktiivi ja selle hilisemate muudatuste'],
    lv: ['Eiropas Savienības RoHS direktīvas (2011/65/EU)', 'Eiropas Savienības RoHS direktīvas un tās turpmāko grozījumu'],
    lt: ['Europos Sąjungos RoHS direktyvos (2011/65/ES)', 'Europos Sąjungos RoHS direktyvos ir jos vėlesnių pakeitimų'],
    el: ['Οδηγίας RoHS της ΕΕ (2011/65/EU)', 'Οδηγίας RoHS της ΕΕ και των μεταγενέστερων τροποποιήσεών της'],
    mt: ['Direttiva tal-UE RoHS (2011/65/EU)', 'Direttiva tal-UE RoHS u l-emendi sussegwenti tagħha'],
    ga: ['Treoir RoHS an AE (2011/65/AE)', 'Treoir RoHS an AE agus a leasuithe ina dhiaidh sin'],
  },
  comp3: {
    en: ['RoHS Directive (2011/65/EU)', 'RoHS Directive and its subsequent amendments'],
    de: ['RoHS-Richtlinie (2011/65/EU)', 'RoHS-Richtlinie und ihre späteren Änderungen'],
    fr: ['Directive RoHS (2011/65/UE)', 'Directive RoHS et ses modifications ultérieures'],
    es: ['Directiva RoHS (2011/65/UE)', 'Directiva RoHS y sus posteriores modificaciones'],
    it: ['Direttiva RoHS (2011/65/UE)', 'Direttiva RoHS e le successive modifiche'],
    nl: ['Richtlijn RoHS (2011/65/EU)', 'Richtlijn RoHS en de latere wijzigingen daarvan'],
    pt: ['Diretiva RoHS (2011/65/UE)', 'Diretiva RoHS e as suas alterações posteriores'],
    pl: ['Dyrektywa RoHS (2011/65/UE)', 'Dyrektywa RoHS i jej późniejsze zmiany'],
    sv: ['RoHS-direktivet (2011/65/EU)', 'RoHS-direktivet och dess senare ändringar'],
    da: ['RoHS-direktiv (2011/65/EU)', 'RoHS-direktiv og dets senere ændringer'],
    fi: ['RoHS-direktiivi (2011/65/EU)', 'RoHS-direktiivi ja sen myöhemmät muutokset'],
    no: ['RoHS-direktiv (2011/65/EU)', 'RoHS-direktiv og dets senere endringer'],
    hr: ['Direktiva RoHS (2011/65/EU)', 'Direktiva RoHS i njezine naknadne izmjene'],
    bg: ['Директива RoHS (2011/65/EU)', 'Директива RoHS и последващите ѝ изменения'],
    cs: ['Směrnice RoHS (2011/65/EU)', 'Směrnice RoHS a její pozdější změny'],
    sk: ['Smernica RoHS (2011/65/EÚ)', 'Smernica RoHS a jej neskoršie zmeny'],
    sl: ['Direktiva RoHS (2011/65/EU)', 'Direktiva RoHS in njene naknadne spremembe'],
    hu: ['RoHS irányelv (2011/65/EU)', 'RoHS irányelv és későbbi módosításai'],
    ro: ['Directiva RoHS (2011/65/UE)', 'Directiva RoHS și modificările sale ulterioare'],
    et: ['RoHS-direktiiv (2011/65/EL)', 'RoHS-direktiiv ja selle hilisemad muudatused'],
    lv: ['RoHS direktīva (2011/65/EU)', 'RoHS direktīva un tās turpmākie grozījumi'],
    lt: ['RoHS direktyva (2011/65/ES)', 'RoHS direktyva ir jos vėlesni pakeitimai'],
    el: ['Οδηγία RoHS (2011/65/EU)', 'Οδηγία RoHS και οι μεταγενέστερες τροποποιήσεις της'],
    mt: ['Direttiva RoHS (2011/65/EU)', 'Direttiva RoHS u l-emendi sussegwenti tagħha'],
    ga: ['Treoir RoHS (2011/65/AE)', 'Treoir RoHS agus a leasuithe ina dhiaidh sin'],
  },
};

module.exports = {
  id: '095',
  name: 'rohs-directive-generic-wording',

  async up({ conn, log }) {
    const root = path.resolve(__dirname, '../../..');
    const { buildDemoTemplatePayload } = await import(pathToFileURL(path.join(root, 'shared/demoSeed.js')).href);
    const { DEMO_TRANSLATIONS } = await import(pathToFileURL(path.join(root, 'shared/demoSeedTranslations.js')).href);

    const latest = buildDemoTemplatePayload();
    const pairs = [
      ['RoHS 标志：表示该电池符合欧盟 RoHS 指令（2011/65/EU）关于铅、汞、镉、六价铬、多溴联苯、多溴二苯醚及四种邻苯二甲酸酯的限制要求。',
        latest.wasteManagement.items.find((item) => item.icon?.key === 'rohs').text],
      ['RoHS 指令（2011/65/EU）：产品有害物质含量符合 RoHS 限值要求，铅、汞、镉等均控制在限值内，具体含量见有害物质表。',
        latest.complianceStatement.items.find((item) => item.icon?.key === 'rohs').text],
    ];
    for (const field of ['waste8', 'comp3']) {
      for (const [lang, [oldDirective, newDirective]] of Object.entries(DIRECTIVES[field])) {
        const current = DEMO_TRANSLATIONS[lang]?.[field];
        if (!current || !current.includes(newDirective)) continue;
        pairs.push([current.replace(newDirective, oldDirective), current]);
      }
    }
    if (pairs.length !== 52 || pairs.some(([oldText]) => !oldText.includes('2011/65/'))) {
      throw new Error(`RoHS 旧文案映射异常：${pairs.length} 条`);
    }

    const replace = (raw) => {
      if (typeof raw !== 'string' || !raw.includes('2011/65/')) return { value: raw, changed: false };
      let next = raw;
      for (const [from, to] of pairs) {
        if (next.includes(from)) next = next.split(from).join(to);
      }
      return { value: next, changed: next !== raw };
    };
    const castColumns = (columns) => columns.map((column) => `CAST(${column} AS CHAR) AS ${column}`).join(',');
    const likeAny = (columns) => columns.map((column) => `${column} LIKE '%2011/65/%'`).join(' OR ');

    const profileColumns = ['waste_management', 'compliance_statement', 'translations', 'translated_source'];
    const [profiles] = await conn.query(
      `SELECT id,company_id,${castColumns(profileColumns)} FROM company_compliance_profiles WHERE ${likeAny(profileColumns)}`);
    let profilesFixed = 0;
    for (const row of profiles) {
      const assignments = ['updated_at=updated_at'];
      const params = [];
      for (const column of profileColumns) {
        const result = replace(row[column]);
        if (!result.changed) continue;
        assignments.push(`${column}=?`);
        params.push(result.value);
      }
      if (params.length === 0) continue;
      // 只是文案纠偏，不刷新 updated_at、不增加 lock_version，避免触发编辑冲突提示。
      params.push(row.id, row.company_id);
      await conn.query(`UPDATE company_compliance_profiles SET ${assignments.join(',')} WHERE id=? AND company_id=?`, params);
      profilesFixed += 1;
    }
    log(`企业统一配置：修正 ${profilesFixed} / ${profiles.length} 份`);

    const productColumns = [...profileColumns, 'published_payload'];
    const [products] = await conn.query(
      `SELECT id,company_id,model,published_version_no,${castColumns(productColumns)} FROM products
       WHERE (${likeAny(productColumns)}) AND (translation_status IS NULL OR translation_status NOT IN ('pending','running'))
       ORDER BY id`);
    let productsFixed = 0;
    let snapshotsFixed = 0;
    let versionsFixed = 0;
    for (const row of products) {
      const assignments = ['updated_at=updated_at'];
      const params = [];
      for (const column of productColumns) {
        const result = replace(row[column]);
        if (!result.changed) continue;
        assignments.push(`${column}=?`);
        params.push(result.value);
      }
      if (params.length === 0) continue;
      params.push(row.id, row.company_id);
      await conn.query(`UPDATE products SET ${assignments.join(',')} WHERE id=? AND company_id=?`, params);
      productsFixed += 1;
      if (assignments.includes('published_payload=?')) {
        snapshotsFixed += 1;
        if (row.published_version_no) {
          const [versions] = await conn.query(
            'SELECT id,payload FROM product_versions WHERE product_id=? AND company_id=? AND version_no=?',
            [row.id, row.company_id, row.published_version_no]);
          if (versions.length) {
            const version = replace(versions[0].payload);
            if (version.changed) {
              await conn.query('UPDATE product_versions SET payload=? WHERE id=?', [version.value, versions[0].id]);
              versionsFixed += 1;
            }
          }
        }
      }
    }
    log(`产品：修正 ${productsFixed} / ${products.length} 个（含 ${snapshotsFixed} 份发布快照、${versionsFixed} 个当前发布版本）`);

    const [templates] = await conn.query(
      "SELECT id,company_id,CAST(payload AS CHAR) AS payload FROM product_templates WHERE payload LIKE '%2011/65/%'");
    let templatesFixed = 0;
    for (const row of templates) {
      const result = replace(row.payload);
      if (!result.changed) continue;
      await conn.query('UPDATE product_templates SET payload=? WHERE id=? AND company_id=?', [result.value, row.id, row.company_id]);
      templatesFixed += 1;
    }
    log(`预置模板：修正 ${templatesFixed} / ${templates.length} 份`);
  },
};
