import test from 'node:test';
import assert from 'node:assert/strict';
import {
  backfillProductRow, backfillSectionIcons, convertHtmlSectionToIconList, convertProductRowHtmlSections,
  matchSectionIcon, splitHtmlToPlainTexts,
} from '../src/services/sectionIconBackfill.js';
import { MAX_SECTION_ITEM_TEXT, normalizeSectionContent } from '../../shared/sectionContent.js';
import { mergeLocalizedSection } from '../../shared/localizedProduct.js';

const listSection = (texts) => JSON.stringify({ mode: 'list', items: texts.map((text) => ({ icon: null, text })), html: '', images: [], texts: [] });

test('按条目文字关键词推断图标，认证标志与安全 / 回收类符号各归其位', () => {
  assert.equal(matchSectionIcon('CE 标志：表示本产品符合适用的欧盟法规'), 'ce');
  assert.equal(matchSectionIcon('UKCA 标志'), 'ukca');
  assert.equal(matchSectionIcon('RoHS 标志'), 'rohs');
  assert.equal(matchSectionIcon('远离高温、火源与阳光直射。'), 'no-fire');
  assert.equal(matchSectionIcon('不得拆卸、挤压、刺穿、短路或焚烧电池。'), 'no-disassemble');
  assert.equal(matchSectionIcon('长期存放时保持约 50% 电量，置于阴凉干燥处。'), 'keep-dry');
  assert.equal(matchSectionIcon('不得将废旧电池与生活垃圾混合处置。'), 'no-wheeled-bin');
  assert.equal(matchSectionIcon('请按照当地法规，通过指定收集点或授权回收设施单独回收。'), 'weee');
  assert.equal(matchSectionIcon('电池可回收，请交由授权回收机构处理'), 'recycle');
  assert.equal(matchSectionIcon('电池中的化学物质在不当处理时可能对人体健康与环境造成风险。'), 'hazard');
  assert.equal(matchSectionIcon('如电池鼓胀、漏液、损坏或异常发热，请立即停止使用。'), 'hazard');
});

test('客户改过的「标题：正文」文案按标题判断，正文里的后果描述不干扰', () => {
  // 以下均取自线上真实文案
  assert.equal(matchSectionIcon('请勿浸入水中：请将产品远离水源，切勿将其浸入水中，否则可能导致短路、起火或造成电池永久性损坏。'), 'keep-dry');
  assert.equal(matchSectionIcon('预防：长期存放时，建议将电池电量保持在约 50%，并存放于阴凉干燥处。请勿将充电宝与金属物品混放，以免引发短路。'), 'keep-dry');
  assert.equal(matchSectionIcon('回收与处理：回收的锂电池会经过专业拆解、预处理及材料回收，以实现资源循环利用。'), 'recycle');
  assert.equal(matchSectionIcon('禁止拆解、压碎、短路或焚烧：聚合物锂电池若受损或暴露于高温环境中，存在起火或爆炸的风险。'), 'no-disassemble');
  // 标题判断不出时才按全文判断
  assert.equal(matchSectionIcon('安全操作：若电池受损，请勿自行拆解。'), 'no-disassemble');
  assert.equal(matchSectionIcon('带轮垃圾桶划掉标志：本电池不得作为生活垃圾丢弃，必须单独收集。'), 'no-wheeled-bin');
  assert.equal(matchSectionIcon('Möbius 循环标志：电池可回收，请交由授权回收机构处理。'), 'recycle');
  // 标题和正文都说明不了在讲哪个符号
  assert.equal(matchSectionIcon('儿童安全：请将充电宝及线缆置于儿童无法触及的地方，以防止儿童误食或因玩耍而引发短路。'), null);
});

test('没有把握时不加图标：空白、与符号无关或只有零散字母的文案', () => {
  assert.equal(matchSectionIcon(''), null);
  assert.equal(matchSectionIcon('请使用原装充电器，避免过度充电。'), null);
  // “ce” 只是单词的一部分，不是 CE 标志
  assert.equal(matchSectionIcon('Cell specification and price notice'), null);
  assert.equal(matchSectionIcon('特此声明，本产品符合欧盟电池法规 Regulation (EU) 2023/1542。'), null);
});

