/**
 * 示例产品的固定多语言译文：译文完整性、播种直接带译文（不排队机器翻译）、存量示例产品补译文。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LANGUAGE, LANGUAGE_CODES } from '../../shared/languages.js';
import { buildDemoProductPayload } from '../../shared/demoSeed.js';
import { DEMO_SOURCE_KEYS, DEMO_TRANSLATION_FIELDS, DEMO_TRANSLATIONS, buildDemoTranslations } from '../../shared/demoSeedTranslations.js';
import { resolveProductField } from '../../shared/localizedProduct.js';
import { pickSectionDisplay } from '../../shared/sectionContent.js';
import { fillDemoProductRow, fillDemoTranslations, seedDemoForCompany } from '../src/services/demoSeed.js';
import { productPayload } from '../src/services/products.js';

const LANGUAGES = LANGUAGE_CODES.filter((code) => code !== DEFAULT_LANGUAGE);
const LIST_SECTIONS = ['environmentalImpact', 'safetyWarnings', 'wasteManagement', 'complianceStatement'];
const hasChinese = (value) => /[\u3400-\u9fff]/.test(JSON.stringify(value));
/** 逐项板块只看正在展示的条目文字：按约定，板块里未展示的备用富文本（html）不译。 */
const listTexts = (section) => pickSectionDisplay(section).items.map((item) => item.text);

test('固定译文覆盖除中文外的全部语言，每种语言键一致，译文里不残留中文', () => {
  assert.deepEqual(Object.keys(DEMO_TRANSLATIONS).sort(), [...LANGUAGES].sort());
  const reference = Object.keys(DEMO_TRANSLATIONS.en).sort();
  for (const code of LANGUAGES) {
    assert.deepEqual(Object.keys(DEMO_TRANSLATIONS[code]).sort(), reference, `${code} 的译文键应与英文一致`);
    for (const [key, value] of Object.entries(DEMO_TRANSLATIONS[code])) {
      assert.equal(typeof value, 'string', `${code}.${key} 应为字符串`);
      assert.ok(value.trim(), `${code}.${key} 不应为空`);
      assert.equal(hasChinese(value), false, `${code}.${key} 仍是中文：${value}`);
    }
  }
});

test('buildDemoTranslations：条目与中文逐条对齐、图标取自中文主数据，公开页按语言解析出的就是固定译文', () => {
  const translations = buildDemoTranslations();
  const seed = buildDemoProductPayload();
  assert.deepEqual(Object.keys(translations).sort(), [...LANGUAGES].sort());
  for (const code of LANGUAGES) {
    assert.deepEqual(Object.keys(translations[code]).sort(), [...DEMO_TRANSLATION_FIELDS].sort(), `${code} 字段不齐`);
    const product = { ...seed, translations };
    for (const field of LIST_SECTIONS) {
      const resolved = pickSectionDisplay(resolveProductField(product, field, code));
      assert.equal(resolved.mode, 'list', `${code} ${field} 应为逐项展示`);
      assert.equal(resolved.items.length, seed[field].items.length, `${code} ${field} 条数应与中文一致`);
      resolved.items.forEach((item, index) => {
        assert.equal(item.text, translations[code][field].items[index].text);
        assert.equal(hasChinese(item.text), false, `${code} ${field} 第 ${index + 1} 条仍是中文`);
        assert.deepEqual(item.icon, seed[field].items[index].icon, '图标取自中文主数据');
      });
    }
    // 规格类字段：化学式保留，名称与结论已译
    translations[code].hazardousSubstances.forEach((item, index) => {
      assert.equal(item.formula, seed.hazardousSubstances[index].formula);
      assert.equal(hasChinese(item.name), false, `${code} 有害物质名称未译`);
      assert.equal(hasChinese(item.result), false, `${code} 有害物质结论未译`);
    });
    assert.equal(resolveProductField(product, 'overview', code).html, translations[code].overview.html);
    assert.equal(hasChinese(resolveProductField(product, 'overview', code).html), false, `${code} 信息总览未译`);
    assert.equal(resolveProductField(product, 'manufacturePlace', code), translations[code].manufacturePlace);
    assert.equal(resolveProductField(product, 'extinguishingAgents', code).length, seed.extinguishingAgents.length);
  }
  // 中文主数据不受影响
  assert.equal(resolveProductField({ ...seed, translations }, 'safetyWarnings', DEFAULT_LANGUAGE).items[0].text, seed.safetyWarnings.items[0].text);
  // 能通过产品表单的清洗，条目文字不丢
  const cleaned = JSON.parse(productPayload({ ...seed, translations }).translations);
  assert.equal(Object.keys(cleaned).length, LANGUAGES.length);
  assert.deepEqual(cleaned.nl.wasteManagement.items.map((item) => item.text), translations.nl.wasteManagement.items.map((item) => item.text));
  assert.deepEqual(cleaned.nl.wasteManagement.items.map((item) => item.icon), seed.wasteManagement.items.map((item) => item.icon));
});

