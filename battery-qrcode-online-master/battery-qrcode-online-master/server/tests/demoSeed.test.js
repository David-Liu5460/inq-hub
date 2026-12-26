import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDemoProductPayload, buildDemoTemplatePayload, DEMO_PRODUCT_MODEL, DEMO_TEMPLATE_NAME } from '../../shared/demoSeed.js';
import { buildDemoTranslations } from '../../shared/demoSeedTranslations.js';
import {
  PREVIOUS_DEMO_SECTIONS, buildDemoTemplateRow, LEGACY_PRODUCT_MODEL, LEGACY_TEMPLATE_NAME, seedDemoForCompany,
  refreshDemoProductRow, refreshDemoSection, upgradeLegacyDemoProductRow, upgradeLegacyDemoTemplatePayload,
  upgradeLegacyDemoWasteSection,
} from '../src/services/demoSeed.js';
import { productFields, productPayload } from '../src/services/products.js';
import { SECTION_BUILTIN_ICONS, normalizeSectionContent } from '../../shared/sectionContent.js';
import { cleanSectionContent } from '../src/services/richText.js';

/** 内存版 fake db：覆盖播种服务自身的 SQL，发布过程用 stub 注入。 */
function createFakeDb() {
  const state = { templates: [], products: [], traces: [], publishCalls: [] };
  const executor = async (sql, params = []) => {
    const compact = sql.replace(/\s+/g, ' ').trim();
    if (compact.startsWith('SELECT id,name FROM product_templates')) {
      return state.templates
        .filter((row) => row.company_id === params[0] && params.slice(1).includes(row.name))
        .slice(0, 1).map((row) => ({ id: row.id, name: row.name }));
    }
    if (compact.startsWith('INSERT INTO product_templates')) {
      const row = {
        id: state.templates.length + 1, company_id: params[0], name: params[1],
        description: params[2], payload: params[3], created_by: params[4],
      };
      state.templates.push(row);
      return { insertId: row.id, affectedRows: 1 };
    }
    if (compact.startsWith('UPDATE product_templates SET name=')) {
      const row = state.templates.find((item) => item.id === params[3]);
      Object.assign(row, { name: params[0], description: params[1], payload: params[2] });
      return { affectedRows: 1 };
    }
    if (compact.startsWith('SELECT id,published_payload FROM products')) {
      return state.products
        .filter((row) => row.company_id === params[0] && row.parent_product_id == null && params.slice(1).includes(row.model))
        .slice(0, 1).map((row) => ({ id: row.id, published_payload: row.published_payload }));
    }
    if (compact.startsWith('INSERT INTO products')) {
      const columns = compact.match(/INSERT INTO products\(([^)]*)\)/)[1].split(',').map((item) => item.trim());
      const row = { id: state.products.length + 1, parent_product_id: null, published_payload: null };
      columns.forEach((column, index) => { row[column] = params[index]; });
      state.products.push(row);
      return { insertId: row.id, affectedRows: 1 };
    }
    if (compact.startsWith('UPDATE products SET ')) {
      const setColumns = compact.match(/UPDATE products SET (.*) WHERE id=/)[1]
        .split(',').map((item) => item.trim().split('=')[0].trim());
      const row = state.products.find((item) => item.id === params[params.length - 2]);
      setColumns.forEach((column, index) => { row[column] = params[index]; });
      return { affectedRows: 1 };
    }
    throw new Error(`未预期的 SQL：${compact}`);
  };
  const publish = async (runQuery, input) => {
    state.publishCalls.push(input);
    const row = state.products.find((item) => item.id === input.productId);
    row.status = 'published';
    row.published_payload = '{}';
    state.traces.push({ product_id: input.productId, type: 'model' });
    return { traces: [] };
  };
  return { state, executor, publish };
}