test('逐项板块只补空图标：文字、顺序、模式与自由编排内容一字不动', () => {
  const raw = {
    mode: 'list', layout: 'split', mediaFirst: true,
    items: [
      { icon: null, text: '远离高温、火源与阳光直射。' },
      { icon: null, text: '客户自己改过的、与符号无关的说明。' },
      { icon: { url: '/uploads/customer.png' }, text: '不得拆卸、挤压电池。' },
      { icon: { type: 'builtin', key: 'recycle' }, text: '请回收废旧电池。' },
    ],
    html: '<p>切换模式时保留的富文本</p>', images: [], texts: [],
  };
  const before = JSON.parse(JSON.stringify(raw));
  const result = backfillSectionIcons(raw);
  assert.deepEqual(result.added.map((item) => [item.index, item.key]), [[0, 'no-fire']]);
  assert.deepEqual(result.source.items.map((item) => item.text), before.items.map((item) => item.text));
  assert.deepEqual(result.source.items[0].icon, { type: 'builtin', key: 'no-fire' });
  // 未匹配、已有图片图标、已有内置图标的条目都保持原样
  assert.deepEqual(result.source.items.slice(1), before.items.slice(1));
  const { items, ...rest } = result.source;
  const { items: beforeItems, ...beforeRest } = before;
  assert.deepEqual(rest, beforeRest);
});

test('自由编排与轮播模式不加图标，即使负载里存着备用条目', () => {
  const html = JSON.stringify({
    mode: 'html', html: '<p>远离火源</p>',
    items: [{ icon: null, text: '远离高温、火源。' }], images: [], texts: [],
  });
  assert.deepEqual(backfillSectionIcons(html), { source: null, isText: true, added: [] });
  const carousel = JSON.stringify({ mode: 'carousel', items: [{ icon: null, text: '远离火源' }], html: '', images: [], texts: ['远离火源'] });
  assert.equal(backfillSectionIcons(carousel).added.length, 0);
  assert.equal(backfillSectionIcons(null).source, null);
  assert.equal(backfillSectionIcons('{bad json').source, null);
});

test('产品当前内容与已发布快照各自补图标，快照里的板块保持原有对象 / 文本类型', () => {
  const safety = listSection(['远离高温、火源与阳光直射。', '不得拆卸、挤压、刺穿、短路或焚烧电池。']);
  const row = {
    id: 112, safety_warnings: safety,
    waste_management: JSON.stringify({ mode: 'html', html: '<p>基于欧盟电池法规</p>', items: [], images: [], texts: [] }),
    environmental_impact: null,
    compliance_statement: JSON.stringify({ mode: 'html', items: [], html: '<p>特此声明</p>', images: [], texts: [] }),
    published_payload: JSON.stringify({
      product: {
        safetyWarnings: { mode: 'list', items: [{ icon: null, text: '远离高温、火源与阳光直射。' }], html: '', images: [], texts: [] },
        wasteManagement: listSection(['不得将废旧电池与生活垃圾混合处置。']),
        productName: '电池',
      },
      attachments: [], publishedAt: '2026-11-01T00:00:00.000Z',
    }),
  };
  const result = backfillProductRow(row);
  assert.deepEqual(Object.keys(result.columns), ['safety_warnings']);
  assert.deepEqual(JSON.parse(result.columns.safety_warnings).items.map((item) => item.icon?.key), ['no-fire', 'no-disassemble']);
  // 原始行未被改写
  assert.equal(row.safety_warnings, safety);

  const snapshot = JSON.parse(result.snapshot);
  assert.deepEqual(snapshot.product.safetyWarnings.items[0].icon, { type: 'builtin', key: 'no-fire' });
  const waste = JSON.parse(snapshot.product.wasteManagement);
  assert.equal(waste.items[0].icon.key, 'no-wheeled-bin');
  // 快照里除图标外的一切保持不变
  assert.equal(snapshot.product.safetyWarnings.productName, undefined);
  assert.equal(snapshot.product.productName, '电池');
  assert.equal(snapshot.publishedAt, '2026-11-01T00:00:00.000Z');
  assert.deepEqual(result.changes.map((change) => [change.where, change.field, change.key]), [
    ['product', 'safetyWarnings', 'no-fire'],
    ['product', 'safetyWarnings', 'no-disassemble'],
    ['snapshot', 'safetyWarnings', 'no-fire'],
    ['snapshot', 'wasteManagement', 'no-wheeled-bin'],
  ]);
});

