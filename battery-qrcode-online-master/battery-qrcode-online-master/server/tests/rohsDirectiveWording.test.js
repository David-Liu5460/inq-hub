/** 预置 RoHS 文案不再写具体指令编号；存量预置数据迁移只改预置原文，不动企业自定义内容。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDemoProductPayload } from '../../shared/demoSeed.js';
import { DEMO_TRANSLATIONS, buildDemoTranslations } from '../../shared/demoSeedTranslations.js';
import migration from '../database/migrate/095-rohs-directive-generic-wording.cjs';
import docMigration from '../database/migrate/096-rohs-doc-regulation-generic-wording.cjs';
import { DOC_FIELD_DEFAULTS } from '../../shared/docConfig.js';
import { DOC_TRANSLATION_DEFAULTS } from '../../shared/docConfigTranslations.js';

const OLD_WASTE = 'RoHS 标志：表示该电池符合欧盟 RoHS 指令（2011/65/EU）关于铅、汞、镉、六价铬、多溴联苯、多溴二苯醚及四种邻苯二甲酸酯的限制要求。';
const OLD_COMP = 'RoHS 指令（2011/65/EU）：产品有害物质含量符合 RoHS 限值要求，铅、汞、镉等均控制在限值内，具体含量见有害物质表。';
const OLD_EN_WASTE = 'RoHS Mark: Indicates that this battery complies with the EU RoHS Directive (2011/65/EU) on restrictions regarding lead, mercury, cadmium, hexavalent chromium, polybrominated biphenyls, polybrominated diphenyl ethers, and four phthalates.';
const OLD_EN_COMP = "RoHS Directive (2011/65/EU): The product's hazardous substance content meets the RoHS limit requirements; lead, mercury, cadmium, and other substances are all within the specified limits. Specific concentrations are listed in the hazardous substances table.";
const CUSTOM = 'RoHS 指令（2011/65/EU）及本企业额外要求（企业自行填写）。';

test('预置中文与 25 语言译文都不再出现具体指令编号', () => {
  const seed = buildDemoProductPayload();
  for (const item of seed.wasteManagement.items) assert.equal(item.text.includes('2011/65/'), false);
  for (const item of seed.complianceStatement.items) assert.equal(item.text.includes('2011/65/'), false);
  for (const fields of Object.values(DEMO_TRANSLATIONS)) {
    for (const value of Object.values(fields)) assert.equal(value.includes('2011/65/'), false);
  }
  assert.equal(seed.wasteManagement.items.find((item) => item.icon?.key === 'rohs').text.includes('后续修订'), true);
  assert.equal(seed.complianceStatement.items.find((item) => item.icon?.key === 'rohs').text.includes('后续修订'), true);
});

test('迁移只替换预置原文，企业自定义文字与其他字段保持不变', async () => {
  const legacyTranslations = buildDemoTranslations();
  legacyTranslations.en.wasteManagement.items[7].text = OLD_EN_WASTE;
  legacyTranslations.en.complianceStatement.items[2].text = OLD_EN_COMP;
  const state = {
    profiles: [{
      id: 1, company_id: 10,
      waste_management: JSON.stringify({ mode: 'list', items: [{ icon: { key: 'rohs' }, text: OLD_WASTE }] }),
      compliance_statement: JSON.stringify({ mode: 'list', items: [{ icon: { key: 'rohs' }, text: CUSTOM }] }),
      translations: JSON.stringify(legacyTranslations),
      translated_source: JSON.stringify({ wasteManagement: OLD_WASTE }),
    }],
    products: [{
      id: 2, company_id: 10, model: 'demo7565121', published_version_no: 3, translation_status: 'done',
      waste_management: JSON.stringify({ mode: 'list', items: [{ icon: { key: 'rohs' }, text: OLD_WASTE }] }),
      compliance_statement: JSON.stringify({ mode: 'list', items: [{ icon: { key: 'rohs' }, text: OLD_COMP }] }),
      translations: JSON.stringify({ en: { complianceStatement: legacyTranslations.en.complianceStatement } }),
      translated_source: null,
      published_payload: JSON.stringify({ product: { wasteManagement: OLD_WASTE, complianceStatement: OLD_COMP } }),
    }],
    versions: [{ id: 4, payload: JSON.stringify({ product: { complianceStatement: OLD_COMP } }) }],
    templates: [{ id: 5, company_id: 10, payload: JSON.stringify({ wasteManagement: OLD_WASTE }) }],
  };
  const updates = [];
  const conn = {
    query: async (sql, params = []) => {
      const compact = sql.replace(/\s+/g, ' ').trim();
      if (compact.startsWith('SELECT id,company_id,CAST(waste_management')) return [state.profiles];
      if (compact.startsWith('SELECT id,company_id,model,published_version_no')) return [state.products];
      if (compact.startsWith('SELECT id,payload FROM product_versions')) return [state.versions];
      if (compact.startsWith('SELECT id,company_id,CAST(payload AS CHAR) AS payload FROM product_templates')) return [state.templates];
      if (compact.startsWith('UPDATE ')) {
        updates.push({ table: compact.slice(7, compact.indexOf(' SET ')), sql: compact, params });
        return { affectedRows: 1 };
      }
      throw new Error(`未预期的 SQL：${compact}`);
    },
  };
  const logs = [];
  await migration.up({ conn, log: (message) => logs.push(message) });

  const profileUpdate = updates.find((update) => update.table === 'company_compliance_profiles');
  assert.ok(profileUpdate, '企业配置应被更新');
  assert.equal(profileUpdate.sql.includes('updated_at=updated_at'), true);
  assert.equal(profileUpdate.sql.includes('lock_version'), false);
  assert.equal(profileUpdate.params[0].includes('后续修订'), true);
  assert.equal(profileUpdate.params[0].includes('2011/65/'), false);
  assert.equal(profileUpdate.sql.includes('compliance_statement=?'), false, '企业自定义文案不动');
  assert.equal(profileUpdate.params.every((value) => typeof value !== 'string' || !value.includes(CUSTOM)), true);
  assert.equal(profileUpdate.params[1].includes('subsequent amendments'), true, '英文译文同步更新');
  assert.equal(profileUpdate.params[1].includes('2011/65/'), false, '英文译文不含具体编号');
  assert.equal(profileUpdate.params[2].includes('后续修订'), true, '翻译基线同步更新');

  const productUpdate = updates.find((update) => update.table === 'products');
  assert.ok(productUpdate);
  assert.equal(productUpdate.sql.includes('published_payload=?'), true);
  assert.equal(productUpdate.params.some((value) => typeof value === 'string' && value.startsWith('{"product":') && value.includes('后续修订')), true);
  const versionUpdate = updates.find((update) => update.table === 'product_versions');
  assert.ok(versionUpdate, '当前发布版本应与发布快照同步');
  assert.equal(versionUpdate.params[0].includes('后续修订'), true);
  assert.ok(updates.find((update) => update.table === 'product_templates'));
  assert.equal(logs.length, 3);
});

test('DoC「适用法规」预置条款只写 RoHS 指令，各语言译文同样不带指令编号', () => {
  assert.equal(DOC_FIELD_DEFAULTS.docRegulations.includes('2011/65'), false);
  assert.equal(DOC_FIELD_DEFAULTS.docRegulations.endsWith('；RoHS 指令。'), true);
  assert.equal(Object.keys(DOC_TRANSLATION_DEFAULTS).length, 25);
  for (const [language, fields] of Object.entries(DOC_TRANSLATION_DEFAULTS)) {
    assert.equal(fields.docRegulations.includes('2011/65'), false, `${language} 仍带指令编号`);
    assert.ok(fields.docRegulations.includes('RoHS'), `${language} 应提到 RoHS`);
    // RoHS 之前的电池法规部分原样保留
    assert.ok(fields.docRegulations.includes('2023/1542'), `${language} 应保留电池法规`);
    assert.ok(/RoHS[^;]*\.$/.test(fields.docRegulations), `${language} 应以 RoHS 指令结尾`);
  }
});

test('迁移 096：只改仍是预置原文的 DoC 适用法规，企业改过中文条款的配置不动', async () => {
  const legacyZh = DOC_FIELD_DEFAULTS.docRegulations.replace('RoHS 指令。', 'Directive 2011/65/EU（RoHS），经 Directive (EU) 2015/863 修订。');
  const legacyEn = DOC_TRANSLATION_DEFAULTS.en.docRegulations.replace('RoHS Directive.', 'Directive 2011/65/EU (RoHS), as amended by Directive (EU) 2015/863.');
  const customZh = DOC_FIELD_DEFAULTS.docRegulations.replace('RoHS 指令。', '本企业补充的其它法规。');
  const state = [
    { id: 1, company_id: 10, doc_regulations: legacyZh,
      translations: JSON.stringify({ en: { docRegulations: legacyEn }, de: { docRegulations: DOC_TRANSLATION_DEFAULTS.de.docRegulations } }),
      translated_source: JSON.stringify({ ...DOC_FIELD_DEFAULTS, docRegulations: legacyZh }) },
    { id: 2, company_id: 20, doc_regulations: customZh,
      translations: JSON.stringify({ en: { docRegulations: legacyEn } }),
      translated_source: JSON.stringify({ ...DOC_FIELD_DEFAULTS, docRegulations: customZh }) },
  ];
  const updates = [];
  const logs = [];
  const conn = {
    query: async (sql, params = []) => {
      const compact = sql.replace(/\s+/g, ' ').trim();
      if (compact.startsWith('SELECT id,company_id,CAST(doc_regulations')) return [state];
      if (compact.startsWith('UPDATE ')) { updates.push({ sql: compact, params }); return { affectedRows: 1 }; }
      throw new Error(`未预期的 SQL：${compact}`);
    },
  };
  await docMigration.up({ conn, log: (message) => logs.push(message) });

  assert.equal(updates.length, 1, '只有预置原文的配置被更新');
  const [update] = updates;
  assert.equal(update.sql.includes('updated_at=updated_at'), true);
  assert.equal(update.sql.includes('lock_version'), false);
  assert.equal(update.params[0], DOC_FIELD_DEFAULTS.docRegulations);
  assert.equal(JSON.parse(update.params[1]).en.docRegulations, DOC_TRANSLATION_DEFAULTS.en.docRegulations);
  assert.equal(JSON.parse(update.params[1]).de.docRegulations, DOC_TRANSLATION_DEFAULTS.de.docRegulations);
  assert.equal(JSON.parse(update.params[2]).docRegulations, DOC_FIELD_DEFAULTS.docRegulations);
  assert.equal(state[1].doc_regulations, customZh);
  assert.ok(logs.some((message) => message.includes('跳过 1 份')));
});

test('声明是否仍为系统预置：从未保存过、或文字与预置逐字相同；改过文字或换成自由编排则不再是预置', async () => {
  const { isPresetComplianceStatement } = await import('../../client/src/components/compliancePreset.js');
  const preset = buildDemoProductPayload().complianceStatement;
  // 只换图标、版式：文字没变，仍算预置
  const restyled = { ...preset, layout: 'stacked', items: preset.items.map((item, index) => (index ? item : { ...item, icon: null })) };
  const edited = { ...preset, items: preset.items.map((item, index) => (index ? item : { ...item, text: `${item.text}（已核对）` })) };
  const freeform = { ...preset, mode: 'html' };
  assert.equal(isPresetComplianceStatement({ fields: { complianceStatement: preset }, lockVersion: 1 }), true);
  assert.equal(isPresetComplianceStatement({ fields: { complianceStatement: edited }, lockVersion: 1 }), true, '从未保存过即预置');
  assert.equal(isPresetComplianceStatement({ fields: { complianceStatement: restyled }, lockVersion: 3 }), true, '只改图标版式仍算预置');
  assert.equal(isPresetComplianceStatement({ fields: { complianceStatement: edited }, lockVersion: 3 }), false);
  assert.equal(isPresetComplianceStatement({ fields: { complianceStatement: freeform }, lockVersion: 3 }), false);
  assert.equal(isPresetComplianceStatement({ fields: { complianceStatement: null }, lockVersion: 1 }), false);
  assert.equal(isPresetComplianceStatement(null), false);
});