test('预置内容复现原型规格，且不含示例占位字样与原型企业信息', () => {
  const serialized = JSON.stringify({ template: buildDemoTemplatePayload(), product: buildDemoProductPayload() });
  for (const placeholder of ['（示例）', '(示例)', '示例占位', '示例文案', '占位内容', 'cdn.topfar-battery.com', 'http', '@', '赣州拓远', '旗胜']) {
    assert.equal(serialized.includes(placeholder), false, `预置内容不应包含「${placeholder}」`);
  }
  const product = buildDemoProductPayload();
  assert.equal(product.productName, '聚合物锂离子电池');
  assert.equal(product.model, DEMO_PRODUCT_MODEL);
  assert.equal(product.model.startsWith('demo'), true);
  assert.equal(product.capacityMah, '8000');
  assert.equal(product.dimensions, '8*65*121');
  assert.equal(product.manufacturePlace, '中国制造');
  assert.equal(buildDemoTemplatePayload().certifications[0], 'UN38.3');
  assert.equal(DEMO_TEMPLATE_NAME.includes('示例'), false);
});

test('模板只含通用字段，不把身份信息带入真实产品', () => {
  const payload = buildDemoTemplatePayload();
  for (const key of ['productName', 'model', 'batchNo', 'customerOrderNo', 'serialNo', 'manufacturePlace', 'reportNo']) {
    assert.equal(Object.hasOwn(payload, key), false, `模板不应包含 ${key}`);
  }
  const row = buildDemoTemplateRow();
  assert.equal(row.name, DEMO_TEMPLATE_NAME);
  assert.equal(Object.keys(row.payload).length, Object.keys(productFields).length);
  assert.equal(row.payload.productName, null);
  assert.equal(row.payload.model, null);
  assert.equal(row.payload.certifications[0], 'UN38.3');
});

test('四个预置板块使用逐行输入并在左侧配置内置矢量图标', () => {
  const payload = buildDemoTemplatePayload();
  const fields = ['environmentalImpact', 'safetyWarnings', 'wasteManagement', 'complianceStatement'];
  for (const field of fields) {
    const section = payload[field];
    assert.equal(section.mode, 'list', `${field} 应为逐行输入`);
    assert.equal(section.layout, 'split');
    assert.equal(section.mediaFirst, true);
    assert.ok(section.items.length > 0);
    for (const item of section.items) {
      assert.equal(item.icon?.type, 'builtin', `${field} 每条都应带内置图标`);
      assert.ok(SECTION_BUILTIN_ICONS.includes(item.icon.key), `${field} 图标 key 应在白名单内`);
    }
  }
});

test('内置图标经板块清洗后保留，非法 key 被丢弃', () => {
  const source = {
    mode: 'list', layout: 'split', mediaFirst: true,
    items: [
      { icon: { type: 'builtin', key: 'ce' }, text: 'CE 标志' },
      { icon: { type: 'builtin', key: '../../evil' }, text: '非法图标' },
    ],
    html: '', images: [], texts: [],
  };
  const normalized = normalizeSectionContent(source);
  assert.equal(normalized.items.length, 2);
  assert.deepEqual(normalized.items[0].icon, { type: 'builtin', key: 'ce' });
  assert.equal(normalized.items[1].icon, null);
  const cleaned = JSON.parse(cleanSectionContent(source));
  assert.deepEqual(cleaned.items[0].icon, { type: 'builtin', key: 'ce' });
  assert.equal(cleaned.items[1].icon, null);
  assert.equal(cleaned.mode, 'list');
});

test('预置产品具备必填身份字段，且能走产品表单清洗', () => {
  const payload = buildDemoProductPayload();
  const data = productPayload({ ...payload, internalName: '主产品' });
  assert.equal(data.product_name, payload.productName);
  assert.equal(data.model, DEMO_PRODUCT_MODEL);
  assert.equal(data.internal_name, '主产品');
  assert.equal(data.status, undefined);
  const translations = JSON.parse(data.translations);
  assert.equal(translations.en.productName, payload.productNameEn);
});

