import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COMPLIANCE_FIELDS, applyCompanyCompliance, defaultInheritedFields, isLegacySystemDefaultSection,
  parseInheritedFields,
} from '../../shared/companyCompliance.js';
import { AUTO_TRANSLATE_TARGETS, pickProductTranslatableSource } from '../../shared/autoTranslate.js';
import { buildDemoProductPayload, buildDemoTemplatePayload } from '../../shared/demoSeed.js';
import { productPayload } from '../src/services/products.js';
import { englishTranslationScope, mergeComplianceTranslations } from '../src/services/companyCompliance.js';
import { isDemoDefaultSection } from '../src/services/demoSeed.js';

const section = (texts) => ({ mode: 'list', items: texts.map((text) => ({ icon: null, text })), html: '', images: [], texts: [] });

test('引用板块列表：接受数组或 JSON 文本，只保留合法板块并按固定顺序返回', () => {
  assert.deepEqual(parseInheritedFields(undefined), []);
  assert.deepEqual(parseInheritedFields(null), []);
  assert.deepEqual(parseInheritedFields('{bad json'), []);
  assert.deepEqual(parseInheritedFields({ a: 1 }), []);
  assert.deepEqual(parseInheritedFields(['complianceStatement', 'safetyWarnings', 'unknown']), ['safetyWarnings', 'complianceStatement']);
  assert.deepEqual(parseInheritedFields(JSON.stringify(['wasteManagement'])), ['wasteManagement']);
  assert.deepEqual(defaultInheritedFields(), [...COMPLIANCE_FIELDS]);
});

test('可翻译字段去掉引用企业配置的板块：这些板块不在产品里重复翻译', () => {
  // 表单默认值里的其它可翻译字段（类别、循环寿命……）不受影响，这里只看四个板块的有无
  const picked = (values) => ['safetyWarnings', 'wasteManagement', 'complianceStatement', 'productName'].filter((key) => Object.hasOwn(pickProductTranslatableSource(values), key));
  const values = {
    productName: '电池', safetyWarnings: section(['企业统一配置的内容']),
    wasteManagement: section(['本产品自己的回收说明']), complianceStatement: section(['声明']),
  };
  assert.deepEqual(picked(values), ['safetyWarnings', 'wasteManagement', 'complianceStatement', 'productName']);
  assert.deepEqual(picked({ ...values, inheritedFields: ['safetyWarnings', 'complianceStatement'] }), ['wasteManagement', 'productName']);
  assert.deepEqual(picked({ ...values, inherited_fields: JSON.stringify(['safetyWarnings']) }), ['wasteManagement', 'complianceStatement', 'productName']);
});

test('公开页取值：引用板块换成企业配置的内容与译文；企业没有内容的板块保留产品自己的；不修改入参', () => {
  const company = {
    safetyWarnings: section(['统一的安全警告']),
    complianceStatement: section(['统一的符合性声明']),
    translations: { en: { safetyWarnings: section(['Shared safety warning']), complianceStatement: section(['Shared declaration']) } },
  };
  const product = {
    safetyWarnings: section(['产品自己的安全警告']),
    complianceStatement: section(['产品自己的声明']),
    environmentalImpact: section(['产品自己的环境影响']),
    inheritedFields: ['safetyWarnings', 'environmentalImpact', 'complianceStatement'],
    translations: { en: { safetyWarnings: section(['Own safety warning']), environmentalImpact: section(['Own impact']) }, fr: { productName: 'Batterie' } },
  };
  const snapshot = JSON.parse(JSON.stringify(product));
  const next = applyCompanyCompliance(product, company);
  assert.deepEqual(product, snapshot, '入参不被修改');
  assert.equal(next.safetyWarnings.items[0].text, '统一的安全警告');
  assert.equal(next.complianceStatement.items[0].text, '统一的符合性声明');
  assert.equal(next.translations.en.safetyWarnings.items[0].text, 'Shared safety warning');
  assert.equal(next.translations.en.complianceStatement.items[0].text, 'Shared declaration');
  // 企业没有该语言的译文：清掉产品自己的旧译文，公开页按「英文 → 中文」回退
  assert.equal(Object.hasOwn(next.translations.fr, 'safetyWarnings'), false);
  assert.equal(next.translations.fr.productName, 'Batterie');
  // 企业配置里没有内容的板块：保留产品自己的内容与译文
  assert.equal(next.environmentalImpact.items[0].text, '产品自己的环境影响');
  assert.equal(next.translations.en.environmentalImpact.items[0].text, 'Own impact');
  // 没有引用或没有企业配置：原样返回
  assert.equal(applyCompanyCompliance({ ...product, inheritedFields: [] }, company).safetyWarnings.items[0].text, '产品自己的安全警告');
  assert.equal(applyCompanyCompliance(product, null), product);
});