/** 预置里所有带中文的可翻译文字（展平后的叶子）。 */
const chineseLeafs = (value, out = []) => {
  if (typeof value === 'string') { if (/[\u3400-\u9fff]/.test(value)) out.push(value); return out; }
  if (Array.isArray(value)) { value.forEach((item) => chineseLeafs(item, out)); return out; }
  if (value && typeof value === 'object') { Object.values(value).forEach((item) => chineseLeafs(item, out)); }
  return out;
};

test('译文登记表覆盖预置里的每一条中文文案：改了预置文案而忘记同步译文时测试会失败', () => {
  const registered = new Set();
  const addMap = (map) => Object.keys(map).forEach((text) => registered.add(text));
  Object.values(DEMO_SOURCE_KEYS).forEach((entry) => {
    // 有害物质登记为 { names: {...}, results: {...} }，其余都是「中文 → 译文键」
    if (entry.names || entry.results) { addMap(entry.names); addMap(entry.results); } else addMap(entry);
  });
  const seed = buildDemoProductPayload();
  // 逐项板块里未展示的备用富文本（html）按约定不译，不在登记范围内
  const unregistered = chineseLeafs(Object.fromEntries(DEMO_TRANSLATION_FIELDS.map((field) => [field, field === 'overview'
    ? seed[field] : pickSectionDisplay(seed[field])?.mode === 'list' ? { items: seed[field].items } : seed[field]])));
  assert.deepEqual(unregistered.filter((text) => !registered.has(text)), []);
  // 登记表里也没有已经不存在的旧文案
  const all = JSON.stringify(seed);
  assert.deepEqual([...registered].filter((text) => !all.includes(text)), []);
});

test('播种的示例产品自带全部语言的固定译文，并标记为翻译完成，不需要再排队翻译', async () => {
  const inserted = [];
  const updates = [];
  const publishCalls = [];
  const executor = async (sql, params = []) => {
    const compact = sql.replace(/\s+/g, ' ').trim();
    if (compact.startsWith('SELECT')) return [];
    if (compact.startsWith('INSERT INTO product_templates')) return { insertId: 1, affectedRows: 1 };
    if (compact.startsWith('INSERT INTO products')) {
      inserted.push({ columns: compact.match(/INSERT INTO products\(([^)]*)\)/)[1].split(',').map((item) => item.trim()), params });
      return { insertId: 9, affectedRows: 1 };
    }
    if (compact.startsWith('UPDATE products SET translation_status')) { updates.push(compact); return { affectedRows: 1 }; }
    throw new Error(`未预期的 SQL（播种不应再触发其它写库）：${compact}`);
  };
  const publish = async (runQuery, input) => { publishCalls.push(input); return { traces: [] }; };

  await seedDemoForCompany({ query: executor }, 12, 7, { publish });
  assert.equal(inserted.length, 1);
  const { columns, params } = inserted[0];
  const row = Object.fromEntries(columns.map((column, index) => [column, params[index]]));
  const translations = JSON.parse(row.translations);
  assert.deepEqual(Object.keys(translations).sort(), [...LANGUAGES].sort());
  assert.equal(hasChinese(listTexts(translations.de.wasteManagement)), false);
  assert.equal(row.product_name_en, 'Polymer lithium-ion battery');
  // 标记为翻译完成：首次发布与列表都不会再把这个产品排进翻译队列
  assert.equal(updates.length, 1);
  assert.match(updates[0], /translation_status='done'/);
  assert.equal(publishCalls.length, 1);
});