test('重复执行不再产生任何变更（幂等）', () => {
  const row = {
    safety_warnings: listSection(['远离高温、火源与阳光直射。']),
    waste_management: null, environmental_impact: null, compliance_statement: null,
    published_payload: JSON.stringify({ product: { safetyWarnings: listSection(['远离火源。']) } }),
  };
  const first = backfillProductRow(row);
  assert.equal(first.changes.length, 2);
  const after = {
    ...row, safety_warnings: first.columns.safety_warnings, published_payload: first.snapshot,
  };
  const second = backfillProductRow(after);
  assert.deepEqual(second, { columns: {}, snapshot: null, changes: [] });
});

/* ---------- 自由编排 → 带图标的逐项输入 ---------- */

const OLD_SAFETY_HTML = '<p>远离高温、火源与阳光直射。</p><p>不得拆卸、挤压、刺穿、短路或焚烧电池。</p><p>如电池鼓胀、漏液、损坏或异常发热，请立即停止使用。</p>';
const OLD_SAFETY_TEXTS = ['远离高温、火源与阳光直射。', '不得拆卸、挤压、刺穿、短路或焚烧电池。', '如电池鼓胀、漏液、损坏或异常发热，请立即停止使用。'];
const htmlSection = (html) => JSON.stringify({ mode: 'html', html, items: [], images: [], texts: [] });

test('富文本按段落拆成纯文本：段落、列表项、标题、换行各成一行，实体还原，空白收敛', () => {
  assert.deepEqual(
    splitHtmlToPlainTexts('<p>远离火源。</p><p>不得拆卸&nbsp;电池 &amp; 焚烧&#12290;</p><h3>注意事项</h3><ul><li>保持干燥</li><li>避免短路</li></ul><p>第一行<br/>第二行</p>'),
    { texts: ['远离火源。', '不得拆卸 电池 & 焚烧。', '注意事项', '保持干燥', '避免短路', '第一行', '第二行'] },
  );
  assert.deepEqual(splitHtmlToPlainTexts('远离火源\n不得拆卸'), { texts: ['远离火源', '不得拆卸'] });
});

test('拆不了就不拆，并给出原因：图片、表格、行内格式、超条数、超字数、空内容', () => {
  assert.equal(splitHtmlToPlainTexts('<p>CE 标志</p><img src="/uploads/ce.png" />').reason, 'image');
  assert.equal(splitHtmlToPlainTexts('<table><tr><td>项目</td></tr></table>').reason, 'complex');
  assert.equal(splitHtmlToPlainTexts('<p><strong>注意：</strong>远离火源</p>').reason, 'inline');
  assert.equal(splitHtmlToPlainTexts('<p><a href="https://example.com">说明书</a></p>').reason, 'inline');
  assert.equal(splitHtmlToPlainTexts(Array.from({ length: 11 }, () => '<p>一段</p>').join('')).reason, 'too-many');
  assert.equal(splitHtmlToPlainTexts(`<p>${'长'.repeat(MAX_SECTION_ITEM_TEXT + 1)}</p>`).reason, 'too-long');
  assert.equal(splitHtmlToPlainTexts('').reason, 'empty');
  assert.equal(splitHtmlToPlainTexts('<p></p><p>   </p>').reason, 'empty');
});

