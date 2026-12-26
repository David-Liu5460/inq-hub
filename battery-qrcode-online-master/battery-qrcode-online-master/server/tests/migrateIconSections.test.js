/**
 * 直接执行迁移 060 / 061 / 062 / 063 的 up()，用「与 mysql2 一致」的行形态做回归：
 * JSON 类型列（板块内容、translations、模板 payload）读出来是对象，longtext 列（published_payload）是文本。
 * 起因：062 首次在线上执行时把模板负载的对象直接拼进了 SQL（'[object Object]'）而被 MySQL 拒绝。
 * 这里断言所有写库参数都是原始值，任何一处再把对象传进 SQL 都会立刻失败。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { DEFAULT_LANGUAGE, LANGUAGE_CODES } from '../../shared/languages.js';
import { buildDemoProductPayload } from '../../shared/demoSeed.js';
import { buildDemoTranslations } from '../../shared/demoSeedTranslations.js';

const require = createRequire(import.meta.url);
const load = (file) => require(`../database/migrate/${file}`).up;

const OLD_WASTE_BIN = '带轮垃圾桶划掉标志：本电池不得作为生活垃圾丢弃，必须单独收集。';
const OLD_WASTE_RECYCLE = 'Möbius 循环标志：电池可回收，请交由授权回收机构处理，不要投入普通垃圾桶。';
const OLD_WASTE_TAKEBACK = '免费交回：可通过指定回收点、零售商或官方收集设施免费退回废旧电池，无需购买新产品。';
const builtin = (key) => ({ type: 'builtin', key });
const listSection = (items) => ({ mode: 'list', items, html: '', images: [], texts: [] });
const htmlSection = (html) => ({ mode: 'html', html, items: [], images: [], texts: [] });
const plain = (texts) => listSection(texts.map((text) => ({ icon: null, text })));

/** 带状态的假连接：SELECT 按表名返回行；UPDATE / INSERT 记录调用并把新值写回行，便于验证幂等。 */
function createFakeConn({ templates = [], products = [] } = {}) {
  const writes = [];
  const state = { templates, products, versions: [] };
  const parse = (value) => (typeof value === 'string' ? JSON.parse(value) : value);
  return {
    state,
    writes,
    async query(sql, params = []) {
      for (const value of params) {
        assert.ok(value === null || ['string', 'number', 'boolean'].includes(typeof value),
          `写库参数必须是原始值，收到 ${typeof value}：${String(value).slice(0, 60)}`);
      }
      assert.ok(!/\[object Object\]/.test(sql), `SQL 里出现了 [object Object]：${sql.slice(0, 120)}`);
      if (/^SELECT/.test(sql)) {
        if (sql.includes('FROM product_templates')) return [state.templates.map((row) => ({ ...row }))];
        return [state.products.map((row) => ({ ...row }))];
      }
      writes.push({ sql, params });
      if (sql.includes('UPDATE product_templates')) {
        const row = state.templates.find((item) => item.id === params.at(-1));
        // 062 只更新 payload；072 同时刷新名称、描述与 payload
        if (sql.includes('SET name=?')) {
          row.name = params[0];
          row.description = params[1];
          row.payload = parse(params[2]);
        } else row.payload = parse(params[0]);
      } else if (sql.includes('UPDATE products')) {
        // 063 的 WHERE 带 company_id，产品 ID 是倒数第二个参数；其余迁移的最后一个参数就是产品 ID
        const row = state.products.find((item) => item.id === (sql.includes('WHERE id=? AND company_id=?') ? params.at(-2) : params.at(-1)));
        // SET 里既有「列=?」（按出现顺序取参数），也有常量（'done' / NULL）与「updated_at=updated_at」「…=NOW()」
        let cursor = 0;
        for (const part of sql.match(/SET (.*) WHERE id=\?/)[1].split(',')) {
          const [column, value] = part.trim().split('=');
          if (value === '?') {
            const param = params[cursor];
            cursor += 1;
            // 与线上一致：published_payload 是 longtext，读回来仍是文本；其余（板块、translations）是 JSON 列，读回来是对象
            row[column] = column === 'published_payload' ? param : parse(param);
          } else if (value === 'NULL') row[column] = null;
          else if (value.startsWith("'")) row[column] = value.slice(1, -1);
        }
      } else if (sql.includes('UPDATE product_versions')) {
        state.versions.push({ productId: params[1], companyId: params[2], versionNo: params[3], payload: params[0] });
      }
      return [{}];
    },
  };
}