test('播种服务创建并发布示例产品，生成型号二维码，且幂等、按企业隔离', async () => {
  const { state, executor, publish } = createFakeDb();
  const first = await seedDemoForCompany({ query: executor }, 12, 7, { publish });
  assert.equal(first.createdTemplate, true);
  assert.equal(first.createdProduct, true);
  assert.equal(first.published, true);
  assert.equal(state.templates.length, 1);
  assert.equal(state.products.length, 1);

  const product = state.products[0];
  assert.equal(product.company_id, 12);
  assert.equal(product.status, 'published');
  assert.equal(product.created_by, 7);
  assert.equal(product.updated_by, 7);
  assert.equal(product.template_id, first.templateId);
  assert.equal(product.model, DEMO_PRODUCT_MODEL);
  assert.equal(state.templates[0].name, DEMO_TEMPLATE_NAME);
  assert.equal(state.publishCalls[0].createModelQrcode, true);
  assert.deepEqual(state.traces, [{ product_id: first.productId, type: 'model' }]);

  const second = await seedDemoForCompany({ query: executor }, 12, 7, { publish });
  assert.equal(second.createdTemplate, false);
  assert.equal(second.createdProduct, false);
  assert.equal(second.published, false);
  assert.equal(second.productId, first.productId);
  assert.equal(state.publishCalls.length, 1);
  assert.equal(state.traces.length, 1);
  assert.equal(state.templates.length, 1);
  assert.equal(state.products.length, 1);

  await seedDemoForCompany({ query: executor }, 13, 9, { publish });
  assert.equal(state.templates.length, 2);
  assert.equal(state.products.length, 2);
  assert.equal(state.products[1].company_id, 13);
  assert.equal(state.products[1].created_by, 9);
  assert.equal(state.traces.length, 2);
});

test('旧版未发布草稿示例会升级为最新内容并补齐发布与二维码', async () => {
  const { state, executor, publish } = createFakeDb();
  state.templates.push({
    id: 1, company_id: 12, name: LEGACY_TEMPLATE_NAME,
    description: '旧模板', payload: '{}', created_by: 7,
  });
  state.products.push({
    id: 1, company_id: 12, parent_product_id: null, model: LEGACY_PRODUCT_MODEL,
    status: 'draft', published_payload: null, created_by: 7, updated_by: 7,
  });

  const result = await seedDemoForCompany({ query: executor }, 12, 7, { publish });
  assert.equal(result.createdTemplate, false);
  assert.equal(result.createdProduct, false);
  assert.equal(result.upgradedProduct, true);
  assert.equal(result.published, true);
  assert.equal(state.templates[0].name, DEMO_TEMPLATE_NAME);
  assert.equal(state.templates[0].payload.includes('UN38.3'), true);
  assert.equal(state.products[0].model, DEMO_PRODUCT_MODEL);
  assert.equal(state.products[0].capacity_mah, '8000');
  assert.equal(state.products[0].status, 'published');
  assert.equal(state.publishCalls[0].createModelQrcode, true);
  assert.equal(state.traces.length, 1);
  assert.equal(state.templates.length, 1);
  assert.equal(state.products.length, 1);
});

test('改名后仍能识别旧 TY 型号示例产品，不重复创建也不覆盖已发布内容', async () => {
  const { state, executor, publish } = createFakeDb();
  state.templates.push({
    id: 1, company_id: 12, name: DEMO_TEMPLATE_NAME,
    description: '模板', payload: '{}', created_by: 7,
  });
  state.products.push({
    id: 1, company_id: 12, parent_product_id: null, model: 'TY7565121',
    status: 'published', published_payload: '{}', created_by: 7, updated_by: 7,
  });
  const result = await seedDemoForCompany({ query: executor }, 12, 7, { publish });
  assert.equal(result.createdProduct, false);
  assert.equal(result.published, false);
  assert.equal(result.productId, 1);
  assert.equal(state.products.length, 1);
  assert.equal(state.products[0].model, 'TY7565121');
  assert.equal(state.publishCalls.length, 0);
});

/* ---------- 存量预置数据的文案升级 ---------- */

const OLD_WASTE_BIN = '带轮垃圾桶划掉标志：本电池不得作为生活垃圾丢弃，必须单独收集。';
const OLD_WASTE_RECYCLE = 'Möbius 循环标志：电池可回收，请交由授权回收机构处理，不要投入普通垃圾桶。';
const OLD_WASTE_TAKEBACK = '免费交回：可通过指定回收点、零售商或官方收集设施免费退回废旧电池，无需购买新产品。';
const emptyList = (texts) => ({ mode: 'list', items: texts.map((text) => ({ icon: null, text })), html: '', images: [], texts: [] });
/** 上一版预置的废旧电池板块（三条，文字与当时线上的预置内容逐字一致）。 */
const oldWaste = (recycle = OLD_WASTE_RECYCLE, takeback = OLD_WASTE_TAKEBACK) => JSON.stringify({
  mode: 'list', layout: 'split', mediaFirst: true,
  items: [
    { icon: { type: 'builtin', key: 'no-wheeled-bin' }, text: OLD_WASTE_BIN },
    { icon: { type: 'builtin', key: 'recycle' }, text: recycle },
    { icon: { type: 'builtin', key: 'weee' }, text: takeback },
  ],
  html: '<p>基于欧盟电池法规</p>', images: [], texts: [],
});