test('不含图片的自由编排转成逐项：文字照搬、按段配图标，原富文本保留', () => {
  const result = convertHtmlSectionToIconList(htmlSection(OLD_SAFETY_HTML), {});
  assert.deepEqual(result.texts, OLD_SAFETY_TEXTS);
  const section = normalizeSectionContent(result.source);
  assert.equal(section.mode, 'list');
  assert.equal(section.layout, 'split');
  assert.equal(section.mediaFirst, true);
  assert.deepEqual(section.items.map((item) => [item.icon?.key, item.text]), [
    ['no-fire', OLD_SAFETY_TEXTS[0]],
    ['no-disassemble', OLD_SAFETY_TEXTS[1]],
    ['hazard', OLD_SAFETY_TEXTS[2]],
  ]);
  // 原富文本原样保留：切回自由编排即恢复
  assert.equal(result.source.html, OLD_SAFETY_HTML);
});

test('这些板块整体不转：不是自由编排、配不出图标、已存有自己的逐项内容、含图片', () => {
  assert.equal(convertHtmlSectionToIconList(listSection(['远离火源。']), {}).reason, 'not-html');
  // 整段都说明不了在讲哪个符号 → 转了也只是换个版式，没有意义
  const statement = htmlSection('<p>特此声明，本产品符合欧盟电池法规 Regulation (EU) 2023/1542。</p>');
  assert.equal(convertHtmlSectionToIconList(statement, {}).reason, 'no-icon');
  // 已有自己的逐项内容：转过去会把客户存的条目覆盖掉
  const withItems = JSON.stringify({ mode: 'html', html: OLD_SAFETY_HTML, items: [{ icon: null, text: '客户自己写的条目' }], images: [], texts: [] });
  assert.equal(convertHtmlSectionToIconList(withItems, {}).reason, 'has-items');
  assert.equal(convertHtmlSectionToIconList(htmlSection(`${OLD_SAFETY_HTML}<img src="/uploads/a.png" />`), {}).reason, 'image');
  assert.equal(convertHtmlSectionToIconList(null, {}).reason, 'not-html');
});

test('各语言译文按同样的段落切开：英文页面显示英文条目，图标取自中文主数据', () => {
  const english = htmlSection('<p>Keep away from heat and fire.</p><p>Do not disassemble, crush or burn.</p><p>Stop using if swollen or leaking.</p>');
  const result = convertHtmlSectionToIconList(htmlSection(OLD_SAFETY_HTML), { en: english });
  assert.deepEqual(Object.keys(result.translated), ['en']);
  const translated = normalizeSectionContent(result.translated.en);
  // 译文不带图标（图标统一取中文主数据），文字是英文
  assert.deepEqual(translated.items.map((item) => [item.icon, item.text]), [
    [null, 'Keep away from heat and fire.'],
    [null, 'Do not disassemble, crush or burn.'],
    [null, 'Stop using if swollen or leaking.'],
  ]);
  assert.equal(translated.mode, 'list');
  const merged = mergeLocalizedSection(result.source, result.translated.en, undefined);
  assert.deepEqual(merged.items.map((item) => [item.icon.key, item.text]), [
    ['no-fire', 'Keep away from heat and fire.'],
    ['no-disassemble', 'Do not disassemble, crush or burn.'],
    ['hazard', 'Stop using if swollen or leaking.'],
  ]);
});

test('译文切不开或段落数对不上时整个板块不转，否则该语言页面会回退成中文或错位', () => {
  const zh = htmlSection(OLD_SAFETY_HTML);
  const cases = {
    'translation:en:count': { en: htmlSection('<p>Only one paragraph.</p>') },
    'translation:en:image': { en: htmlSection(`<p>One</p><p>Two</p><p>Three</p><img src="/uploads/a.png" />`) },
    'translation:en:inline': { en: htmlSection('<p><strong>One</strong></p><p>Two</p><p>Three</p>') },
    'translation:de:too-long': {
      en: htmlSection('<p>One</p><p>Two</p><p>Three</p>'),
      de: htmlSection(`<p>One</p><p>Two</p><p>${'长'.repeat(MAX_SECTION_ITEM_TEXT + 1)}</p>`),
    },
    'translation:fr:has-items': { fr: { mode: 'list', html: '', items: [{ icon: null, text: 'Déjà une liste' }], images: [], texts: [] } },
  };
  for (const [reason, translations] of Object.entries(cases)) {
    const result = convertHtmlSectionToIconList(zh, translations);
    assert.equal(result.reason, reason, JSON.stringify(Object.keys(translations)));
    assert.equal(result.source, undefined);
  }
  // 没有译文的板块不影响；译文为空对象 / 空串的也忽略
  assert.deepEqual(Object.keys(convertHtmlSectionToIconList(zh, { ja: null, ko: '' }).translated), []);
});