/** 与线上一致的示例产品行：板块与 translations 是对象（JSON 列），published_payload 是文本（longtext）。 */
function demoProductRow(overrides = {}) {
  const waste = listSection([
    { icon: builtin('no-wheeled-bin'), text: OLD_WASTE_BIN },
    { icon: builtin('recycle'), text: OLD_WASTE_RECYCLE },
    { icon: builtin('weee'), text: OLD_WASTE_TAKEBACK },
  ]);
  const safety = htmlSection('<p>远离高温、火源与阳光直射。</p><p>不得拆卸、挤压、刺穿、短路或焚烧电池。</p>');
  const english = htmlSection('<p>Keep away from heat and fire.</p><p>Do not disassemble, crush or burn.</p>');
  const snapshot = () => JSON.stringify({
    product: { productName: '电池', wasteManagement: waste, safetyWarnings: safety, translations: { en: { safetyWarnings: english } } },
    publishedAt: '2026-11-26T00:00:00.000Z',
  });
  return {
    id: 113, company_id: 1, model: 'demo7565121',
    safety_warnings: safety, waste_management: waste, environmental_impact: null, compliance_statement: null,
    translations: { en: { productName: 'Battery', safetyWarnings: english } },
    published_payload: snapshot(),
    ...overrides,
  };
}

const logs = [];
const logger = (message) => logs.push(message);
const collectLogs = async (up, conn) => {
  const start = logs.length;
  await up({ conn, log: logger });
  return logs.slice(start);
};

test('迁移 062：模板负载以对象形态读出也能正确写回，示例产品当前内容与快照同步升级', async () => {
  const up = load('062-upgrade-legacy-demo-waste-text.cjs');
  const conn = createFakeConn({
    templates: [{ id: 2, company_id: 1, name: '聚合物锂离子电池模板', payload: { productName: null, wasteManagement: demoProductRow().waste_management } }],
    products: [demoProductRow()],
  });
  const output = await collectLogs(up, conn);

  assert.equal(conn.state.templates[0].payload.wasteManagement.items.length, 2);
  assert.equal(conn.state.templates[0].payload.productName, null);
  const product = conn.state.products[0];
  const latestRecycle = buildDemoProductPayload().wasteManagement.items.find((item) => item.icon.key === 'recycle').text;
  assert.deepEqual(product.waste_management.items.map((item) => item.text), [OLD_WASTE_BIN, latestRecycle]);
  const snapshot = JSON.parse(product.published_payload);
  assert.deepEqual(snapshot.product.wasteManagement.items.map((item) => item.icon.key), ['no-wheeled-bin', 'recycle']);
  assert.equal(snapshot.publishedAt, '2026-11-26T00:00:00.000Z');
  // 快照仍是文本（longtext 列），不是对象
  assert.equal(typeof product.published_payload, 'string');
  assert.ok(output.some((line) => line.includes('预置模板 1 个：升级 1 个；示例产品 1 个：升级 1 个')));

  // 幂等：再跑一遍不再有任何写库
  const again = createFakeConn({ templates: conn.state.templates, products: conn.state.products });
  const secondLogs = await collectLogs(up, again);
  assert.equal(again.writes.length, 0);
  assert.ok(secondLogs.at(-1).includes('升级 0 个；示例产品 1 个：升级 0 个'));
});