test('存量示例产品补固定译文：当前内容与已发布快照都补，已有译文与企业改过的字段不动', () => {
  const seed = buildDemoProductPayload();
  // 企业改了「安全警告」第 3 条文案，并把版式换成上下；其它板块文字没改（只是版式不同）
  const editedSafety = {
    ...seed.safetyWarnings,
    items: seed.safetyWarnings.items.map((item, index) => (index === 2 ? { ...item, text: '企业自己改写的干燥存放说明。' } : item)),
  };
  const row = {
    id: 113, company_id: 1,
    product_name: seed.productName, category: seed.category, manufacture_place: seed.manufacturePlace,
    hazardous_substances: seed.hazardousSubstances, extinguishing_agents: seed.extinguishingAgents, overview: seed.overview,
    // 线上形态：JSON 列读出来是对象，个别板块可能是 JSON 文本
    safety_warnings: editedSafety, waste_management: JSON.stringify(seed.wasteManagement),
    environmental_impact: { ...seed.environmentalImpact, layout: 'stacked' }, compliance_statement: seed.complianceStatement,
    // 线上现状：只有英文产品名；这里再放一个德语产品名代表企业人工填写的译文
    translations: { en: { productName: 'polymer lithium ion battery' }, de: { productName: 'Firmen-Akku' } },
    published_payload: JSON.stringify({
      product: {
        productName: seed.productName, category: seed.category, manufacturePlace: seed.manufacturePlace,
        hazardousSubstances: seed.hazardousSubstances, extinguishingAgents: seed.extinguishingAgents, overview: seed.overview,
        safetyWarnings: seed.safetyWarnings, wasteManagement: seed.wasteManagement,
        environmentalImpact: seed.environmentalImpact, complianceStatement: seed.complianceStatement,
        translations: { en: { productName: 'polymer lithium ion battery' } },
      },
      publishedAt: '2026-11-26T00:00:00.000Z',
    }),
  };
  const before = JSON.parse(JSON.stringify(row));
  const result = fillDemoProductRow(row);
  assert.deepEqual(row, before, '原始行不应被改写');

  assert.deepEqual(result.current.skipped, ['safetyWarnings']);
  assert.deepEqual(result.current.matched, DEMO_TRANSLATION_FIELDS.filter((field) => field !== 'safetyWarnings'));
  assert.deepEqual(result.snapshotResult.matched, DEMO_TRANSLATION_FIELDS, '快照里的安全警告与预置一致，应补上');
  const translations = JSON.parse(result.translations);
  // 已有译文原样保留
  assert.equal(translations.en.productName, 'polymer lithium ion battery');
  assert.equal(translations.de.productName, 'Firmen-Akku');
  for (const code of LANGUAGES) {
    assert.deepEqual(listTexts(translations[code].wasteManagement), listTexts(buildDemoTranslations()[code].wasteManagement));
    assert.equal(hasChinese(listTexts(translations[code].complianceStatement)), false, `${code} 合规声明未译`);
    assert.equal(hasChinese(translations[code].overview.html), false, `${code} 信息总览未译`);
    // 企业改过的板块不补，免得译文与改过的文案对不上
    assert.equal(Object.hasOwn(translations[code], 'safetyWarnings'), false, `${code} 不应补企业改过的安全警告`);
  }
  const snapshot = JSON.parse(result.snapshot);
  assert.equal(snapshot.publishedAt, '2026-11-26T00:00:00.000Z', '快照其它内容不变');
  assert.equal(hasChinese(listTexts(snapshot.product.translations.fr.safetyWarnings)), false, '快照里的安全警告应补上');
  assert.equal(snapshot.product.translations.en.productName, 'polymer lithium ion battery');
  assert.equal(typeof result.snapshot, 'string', 'published_payload 是 longtext，写回必须是文本');

  // 幂等：把补完的译文放回去再跑，没有任何可补字段
  const again = fillDemoProductRow({ ...row, translations, published_payload: result.snapshot });
  assert.equal(again.current.filled, 0);
  assert.equal(again.snapshotResult.filled, 0);
  assert.equal(again.translations, null);
  assert.equal(again.snapshot, null);
});