test('产品当前内容与已发布快照各自转换，只有确实切开译文时才重写 translations', () => {
  const english = htmlSection('<p>Keep away from heat and fire.</p><p>Do not disassemble, crush or burn.</p><p>Stop using if swollen or leaking.</p>');
  const row = {
    id: 6,
    safety_warnings: htmlSection(OLD_SAFETY_HTML),
    waste_management: listSection(['不得将废旧电池与生活垃圾混合处置。']),
    environmental_impact: null,
    compliance_statement: htmlSection('<p>特此声明，本产品符合欧盟电池法规。</p>'),
    translations: JSON.stringify({ en: { productName: 'Battery', safetyWarnings: JSON.parse(english) } }),
    published_payload: JSON.stringify({
      product: {
        productName: '电池',
        safetyWarnings: htmlSection(OLD_SAFETY_HTML),
        translations: { en: { productName: 'Battery', safetyWarnings: english } },
      },
      publishedAt: '2026-11-01T00:00:00.000Z',
    }),
  };
  const before = JSON.parse(JSON.stringify(row));
  const result = convertProductRowHtmlSections(row);
  // 原始行没有被改写
  assert.deepEqual(row, before);

  assert.deepEqual(Object.keys(result.columns), ['safety_warnings', 'translations']);
  assert.deepEqual(result.converted.map((item) => [item.where, item.field, item.texts.length]), [['product', 'safetyWarnings', 3], ['snapshot', 'safetyWarnings', 3]]);
  const translations = JSON.parse(result.columns.translations);
  assert.equal(translations.en.productName, 'Battery');
  assert.deepEqual(normalizeSectionContent(translations.en.safetyWarnings).items.map((item) => item.text), ['Keep away from heat and fire.', 'Do not disassemble, crush or burn.', 'Stop using if swollen or leaking.']);

  const snapshot = JSON.parse(result.snapshot);
  assert.equal(snapshot.publishedAt, '2026-11-01T00:00:00.000Z');
  assert.deepEqual(normalizeSectionContent(snapshot.product.safetyWarnings).items.map((item) => item.icon?.key), ['no-fire', 'no-disassemble', 'hazard']);
  // 快照里的板块与译文原本是 JSON 文本，写回后保持文本类型
  assert.equal(typeof snapshot.product.safetyWarnings, 'string');
  assert.equal(typeof snapshot.product.translations.en.safetyWarnings, 'string');
  assert.deepEqual(normalizeSectionContent(snapshot.product.translations.en.safetyWarnings).items.map((item) => item.text), ['Keep away from heat and fire.', 'Do not disassemble, crush or burn.', 'Stop using if swollen or leaking.']);

  // 没转的板块只记原因，不进写回列；快照里本来就没有合规声明，属于无需记录的情况
  assert.deepEqual(result.skipped.map((item) => [item.where, item.field, item.reason]), [
    ['product', 'complianceStatement', 'no-icon'],
  ]);
});

test('没有任何译文时不动 translations 列；重复执行不再变更（幂等）', () => {
  const row = {
    id: 7, safety_warnings: htmlSection(OLD_SAFETY_HTML), waste_management: null,
    environmental_impact: null, compliance_statement: null, translations: '{}', published_payload: null,
  };
  const first = convertProductRowHtmlSections(row);
  assert.deepEqual(Object.keys(first.columns), ['safety_warnings']);
  const second = convertProductRowHtmlSections({ ...row, safety_warnings: first.columns.safety_warnings });
  assert.equal(second.converted.length, 0);
  assert.deepEqual(second.columns, {});
  assert.equal(second.snapshot, null);
});