test('上一版预置的废旧电池板块升级为最新文案：循环标志换文案、免费交回删除，图标与其它字段不变', () => {
  const latestRecycle = buildDemoTemplatePayload().wasteManagement.items.find((item) => item.icon.key === 'recycle').text;
  const result = upgradeLegacyDemoWasteSection(oldWaste());
  const section = normalizeSectionContent(result.source);
  assert.deepEqual(result.removedIndexes, [2]);
  assert.deepEqual(section.items.map((item) => [item.icon.key, item.text]), [
    ['no-wheeled-bin', OLD_WASTE_BIN],
    ['recycle', latestRecycle],
  ]);
  // 新文案取自最新预置内容（单一来源），不会两处写死不一致
  assert.equal(section.items[1].text, latestRecycle);
  assert.equal(result.source.mode, 'list');
  assert.equal(result.source.layout, 'split');
  assert.equal(result.source.mediaFirst, true);
  assert.equal(result.source.html, '<p>基于欧盟电池法规</p>');
  assert.doesNotMatch(JSON.stringify(result.source), /Möbius|免费交回/);
});

test('企业改过的条目原样保留；不是逐项或已是最新文案的板块不处理', () => {
  // 企业改了「免费交回」这条 → 保留；「循环标志」没改 → 升级
  const edited = upgradeLegacyDemoWasteSection(oldWaste(OLD_WASTE_RECYCLE, '免费交回：客户自己改过的交回说明。'));
  assert.deepEqual(edited.removedIndexes, []);
  assert.equal(edited.source.items.length, 3);
  assert.equal(edited.source.items[2].text, '免费交回：客户自己改过的交回说明。');
  assert.equal(edited.source.items[2].icon.key, 'weee');
  // 企业把图标换成了自己的图片：文字没改仍然升级文案，图片图标保留
  const customIcon = JSON.parse(oldWaste());
  customIcon.items[1].icon = { url: '/uploads/customer.png' };
  assert.deepEqual(upgradeLegacyDemoWasteSection(customIcon).source.items[1].icon, { url: '/uploads/customer.png' });
  // 已是最新预置内容 / 自由编排 / 空负载 → 无需改动
  assert.equal(upgradeLegacyDemoWasteSection(buildDemoTemplatePayload().wasteManagement), null);
  assert.equal(upgradeLegacyDemoWasteSection(null), null);
  assert.equal(upgradeLegacyDemoWasteSection('{bad json'), null);
  assert.equal(upgradeLegacyDemoWasteSection(JSON.stringify({ mode: 'html', html: '<p>长文</p>', items: [], images: [], texts: [] })), null);
});