test('系统默认文案判定：新建产品自动带出的默认值（逐项 / 富文本 / 带图标 / 带图片）都算默认，改过文字的不算', () => {
  const defaultSafety = ['远离高温、火源与阳光直射。', '不得拆卸、挤压、刺穿、短路或焚烧电池。', '如电池鼓胀、漏液、损坏或异常发热，请立即停止使用。'];
  assert.equal(isLegacySystemDefaultSection('safetyWarnings', section(defaultSafety)), true);
  // 带图标与备用富文本（备份与条目内容相同，不能重复计入）
  assert.equal(isLegacySystemDefaultSection('safetyWarnings', {
    mode: 'list', html: `<p>${defaultSafety.join('</p><p>')}</p>`, images: [], texts: [],
    items: defaultSafety.map((text, index) => ({ icon: { type: 'builtin', key: ['no-fire', 'no-disassemble', 'hazard'][index] }, text })),
  }), true);
  assert.equal(isLegacySystemDefaultSection('safetyWarnings', JSON.stringify(section(defaultSafety))), true, 'JSON 文本形态');
  // 自由编排：默认声明 + 企业插入的 CE 图标，文字没改也算默认
  assert.equal(isLegacySystemDefaultSection('complianceStatement', {
    mode: 'html', items: [], images: [], texts: [],
    html: '<p><img src="https://cdn.example.com/ce.png"> 特此声明，本产品符合欧盟电池法规&nbsp;Regulation (EU) 2023/1542 及其他适用法规与协调标准的要求。</p>',
  }), true);
  // 更早一版示例模板的废旧电池富文本
  assert.equal(isLegacySystemDefaultSection('wasteManagement', {
    mode: 'html', items: [], images: [], texts: [],
    html: '<p>基于欧盟电池法规（EU 2023/1542）</p><p>1. 防止电池的早期浪费</p><p>只使用原装的配套充电器充电；避免过度充电、过热和极端寒冷。</p><p>将电池从未使用的设备中取出，存放在阴凉干燥的地方，远离金属物品。</p><p>选择经认证的耐用电池，以减少频繁更换。</p><p>2. 废旧电池处理规则</p><p>印有交叉式轮式垃圾桶标志的电池不得扔进生活垃圾桶。</p><p>免费退回旧电池:当地电子商店、超市、社区回收容器或官方废物站。无需购买新产品进行配送。</p><p>3. 安全提示</p><p>用绝缘胶带密封肿胀或漏液的电池端子。切勿手动拆卸电池，以避免泄漏和火灾风险。</p><p>4. 环保提醒</p><p>适当回收利用锂、钴等原材料，防止重金属污染土壤和水源。正确的电池分类是您的环保责任。</p>',
  }), true);
  // 企业改过文字 / 空内容 / 没有默认值的板块：不算默认
  assert.equal(isLegacySystemDefaultSection('safetyWarnings', section([...defaultSafety.slice(0, 2), '企业自己写的第三条。'])), false);
  assert.equal(isLegacySystemDefaultSection('safetyWarnings', null), false);
  assert.equal(isLegacySystemDefaultSection('safetyWarnings', { mode: 'html', html: '', items: [], images: [], texts: [] }), false);
  assert.equal(isLegacySystemDefaultSection('carbonFootprintNote', section(['任意说明'])), false);
});

test('产品保存：未传引用方式时默认全部引用企业统一配置；传了数组（含空数组）以传入为准', () => {
  const base = { productName: '电池', model: 'M-1' };
  assert.deepEqual(JSON.parse(productPayload(base).inherited_fields), [...COMPLIANCE_FIELDS], '新建 / 示例产品 / Excel 导入未传时默认引用');
  assert.deepEqual(JSON.parse(productPayload({ ...base, inheritedFields: null }).inherited_fields), [...COMPLIANCE_FIELDS]);
  // 企业把全部板块改成「本产品自定义」后再保存，不能被默认值改回引用
  assert.deepEqual(JSON.parse(productPayload({ ...base, inheritedFields: [] }).inherited_fields), []);
  assert.deepEqual(JSON.parse(productPayload({ ...base, inheritedFields: ['safetyWarnings'] }).inherited_fields), ['safetyWarnings']);
});