test('迁移 060：板块列以对象形态读出，逐项补图标并同步已发布快照', async () => {
  const up = load('060-backfill-section-icons.cjs');
  const waste = plain(['不得将废旧电池与生活垃圾混合处置。', '长期存放时保持约 50% 电量，置于阴凉干燥处。']);
  const conn = createFakeConn({
    products: [demoProductRow({ waste_management: waste, published_payload: JSON.stringify({ product: { wasteManagement: waste }, publishedAt: 'x' }) })],
  });
  const output = await collectLogs(up, conn);
  const product = conn.state.products[0];
  assert.deepEqual(product.waste_management.items.map((item) => item.icon.key), ['no-wheeled-bin', 'keep-dry']);
  assert.deepEqual(JSON.parse(product.published_payload).product.wasteManagement.items.map((item) => item.icon.key), ['no-wheeled-bin', 'keep-dry']);
  // 文字一字不动
  assert.deepEqual(product.waste_management.items.map((item) => item.text), ['不得将废旧电池与生活垃圾混合处置。', '长期存放时保持约 50% 电量，置于阴凉干燥处。']);
  assert.ok(output.at(-1).includes('1 个产品共补了 4 个图标'));
});

test('迁移 061：自由编排转逐项，当前内容、译文与已发布快照同步更新', async () => {
  const up = load('061-convert-plain-html-sections-to-icon-list.cjs');
  const conn = createFakeConn({ products: [demoProductRow()] });
  const output = await collectLogs(up, conn);
  const product = conn.state.products[0];
  assert.deepEqual(product.safety_warnings.items.map((item) => item.icon.key), ['no-fire', 'no-disassemble']);
  assert.deepEqual(product.translations.en.safetyWarnings.items.map((item) => item.text), ['Keep away from heat and fire.', 'Do not disassemble, crush or burn.']);
  assert.equal(product.translations.en.productName, 'Battery');
  const snapshot = JSON.parse(product.published_payload);
  assert.deepEqual(snapshot.product.safetyWarnings.items.map((item) => item.icon.key), ['no-fire', 'no-disassemble']);
  assert.deepEqual(snapshot.product.translations.en.safetyWarnings.items.map((item) => item.text), ['Keep away from heat and fire.', 'Do not disassemble, crush or burn.']);
  assert.equal(typeof product.published_payload, 'string');
  assert.ok(output.at(-1).includes('1 个产品共 1 个板块转为带图标的逐项输入'));
});