test('示例产品：当前内容与已发布快照各自升级，按序号对齐的译文同步删除同一条', () => {
  const en = emptyList(['Crossed-out bin', 'Möbius loop', 'Take-back']);
  const french = { mode: 'html', html: '<p>Déjà du texte</p>', items: [], images: [], texts: [] };
  const german = emptyList(['Nur ein Eintrag']);
  const row = {
    id: 20,
    waste_management: oldWaste(),
    translations: JSON.stringify({
      en: { productName: 'Battery', wasteManagement: en },
      fr: { wasteManagement: french },
      de: { wasteManagement: german },
    }),
    published_payload: JSON.stringify({
      product: { productName: '电池', wasteManagement: oldWaste(), translations: { en: { wasteManagement: en } } },
      publishedAt: '2026-11-26T00:00:00.000Z',
    }),
  };
  const before = JSON.parse(JSON.stringify(row));
  const result = upgradeLegacyDemoProductRow(row);
  // 原始行没有被改写
  assert.deepEqual(row, before);
  assert.deepEqual(result.changes, [{ where: 'product', removedIndexes: [2] }, { where: 'snapshot', removedIndexes: [2] }]);
  assert.deepEqual(Object.keys(result.columns), ['waste_management', 'translations']);

  // 英文译文与中文条数一致 → 同步删掉第 3 条；法语的自由编排与条数对不上的德语保持不动
  const translations = JSON.parse(result.columns.translations);
  assert.equal(translations.en.productName, 'Battery');
  assert.deepEqual(translations.en.wasteManagement.items.map((item) => item.text), ['Crossed-out bin', 'Möbius loop']);
  assert.deepEqual(translations.fr.wasteManagement, french);
  assert.deepEqual(translations.de.wasteManagement, german);

  const snapshot = JSON.parse(result.snapshot);
  assert.equal(snapshot.publishedAt, '2026-11-26T00:00:00.000Z');
  assert.equal(snapshot.product.productName, '电池');
  assert.deepEqual(normalizeSectionContent(snapshot.product.wasteManagement).items.map((item) => item.icon.key), ['no-wheeled-bin', 'recycle']);
  assert.deepEqual(snapshot.product.translations.en.wasteManagement.items.map((item) => item.text), ['Crossed-out bin', 'Möbius loop']);
});

test('示例产品没有译文时不重写 translations 列；重复执行不再变更（幂等）', () => {
  const row = { id: 21, waste_management: oldWaste(), translations: '{}', published_payload: null };
  const first = upgradeLegacyDemoProductRow(row);
  assert.deepEqual(Object.keys(first.columns), ['waste_management']);
  assert.equal(first.snapshot, null);
  const second = upgradeLegacyDemoProductRow({ ...row, waste_management: first.columns.waste_management });
  assert.deepEqual(second, { columns: {}, snapshot: null, changes: [] });
});

test('预置模板负载升级并保持原有类型；无需改动返回 null', () => {
  const safety = { mode: 'html', html: '<p>x</p>', items: [], images: [], texts: [] };
  const next = upgradeLegacyDemoTemplatePayload(JSON.stringify({ productName: null, wasteManagement: JSON.parse(oldWaste()), safetyWarnings: safety }));
  assert.equal(typeof next, 'string');
  const parsed = JSON.parse(next);
  const latestRecycle = buildDemoTemplatePayload().wasteManagement.items.find((item) => item.icon.key === 'recycle').text;
  assert.deepEqual(parsed.wasteManagement.items.map((item) => item.text), [OLD_WASTE_BIN, latestRecycle]);
  assert.deepEqual(parsed.safetyWarnings, safety);
  assert.equal(parsed.productName, null);
  // product_templates.payload 是 JSON 列：用 mysql2 读出来已是对象，同样要返回可落库的 JSON 文本
  const fromObject = upgradeLegacyDemoTemplatePayload({ wasteManagement: JSON.parse(oldWaste()) });
  assert.equal(typeof fromObject, 'string');
  assert.deepEqual(JSON.parse(fromObject).wasteManagement.items.map((item) => item.text), [OLD_WASTE_BIN, latestRecycle]);
  assert.equal(upgradeLegacyDemoTemplatePayload(JSON.stringify({ wasteManagement: buildDemoTemplatePayload().wasteManagement })), null);
  assert.equal(upgradeLegacyDemoTemplatePayload(null), null);
});

/* ---------- 存量预置数据升级为最新预置内容 ---------- */

/** 上一版预置板块（线上一版预置形态：逐项 + 内置图标 + 备用富文本）。 */
const previousSection = (field, overrides = {}) => ({
  mode: 'list', layout: 'split', mediaFirst: true,
  items: PREVIOUS_DEMO_SECTIONS[field].map(([key, text]) => ({ icon: { type: 'builtin', key }, text })),
  html: '<p>上一版的备用富文本</p>', images: [], texts: [], ...overrides,
});
const itemKeys = (raw) => normalizeSectionContent(raw).items.map((item) => [item.icon?.key ?? null, item.text]);