test('早期版本的示例产品内容与当前预置不同：只补仍然一致的字段，不会硬套译文', () => {
  const seed = buildDemoProductPayload();
  const result = fillDemoProductRow({
    id: 24, company_id: 6,
    product_name: seed.productName, category: seed.category, manufacture_place: seed.manufacturePlace,
    hazardous_substances: seed.hazardousSubstances, extinguishing_agents: seed.extinguishingAgents,
    overview: { mode: 'html', html: '<p>旧版总览</p>', items: [], images: [], texts: [] },
    safety_warnings: { mode: 'list', items: [{ icon: null, text: '远离高温、火源与阳光直射。' }], html: '', images: [], texts: [] },
    waste_management: { mode: 'html', html: '<p>旧版长文</p>', items: [], images: [], texts: [] },
    environmental_impact: { mode: 'html', html: '<p>旧版长文</p>', items: [], images: [], texts: [] },
    compliance_statement: { mode: 'html', html: '<p>旧版长文</p>', items: [], images: [], texts: [] },
    translations: { en: { productName: 'polymer lithium ion battery' } }, published_payload: null,
  });
  assert.deepEqual(result.current.skipped, ['environmentalImpact', 'safetyWarnings', 'wasteManagement', 'complianceStatement', 'overview']);
  assert.deepEqual(result.current.matched, ['productName', 'category', 'manufacturePlace', 'hazardousSubstances', 'extinguishingAgents']);
  assert.equal(result.snapshotResult, null, '没有已发布快照');
  assert.equal(result.snapshot, null);
  const translations = JSON.parse(result.translations);
  assert.equal(hasChinese(translations.es.hazardousSubstances[0].name), false);
  assert.equal(Object.hasOwn(translations.es, 'wasteManagement'), false, '内容不同的板块不补');
  // 已有的英文产品名保留，不会被固定译文覆盖
  assert.equal(translations.en.productName, 'polymer lithium ion battery');
});

test('fillDemoTranslations：字段全部为 JSON 文本、译文也是 JSON 文本时同样可用', () => {
  const seed = buildDemoProductPayload();
  const product = {
    productName: seed.productName, category: seed.category, manufacturePlace: seed.manufacturePlace,
    hazardousSubstances: JSON.stringify(seed.hazardousSubstances), extinguishingAgents: JSON.stringify(seed.extinguishingAgents),
    overview: JSON.stringify(seed.overview), safetyWarnings: JSON.stringify(seed.safetyWarnings),
    wasteManagement: JSON.stringify(seed.wasteManagement), environmentalImpact: JSON.stringify(seed.environmentalImpact),
    complianceStatement: JSON.stringify(seed.complianceStatement), translations: '{"en":{"productName":"Battery"}}',
  };
  const result = fillDemoTranslations(product);
  assert.deepEqual(result.matched, DEMO_TRANSLATION_FIELDS);
  // 每种语言补 9 个字段（英文的产品名已有，不覆盖）
  assert.equal(result.filled, LANGUAGES.length * DEMO_TRANSLATION_FIELDS.length - 1);
  assert.equal(result.translations.en.productName, 'Battery');
  assert.equal(Object.keys(result.translations).length, LANGUAGES.length);
  assert.equal(hasChinese(result.translations.mt.overview.html), false);
  assert.equal(hasChinese(listTexts(result.translations.mt.safetyWarnings)), false);
});