test('迁移 063：存量示例产品补固定译文，同步已发布快照与当前发布版本并标记翻译完成；幂等；不动内容不同的早期示例与翻译中的产品', async () => {
  const up = load('063-fill-demo-product-translations.cjs');
  const seed = buildDemoProductPayload();
  const snapshotOf = (translations) => JSON.stringify({
    product: {
      productName: seed.productName, safetyWarnings: seed.safetyWarnings, wasteManagement: seed.wasteManagement,
      environmentalImpact: seed.environmentalImpact, complianceStatement: seed.complianceStatement, overview: seed.overview,
      translations,
    },
    publishedAt: '2026-11-26T00:00:00.000Z',
  });
  // 线上现状（迁移 059 播种的示例产品）：译文只有英文产品名，翻译状态 idle
  const current = {
    id: 113, company_id: 1, model: 'demo7565121', status: 'published', review_status: 'approved',
    translation_status: 'idle', translation_total: 24, published_version_no: 1,
    product_name: seed.productName, category: seed.category, manufacture_place: seed.manufacturePlace,
    hazardous_substances: seed.hazardousSubstances, extinguishing_agents: seed.extinguishingAgents, overview: seed.overview,
    safety_warnings: seed.safetyWarnings, waste_management: seed.wasteManagement,
    environmental_impact: seed.environmentalImpact, compliance_statement: seed.complianceStatement,
    translations: { en: { productName: 'polymer lithium ion battery' } },
    published_payload: snapshotOf({ en: { productName: 'polymer lithium ion battery' } }),
  };
  const legacyHtml = (text) => ({ mode: 'html', html: `<p>${text}</p>`, items: [], images: [], texts: [] });
  // 早期版本的示例产品：内容与当前预置完全不同
  const legacy = {
    ...current, id: 24, company_id: 6, model: 'TY7565121',
    product_name: '旧电池', category: '旧类别', manufacture_place: '旧产地', hazardous_substances: [], extinguishing_agents: [],
    overview: legacyHtml('旧总览'), safety_warnings: legacyHtml('旧安全'), waste_management: legacyHtml('旧废旧'),
    environmental_impact: legacyHtml('旧环境'), compliance_statement: legacyHtml('旧合规'),
    translations: { en: { productName: 'Battery' } },
    // 已发布快照同样是旧版内容（不能沿用预置内容的快照，否则快照会被判定为与预置一致）
    published_payload: JSON.stringify({
      product: {
        productName: '旧电池', safetyWarnings: legacyHtml('旧安全'), wasteManagement: legacyHtml('旧废旧'),
        environmentalImpact: legacyHtml('旧环境'), complianceStatement: legacyHtml('旧合规'), overview: legacyHtml('旧总览'),
        translations: { en: { productName: 'Battery' } },
      },
      publishedAt: '2026-11-26T00:00:00.000Z',
    }),
  };
  const running = { ...current, id: 130, company_id: 16, translation_status: 'running' };
  const conn = createFakeConn({ products: [current, legacy, running] });
  const output = await collectLogs(up, conn);

  const product = conn.state.products[0];
  const translations = product.translations;
  const languages = LANGUAGE_CODES.filter((code) => code !== DEFAULT_LANGUAGE);
  assert.deepEqual(Object.keys(translations).sort(), [...languages].sort());
  // 已有的英文产品名保留，不覆盖
  assert.equal(translations.en.productName, 'polymer lithium ion battery');
  const expected = buildDemoTranslations();
  // 条目文字与条数就是固定译文源里的内容，图标取自中文主数据
  assert.deepEqual(translations.nl.wasteManagement.items.map((item) => item.text), expected.nl.wasteManagement.items.map((item) => item.text));
  assert.equal(translations.nl.wasteManagement.items.length, seed.wasteManagement.items.length);
  assert.deepEqual(translations.nl.wasteManagement.items.map((item) => item.icon), seed.wasteManagement.items.map((item) => item.icon));
  assert.doesNotMatch(JSON.stringify(translations.nl.wasteManagement.items), /[\u3400-\u9fff]/);
  // 文字全部与预置一致：标记翻译完成，首次发布不会再排队机器翻译
  assert.equal(product.translation_status, 'done');
  assert.equal(Number(product.translation_done), languages.length - 1);
  assert.equal(Number(product.translation_total), languages.length - 1);
  // 中文内容一字不动
  assert.deepEqual(product.waste_management, seed.wasteManagement);
  // 已发布快照与当前发布版本同步
  const snapshot = JSON.parse(product.published_payload);
  assert.equal(typeof product.published_payload, 'string');
  assert.equal(snapshot.publishedAt, '2026-11-26T00:00:00.000Z');
  assert.doesNotMatch(JSON.stringify(snapshot.product.translations.fr.complianceStatement.items), /[\u3400-\u9fff]/);
  assert.deepEqual(conn.state.versions, [{ productId: 113, companyId: 1, versionNo: 1, payload: product.published_payload }]);

  // 早期版本的示例产品与翻译中的产品不写库
  assert.equal(conn.writes.filter((write) => write.sql.includes('UPDATE products')).length, 1);
  assert.deepEqual(conn.state.products[1].translations, { en: { productName: 'Battery' } });
  assert.equal(conn.state.products[1].translation_status, 'idle');
  assert.equal(conn.state.products[2].translation_status, 'running');
  assert.equal(conn.state.products[2].translations.en.productName, 'polymer lithium ion battery');
  assert.ok(output.at(-1).includes('示例产品 3 个：补译文 1 个（其中 1 个同步更新了已发布快照，1 个标记为翻译完成）'));
  assert.ok(output.some((line) => line.includes('跳过 1 个：内容与当前预置不一致')));
  assert.ok(output.some((line) => line.includes('跳过 1 个：翻译任务进行中')));

  // 幂等：补过的字段已有译文，再跑一遍不再写库
  const again = createFakeConn({ products: conn.state.products });
  const secondLogs = await collectLogs(up, again);
  assert.equal(again.writes.length, 0);
  assert.ok(secondLogs.at(-1).includes('示例产品 3 个：补译文 0 个'));
});