test('逐项板块与上一版预置逐条相同时换成最新预置内容：只换条目，版式与备用富文本不动', () => {
  const latest = buildDemoTemplatePayload();
  for (const field of Object.keys(PREVIOUS_DEMO_SECTIONS)) {
    const next = refreshDemoSection(field, JSON.stringify(previousSection(field, { layout: 'stacked' })));
    assert.deepEqual(itemKeys(next), itemKeys(latest[field]), `${field} 应换成最新预置条目`);
    assert.equal(next.mode, 'list');
    assert.equal(next.layout, 'stacked', '企业调过的版式保留');
    assert.equal(next.html, '<p>上一版的备用富文本</p>', '备用富文本不动');
    assert.deepEqual(next.images, []);
  }
});

test('企业改过（文字或图标）、已是最新内容、不是逐项或空负载的板块不处理', () => {
  const safety = previousSection('safetyWarnings');
  // 改了文字
  const editedText = previousSection('safetyWarnings', { items: safety.items.map((item, index) => (index === 1 ? { ...item, text: '企业改写的说明。' } : item)) });
  assert.equal(refreshDemoSection('safetyWarnings', editedText), null);
  // 只换了图标
  const editedIcon = previousSection('safetyWarnings', { items: safety.items.map((item, index) => (index === 0 ? { ...item, icon: { url: '/uploads/mine.png' } } : item)) });
  assert.equal(refreshDemoSection('safetyWarnings', editedIcon), null);
  // 调整过条目顺序
  assert.equal(refreshDemoSection('safetyWarnings', { ...safety, items: [...safety.items].reverse() }), null);
  // 已是最新内容 / 自由编排 / 空负载 / 非法 JSON
  assert.equal(refreshDemoSection('wasteManagement', buildDemoTemplatePayload().wasteManagement), null);
  assert.equal(refreshDemoSection('wasteManagement', { mode: 'html', html: '<p>长文</p>', items: [], images: [], texts: [] }), null);
  assert.equal(refreshDemoSection('wasteManagement', null), null);
  assert.equal(refreshDemoSection('wasteManagement', '{bad json'), null);
});