test('预置示例模板与示例产品显式带上「全部引用企业统一配置」', () => {
  assert.deepEqual(buildDemoTemplatePayload().inheritedFields, [...COMPLIANCE_FIELDS]);
  assert.deepEqual(JSON.parse(productPayload(buildDemoProductPayload()).inherited_fields), [...COMPLIANCE_FIELDS]);
});

test('板块文字仍与预置示例逐字相同才算「不是企业自己填的」', () => {
  const seed = buildDemoTemplatePayload();
  assert.equal(isDemoDefaultSection('safetyWarnings', seed.safetyWarnings), true);
  assert.equal(isDemoDefaultSection('safetyWarnings', JSON.stringify(seed.safetyWarnings)), true, 'JSON 文本形态');
  // 只是版式不同、或换到自由编排（备用富文本是同一份文字）仍算预置
  assert.equal(isDemoDefaultSection('wasteManagement', { ...seed.wasteManagement, layout: 'stacked' }), true);
  // 企业改过文字 / 空内容：不算
  const edited = { ...seed.safetyWarnings, items: seed.safetyWarnings.items.map((item, index) => (index ? item : { ...item, text: '企业自己改的第一条' })) };
  assert.equal(isDemoDefaultSection('safetyWarnings', edited), false);
  assert.equal(isDemoDefaultSection('safetyWarnings', null), false);
  assert.equal(isDemoDefaultSection('carbonFootprintNote', { mode: 'html', html: '', items: [], images: [], texts: [] }), false);
});

test('企业配置保存：提交的译文按「语言 → 板块」清洗，已有的其它语言不会被清空', () => {
  const stored = Object.fromEntries(['en', 'de', 'fr', 'nl'].map((code) => [code, {
    safetyWarnings: section([`${code} 安全警告`]),
    complianceStatement: section([`${code} 符合性声明`]),
  }]));
  // 事故场景：页面提交完整译文保存后，24 种语言只剩英文——语言码曾被当成板块名过滤，整列被覆盖成空
  const saved = JSON.parse(mergeComplianceTranslations(structuredClone(stored), stored));
  assert.deepEqual(Object.keys(saved), ['en', 'de', 'fr', 'nl']);
  assert.equal(saved.nl.safetyWarnings.items[0].text, 'nl 安全警告');
  // 只提交一种语言（页面只渲染当前语言的输入框）：其它语言保留，提交的板块以提交为准
  const partial = JSON.parse(mergeComplianceTranslations({
    en: { ...stored.en, complianceStatement: section(['Updated declaration']) },
  }, JSON.stringify(stored)));
  assert.deepEqual(Object.keys(partial), ['en', 'de', 'fr', 'nl']);
  assert.equal(partial.en.complianceStatement.items[0].text, 'Updated declaration');
  assert.equal(partial.de.safetyWarnings.items[0].text, 'de 安全警告');
  // 在页面上把某语言的板块清空：只删除该板块的译文
  const cleared = JSON.parse(mergeComplianceTranslations({ en: { ...stored.en, safetyWarnings: section([]) } }, stored));
  assert.equal(cleared.en.safetyWarnings, null, '该板块译文置空');
  assert.equal(cleared.en.complianceStatement.items[0].text, 'en 符合性声明');
  assert.equal(cleared.fr.safetyWarnings.items[0].text, 'fr 安全警告');
  // 提交空译文：已有译文原样保留；非板块字段与中文不落库
  const empty = JSON.parse(mergeComplianceTranslations({}, stored));
  assert.deepEqual(empty, stored);
  const trimmed = JSON.parse(mergeComplianceTranslations({ en: { ...stored.en, productName: 'Battery', safetyWarnings: section(['x']) }, zh: stored.en }, stored));
  assert.equal(Object.hasOwn(trimmed.en, 'productName'), false);
  assert.equal(Object.hasOwn(trimmed, 'zh'), false);
  // 库里还没有译文：以提交为准；非法语言报 400
  assert.deepEqual(JSON.parse(mergeComplianceTranslations({ en: { safetyWarnings: section(['Warning']) } }, null)), { en: { safetyWarnings: section(['Warning']) } });
  assert.deepEqual(JSON.parse(mergeComplianceTranslations({}, null)), {});
  assert.throws(() => mergeComplianceTranslations({ klingon: {} }, stored), /不支持的语言代码/);
});