test('迁移 072：预置模板刷新为最新内容；示例产品未改过的板块升级并同步译文与快照，改过的不动', async () => {
  const up = load('072-refresh-demo-compliance-content.cjs');
  const seed = buildDemoProductPayload();
  const statics = buildDemoTranslations();
  const { PREVIOUS_DEMO_SECTIONS } = await import('../src/services/demoSeed.js');
  const previousSection = (field) => ({
    mode: 'list', layout: 'split', mediaFirst: true,
    items: PREVIOUS_DEMO_SECTIONS[field].map(([key, text]) => ({ icon: builtin(key), text })),
    html: '<p>上一版的备用富文本</p>', images: [], texts: [],
  });
  const untouched = {
    id: 210, company_id: 1, model: 'demo7565121', translation_status: 'done', published_version_no: 3,
    safety_warnings: previousSection('safetyWarnings'),
    waste_management: JSON.stringify(previousSection('wasteManagement')),
    compliance_statement: previousSection('complianceStatement'),
    // 英文废旧电池译文与上一版条数一致 → 换；德语条数对不上 → 保留
    translations: { en: { productName: 'Battery', wasteManagement: plain(['Crossed bin', 'Möbius loop']) }, de: { wasteManagement: plain(['Nur eins']) } },
    published_payload: JSON.stringify({
      product: { productName: '电池', safetyWarnings: previousSection('safetyWarnings'), translations: { en: { productName: 'Battery' } } },
      publishedAt: '2026-11-30T00:00:00.000Z',
    }),
  };
  const editedSection = plain(['企业自己改写的说明。']);
  const edited = {
    ...untouched, id: 211, safety_warnings: editedSection, waste_management: editedSection, compliance_statement: editedSection,
    translations: { en: { productName: 'Battery' } }, published_payload: null, published_version_no: 0,
  };
  const conn = createFakeConn({
    templates: [{ id: 2, company_id: 1, name: '示例模板 · 聚合物锂离子电芯', payload: { productName: null, wasteManagement: previousSection('wasteManagement') } }],
    products: [untouched, edited],
  });
  const output = await collectLogs(up, conn);

  const texts = (section) => section.items.map((item) => item.text);
  const [template] = conn.state.templates;
  assert.equal(template.name, '聚合物锂离子电池模板');
  assert.deepEqual(texts(template.payload.wasteManagement), texts(seed.wasteManagement));
  assert.equal(template.payload.productName, null);

  const product = conn.state.products[0];
  for (const [column, field] of [['safety_warnings', 'safetyWarnings'], ['waste_management', 'wasteManagement'], ['compliance_statement', 'complianceStatement']]) {
    assert.deepEqual(texts(product[column]), texts(seed[field]), `${column} 应为最新预置条目`);
    assert.equal(product[column].html, '<p>上一版的备用富文本</p>', '备用富文本不动');
  }
  assert.equal(product.translations.en.productName, 'Battery');
  assert.deepEqual(texts(product.translations.en.wasteManagement), texts(statics.en.wasteManagement));
  assert.deepEqual(texts(product.translations.de.wasteManagement), ['Nur eins']);
  assert.deepEqual(texts(product.translations.fr.safetyWarnings), texts(statics.fr.safetyWarnings));
  const snapshot = JSON.parse(product.published_payload);
  assert.equal(typeof product.published_payload, 'string');
  assert.equal(snapshot.publishedAt, '2026-11-30T00:00:00.000Z');
  assert.deepEqual(texts(snapshot.product.safetyWarnings), texts(seed.safetyWarnings));
  assert.deepEqual(texts(snapshot.product.translations.en.safetyWarnings), texts(statics.en.safetyWarnings));
  assert.deepEqual(conn.state.versions, [{ productId: 210, companyId: 1, versionNo: 3, payload: product.published_payload }]);
  // 企业改过的示例产品一字不动
  assert.deepEqual(conn.state.products[1], edited);
  assert.ok(output.some((line) => line.includes('升级板块：safetyWarnings、wasteManagement、complianceStatement（含已发布快照）')));
  assert.ok(output.some((line) => line.includes('跳过 1 个：已是最新内容或企业改过')));
  assert.ok(output.at(-1).includes('预置模板 1 个：刷新 1 个；示例产品 2 个：升级 1 个（其中 1 个同步更新了已发布快照）'));

  // 幂等：示例产品再跑一遍不再写库（模板每次都刷新为最新内容，属预期）
  const again = createFakeConn({ templates: conn.state.templates, products: conn.state.products });
  await collectLogs(up, again);
  assert.equal(again.writes.filter((write) => write.sql.includes('UPDATE products')).length, 0);
  assert.equal(again.state.versions.length, 0);
});