test('示例产品：当前内容与已发布快照各自升级，译文换成最新固定译文，条数对不上的译文保留', () => {
  const statics = buildDemoTranslations();
  const en = { productName: 'Battery', safetyWarnings: emptyList(['a', 'b', 'c']), wasteManagement: emptyList(['x', 'y']) };
  const de = { safetyWarnings: emptyList(['Nur ein Eintrag']) };
  const baseline = Object.fromEntries(Object.keys(PREVIOUS_DEMO_SECTIONS).map((field) => [field, previousSection(field)]));
  baseline.productName = '聚合物锂离子电池';
  const row = {
    id: 31, company_id: 3,
    safety_warnings: previousSection('safetyWarnings'), waste_management: JSON.stringify(previousSection('wasteManagement')),
    compliance_statement: previousSection('complianceStatement'),
    translations: JSON.stringify({ en, de }),
    translated_source: JSON.stringify(baseline),
    published_payload: JSON.stringify({
      product: {
        productName: '电池', safetyWarnings: previousSection('safetyWarnings'),
        translations: { en: { productName: 'Battery', safetyWarnings: JSON.stringify(en.safetyWarnings) } },
      },
      publishedAt: '2026-11-30T00:00:00.000Z',
    }),
  };
  const before = JSON.parse(JSON.stringify(row));
  const result = refreshDemoProductRow(row);
  assert.deepEqual(row, before, '原始行不应被改写');
  assert.deepEqual(result.changes.map((change) => [change.where, change.field]), [
    ['product', 'safetyWarnings'], ['product', 'wasteManagement'], ['product', 'complianceStatement'], ['snapshot', 'safetyWarnings'],
  ]);
  assert.deepEqual(Object.keys(result.columns).sort(),
    ['compliance_statement', 'safety_warnings', 'translated_source', 'translations', 'waste_management']);
  // 当前内容：三个板块都换成最新条目；JSON 文本形态的板块写回仍是 JSON 文本
  assert.deepEqual(itemKeys(JSON.parse(result.columns.safety_warnings)), itemKeys(buildDemoTemplatePayload().safetyWarnings));
  assert.equal(typeof result.columns.waste_management, 'string');
  // 译文：条数与上一版一致的换成最新固定译文，其它字段保留；条数对不上的不动
  const translations = JSON.parse(result.columns.translations);
  assert.equal(translations.en.productName, 'Battery');
  for (const code of Object.keys(statics)) {
    assert.deepEqual(itemKeys(translations[code].wasteManagement), itemKeys(statics[code].wasteManagement), `${code} 废旧电池译文`);
    assert.deepEqual(itemKeys(translations[code].complianceStatement), itemKeys(statics[code].complianceStatement), `${code} 合规声明译文`);
  }
  assert.deepEqual(itemKeys(translations.en.safetyWarnings), itemKeys(statics.en.safetyWarnings));
  assert.deepEqual(itemKeys(translations.de.safetyWarnings), [[null, 'Nur ein Eintrag']], '条数对不上的译文保留');
  // 之前完全没有译文的语种：补上最新固定译文
  assert.deepEqual(itemKeys(translations.fr.safetyWarnings), itemKeys(statics.fr.safetyWarnings));
  // 翻译基线同步换成最新内容，其它字段不动
  const nextBaseline = JSON.parse(result.columns.translated_source);
  assert.equal(nextBaseline.productName, '聚合物锂离子电池');
  assert.deepEqual(itemKeys(nextBaseline.safetyWarnings), itemKeys(buildDemoTemplatePayload().safetyWarnings));
  // 快照：只升级快照里的安全警告；快照里原本是 JSON 文本的板块与译文写回仍是文本
  const snapshot = JSON.parse(result.snapshot);
  assert.equal(snapshot.publishedAt, '2026-11-30T00:00:00.000Z');
  assert.deepEqual(itemKeys(snapshot.product.safetyWarnings), itemKeys(buildDemoTemplatePayload().safetyWarnings));
  assert.equal(typeof snapshot.product.translations.en.safetyWarnings, 'string');
  assert.deepEqual(itemKeys(snapshot.product.translations.en.safetyWarnings), itemKeys(statics.en.safetyWarnings));
  assert.deepEqual(itemKeys(snapshot.product.translations.fr.safetyWarnings), itemKeys(statics.fr.safetyWarnings), '快照里没有译文的语种同样补上');
  assert.equal(result.snapshot.includes('上一版的备用富文本'), true, '备用富文本原样保留在快照里');

  // 幂等：升级后的数据再跑一遍不再变更
  const after = {
    ...row, safety_warnings: result.columns.safety_warnings, waste_management: result.columns.waste_management,
    compliance_statement: result.columns.compliance_statement, translations: result.columns.translations,
    translated_source: result.columns.translated_source, published_payload: result.snapshot,
  };
  assert.deepEqual(refreshDemoProductRow(after), { columns: {}, snapshot: null, changes: [] });
});

test('示例产品企业改过全部板块：不产生任何变更；没有译文与快照时也不报错', () => {
  const edited = previousSection('safetyWarnings', { items: [{ icon: null, text: '企业自己的安全说明。' }] });
  const row = {
    id: 32, safety_warnings: edited,
    waste_management: previousSection('wasteManagement', { items: [{ icon: null, text: '企业自己的回收说明。' }] }),
    compliance_statement: previousSection('complianceStatement', { items: [{ icon: null, text: '企业自己的声明。' }] }),
    translations: '{}', translated_source: null, published_payload: null,
  };
  assert.deepEqual(refreshDemoProductRow(row), { columns: {}, snapshot: null, changes: [] });
  // 只有一个板块没改过：只升级它；之前没有译文的语种补上这个板块的最新固定译文
  const partial = refreshDemoProductRow({ ...row, waste_management: previousSection('wasteManagement') });
  assert.deepEqual(Object.keys(partial.columns), ['waste_management', 'translations']);
  assert.equal(partial.snapshot, null);
  const partialTranslations = JSON.parse(partial.columns.translations);
  assert.deepEqual(itemKeys(partialTranslations.mt.wasteManagement), itemKeys(buildDemoTranslations().mt.wasteManagement));
  assert.equal(Object.hasOwn(partialTranslations.mt, 'safetyWarnings'), false, '没升级的板块不补译文');
});