test('企业配置翻译任务：改动过的板块英文必须重翻，只补缺失会让英文永久停留在旧文案', () => {
  const translations = { en: { complianceStatement: section(['Old declaration']) }, de: { complianceStatement: section(['Alte Erklärung']) } };
  const fields = { complianceStatement: section(['新的符合性声明']) };
  // 保存触发的任务（改动板块）：英文在范围内（覆盖旧译文）
  assert.deepEqual(englishTranslationScope(['complianceStatement'], fields, translations), fields);
  // 补译任务（fillMissing / 默认）：英文只补缺，不覆盖已有译文
  assert.deepEqual(englishTranslationScope(null, fields, translations), {});
  assert.deepEqual(englishTranslationScope(null, fields, { de: {} }), fields);
});

test('新建企业的预置合规配置：固定译文不能残留中文，否则一出生就显示「部分未译出」', async () => {
  const { presetComplianceRow, serializeCompliance } = await import('../src/services/companyCompliance.js');
  const serialized = serializeCompliance(presetComplianceRow());
  // 逐项模式下未展示的备用富文本（html）不译也不带进译文，各语言板块译文的 html 必须为空
  assert.equal(serialized.untranslatedSections, false);
  assert.equal(serialized.translationStatus, 'done');
  assert.equal(serialized.translatedLanguages.length, AUTO_TRANSLATE_TARGETS.length);
  for (const [language, fields] of Object.entries(serialized.translations)) {
    for (const field of ['safetyWarnings', 'wasteManagement', 'environmentalImpact', 'complianceStatement']) {
      assert.equal(fields[field]?.html, '', `${language}.${field}.html 应置空`);
    }
  }
});

test('新建企业的预置配置：DoC 条款自带全部语言的固定默认译文，且记入翻译基线', async () => {
  const { presetComplianceRow } = await import('../src/services/companyCompliance.js');
  const { DOC_TRANSLATION_DEFAULTS, mergeDocTranslationDefaults } = await import('../../shared/docConfigTranslations.js');
  const { DOC_FIELDS, DOC_FIELD_DEFAULTS } = await import('../../shared/docConfig.js');
  const row = presetComplianceRow();
  const translations = JSON.parse(row.translations);
  // 每种目标语言的四条 DoC 条款都有译文
  for (const language of Object.keys(DOC_TRANSLATION_DEFAULTS)) {
    for (const field of DOC_FIELDS) {
      assert.ok(translations[language]?.[field], `预置译文缺少 ${language}.${field}`);
      assert.equal(translations[language][field], DOC_TRANSLATION_DEFAULTS[language][field]);
    }
  }
  // 翻译基线里记下中文条款：保存时这些条款不会被当成「有改动」而触发机翻
  const baseline = JSON.parse(row.translated_source);
  for (const field of DOC_FIELDS) assert.equal(baseline[field], DOC_FIELD_DEFAULTS[field]);

  // 合并函数：只补空缺，不覆盖已有译文，也不给企业没有的语言新建条目
  const custom = { en: { docResponsibility: 'Custom wording' }, de: { safetyWarnings: {} } };
  const merged = mergeDocTranslationDefaults(custom, Object.keys(custom));
  assert.equal(merged.en.docResponsibility, 'Custom wording');
  assert.equal(merged.en.docStandards, DOC_TRANSLATION_DEFAULTS.en.docStandards);
  assert.equal(merged.de.docRegulations, DOC_TRANSLATION_DEFAULTS.de.docRegulations);
  assert.equal(Object.hasOwn(merged, 'fr'), false);
  assert.deepEqual(mergeDocTranslationDefaults({ en: { ...DOC_TRANSLATION_DEFAULTS.en } }, ['en']), { en: DOC_TRANSLATION_DEFAULTS.en });
});