test('迁移 073：不限型号，与上一版预置逐条相同的产品升级；示例产品、企业改过的与已是最新的产品不动', async () => {
  const up = load('073-upgrade-products-with-demo-compliance-content.cjs');
  const seed = buildDemoProductPayload();
  const statics = buildDemoTranslations();
  const { PREVIOUS_DEMO_SECTIONS } = await import('../src/services/demoSeed.js');
  const previous = (field) => ({
    mode: 'list', layout: 'split', mediaFirst: true,
    items: PREVIOUS_DEMO_SECTIONS[field].map(([key, text]) => ({ icon: builtin(key), text })),
    html: '', images: [], texts: [],
  });
  // 企业用预置模板新建、只改了安全警告的产品：废旧电池管理与符合性声明仍与上一版相同
  const copied = {
    id: 147, company_id: 18, model: 'HI-S225P', translation_status: 'done', published_version_no: 2,
    safety_warnings: plain(['企业自己改写的安全警告。']),
    waste_management: previous('wasteManagement'), compliance_statement: previous('complianceStatement'),
    translations: { en: { productName: 'Solar power bank', wasteManagement: plain(['Crossed bin', 'Möbius loop']), complianceStatement: plain(['CE', 'UKCA', 'RoHS']) } },
    published_payload: JSON.stringify({
      product: { productName: '充电宝', wasteManagement: previous('wasteManagement'), translations: { en: { productName: 'Solar power bank' } } },
      publishedAt: '2026-12-01T00:00:00.000Z',
    }),
  };
  // 已在 072 升级的示例产品 / 企业全部改过的产品
  const demo = { ...demoProductRow(), id: 113, company_id: 3, waste_management: seed.wasteManagement, safety_warnings: seed.safetyWarnings, compliance_statement: seed.complianceStatement };
  const edited = { ...demoProductRow(), id: 3, company_id: 3, safety_warnings: plain(['企业自己的安全警告。']), waste_management: plain(['企业自己的回收说明。']), compliance_statement: plain(['企业自己的声明。']) };
  const conn = createFakeConn({ products: [copied, demo, edited] });
  const output = await collectLogs(up, conn);

  const texts = (section) => section.items.map((item) => item.text);
  const product = conn.state.products[0];
  assert.deepEqual(texts(product.safety_warnings), ['企业自己改写的安全警告。'], '企业改过的板块不动');
  assert.deepEqual(texts(product.waste_management), texts(seed.wasteManagement));
  assert.deepEqual(texts(product.compliance_statement), texts(seed.complianceStatement));
  // 条数与上一版一致的译文换成最新固定译文，其它译文保留
  assert.equal(product.translations.en.productName, 'Solar power bank');
  assert.deepEqual(texts(product.translations.en.wasteManagement), texts(statics.en.wasteManagement));
  assert.deepEqual(texts(product.translations.en.complianceStatement), texts(statics.en.complianceStatement));
  assert.equal(Object.hasOwn(product.translations.en, 'safetyWarnings'), false);
  const snapshot = JSON.parse(product.published_payload);
  assert.deepEqual(texts(snapshot.product.wasteManagement), texts(seed.wasteManagement));
  assert.equal(snapshot.publishedAt, '2026-12-01T00:00:00.000Z');
  assert.deepEqual(conn.state.versions, [{ productId: 147, companyId: 18, versionNo: 2, payload: product.published_payload }]);
  assert.deepEqual(conn.state.products[1], demo, '示例产品不再变更');
  assert.deepEqual(conn.state.products[2], edited, '企业改过的产品不动');
  assert.ok(output.some((line) => line.includes('产品 147（企业 18，型号 HI-S225P）升级板块：wasteManagement、complianceStatement（含已发布快照）')));
  assert.ok(output.some((line) => line.includes('跳过 2 个：与上一版预置不同或已是最新')));
  assert.ok(output.at(-1).includes('产品 3 个：升级 1 个（其中 1 个同步更新了已发布快照）'));
});