test('迁移 074 阶段播种配置：表中还没有 DoC 列时不能写入 doc_responsibility', async () => {
  const { seedCompanyCompliance } = await import('../src/services/companyCompliance.js');
  const calls = [];
  const executor = async (sql, params) => {
    calls.push({ sql, params });
    if (sql.startsWith('SELECT * FROM')) return []; // 没有现存配置行
    if (sql.includes('information_schema.COLUMNS')) {
      // 模拟 074 刚建完表、083 还没执行的状态
      return [['company_id', 'safety_warnings', 'waste_management', 'environmental_impact', 'carbon_footprint_note',
        'compliance_statement', 'translations', 'translated_source', 'translation_status', 'created_by', 'updated_by'].map((COLUMN_NAME) => ({ COLUMN_NAME }))];
    }
    return [{ affectedRows: 1 }];
  };
  assert.equal(await seedCompanyCompliance(executor, 1, 5), true);
  const insert = calls.find((call) => call.sql.startsWith('INSERT INTO'));
  assert.ok(insert);
  assert.equal(insert.sql.includes('doc_responsibility'), false);
  assert.equal(insert.sql.includes('safety_warnings'), true);
});

test('迁移 074 的 tx.query 形态（直接返回 rows）也能播种配置', async () => {
  const { seedCompanyCompliance } = await import('../src/services/companyCompliance.js');
  const columns = ['company_id', 'safety_warnings', 'waste_management', 'environmental_impact', 'carbon_footprint_note',
    'compliance_statement', 'translations', 'translated_source', 'translation_status', 'created_by', 'updated_by'];
  const executor = async (sql) => {
    if (sql.startsWith('SELECT * FROM')) return []; // 包装后的 tx.query：直接是 rows
    if (sql.includes('information_schema.COLUMNS')) return columns.map((COLUMN_NAME) => ({ COLUMN_NAME }));
    return { affectedRows: 1 };
  };
  assert.equal(await seedCompanyCompliance(executor, 2, 5), true);
});

test('新建企业的预置配置：DoC 条款自带全部语言的固定默认译文，且记入翻译基线', async () => {
  const { presetComplianceRow } = await import('../src/services/companyCompliance.js');
  const { DOC_TRANSLATION_DEFAULTS, mergeDocTranslationDefaults } = await import('../../shared/docConfigTranslations.js');
  const { DOC_FIELDS, DOC_FIELD_DEFAULTS } = await import('../../shared/docConfig.js');
  const row = presetComplianceRow();
  const translations = JSON.parse(row.translations);
  // 每种目标语言的四条 DoC 条款都有译文
  for (const language of Object.keys(DOC_TRANSLATION_DEFAULTS)) {
    for (const field of DOC_FIELDS) {
      assert.ok(translations[language]?.[field], `预置译文缺少 ${language}.${field}`);
      assert.equal(translations[language][field], DOC_TRANSLATION_DEFAULTS[language][field]);
    }
  }
  // 翻译基线里记下中文条款：保存时这些条款不会被当成「有改动」而触发机翻
  const baseline = JSON.parse(row.translated_source);
  for (const field of DOC_FIELDS) assert.equal(baseline[field], DOC_FIELD_DEFAULTS[field]);

  // 合并函数：只补空缺，不覆盖已有译文，也不给企业没有的语言新建条目
  const custom = { en: { docResponsibility: 'Custom wording' }, de: { safetyWarnings: {} } };
  const merged = mergeDocTranslationDefaults(custom, Object.keys(custom));
  assert.equal(merged.en.docResponsibility, 'Custom wording');
  assert.equal(merged.en.docStandards, DOC_TRANSLATION_DEFAULTS.en.docStandards);
  assert.equal(merged.de.docRegulations, DOC_TRANSLATION_DEFAULTS.de.docRegulations);
  assert.equal(Object.hasOwn(merged, 'fr'), false);
  assert.deepEqual(mergeDocTranslationDefaults({ en: { ...DOC_TRANSLATION_DEFAULTS.en } }, ['en']), { en: DOC_TRANSLATION_DEFAULTS.en });
});

test('翻译错误明细写入前截断到列长度（1000），语言 × 板块的警告拼接不会让任务失败', async () => {
  const { clipTranslationError } = await import('../src/services/productTranslationQueue.js');
  const long = Array.from({ length: 80 }, (_, index) => `法语 · field${index}：译文仍残留中文，本次结果未采用`).join('；');
  const clipped = clipTranslationError(long);
  assert.ok(clipped.length <= 1000);
  assert.equal(clipped, long.slice(0, 1000));
  assert.equal(clipTranslationError(null), null);
  assert.equal(clipTranslationError(''), null);
  assert.equal(clipTranslationError('短'), '短');
});
