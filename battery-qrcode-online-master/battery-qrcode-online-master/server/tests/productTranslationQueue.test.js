import test from 'node:test';
import assert from 'node:assert/strict';
import { BACKGROUND_TRANSLATE_TARGETS } from '../../shared/autoTranslate.js';
import {
  BACKGROUND_TRANSLATION_TOTAL, buildBackgroundTranslations, buildPublishedTranslationSync,
  commitBackgroundTranslations, existingTranslatedLanguages, hasTranslatableSource, hasUntranslatedSections, incompleteBackgroundLanguages, mergeFieldTranslations, missingTranslationFields, pickMissingEnglishFields, shouldQueueTranslations,
  attachmentsNeedingNameTranslation, preserveUntranslatedFields,
  translationSourceKey, translationSourceUnchanged, untranslatedSectionFields, withoutUntranslatedSections,
} from '../src/services/productTranslationQueue.js';

test('后台目标语言不包含英文，且数量为 24', () => {
  assert.equal(BACKGROUND_TRANSLATION_TOTAL, 24);
  assert.equal(BACKGROUND_TRANSLATE_TARGETS.includes('en'), false);
});

test('后台译文覆盖其余语言，但保留英文与人工维护内容', () => {
  const result = buildBackgroundTranslations({
    en: { productName: 'Battery' },
    de: { productName: 'Manuell' },
  }, {
    en: { productName: 'Should be ignored' },
    de: { productName: 'Batterie' },
    fr: { productName: 'Batterie' },
  });
  assert.deepEqual(result, {
    en: { productName: 'Battery' },
    de: { productName: 'Batterie' },
    fr: { productName: 'Batterie' },
  });
});

test('翻译期间只保存了不可译内容时，本轮译文仍有效；中文改过才作废', () => {
  const before = translationSourceKey({ product_name: '动力电池', safety_warnings: { mode: 'list', items: [{ text: '远离火源' }] }, weight_g: 10, nominal_voltage_mv: 3700, lock_version: 3 });
  // 只改了重量、电压、版本号：可译中文没变
  assert.equal(translationSourceUnchanged(before, { product_name: '动力电池', safety_warnings: { mode: 'list', items: [{ text: '远离火源' }] }, weight_g: 12, nominal_voltage_mv: 3800, lock_version: 9 }), true);
  // 改了可译中文
  assert.equal(translationSourceUnchanged(before, { product_name: '动力电池', safety_warnings: { mode: 'list', items: [{ text: '远离火源与高温' }] }, weight_g: 10, lock_version: 4 }), false);
  assert.equal(translationSourceUnchanged(before, { product_name: '储能电池', safety_warnings: { mode: 'list', items: [{ text: '远离火源' }] }, weight_g: 10, lock_version: 4 }), false);
});

test('只有存在可翻译中文内容时才把保存加入后台队列', () => {
  assert.equal(hasTranslatableSource({ productName: '电池', model: 'M1' }), true);
  assert.equal(hasTranslatableSource({ productName: '', model: 'M1', chargeCurrent: '0.5C' }), false);
  assert.equal(hasTranslatableSource({
    productName: '', overview: { mode: 'list', items: [{ icon: null, text: '内容' }] },
  }), true);
});

test('只有点击保存产品按钮才加入后台翻译队列，自动保存不触发', () => {
  // 自动保存（含中文内容有变化）一律不翻译
  assert.equal(shouldQueueTranslations({ changedFields: ['productName'], requestTranslation: false }), false);
  assert.equal(shouldQueueTranslations({ changedFields: ['model'], requestTranslation: false }), false);
  assert.equal(shouldQueueTranslations({ requestTranslation: false, translationStatus: 'idle' }), false);
  // 手动保存：即使中文已被自动保存落库、上次翻译已完成，也要按最新内容重译
  assert.equal(shouldQueueTranslations({ requestTranslation: true, translationStatus: 'idle' }), true);
  assert.equal(shouldQueueTranslations({ requestTranslation: true, translationStatus: 'failed' }), true);
  assert.equal(shouldQueueTranslations({ requestTranslation: true, translationStatus: 'done' }), true);
  // 正在翻译中的任务由队列自行合并，不重复排队
  assert.equal(shouldQueueTranslations({ requestTranslation: true, translationStatus: 'running' }), false);
  assert.equal(shouldQueueTranslations({ requestTranslation: true, translationStatus: 'pending' }), false);
});

test('已发布且无未发布修改时，后台译文同步进当前公开快照', () => {
  const row = {
    status: 'published', review_status: 'approved', published_version_no: 3,
    published_payload: JSON.stringify({
      product: { id: 9, productName: '电池', translations: { en: { productName: 'Battery' } } },
      attachments: [{ id: 1 }], publishedAt: '2026-11-06T00:00:00.000Z',
    }),
  };
  const translations = { en: { productName: 'Battery' }, de: { productName: 'Batterie' } };
  const sync = buildPublishedTranslationSync(row, translations);
  assert.equal(sync.versionNo, 3);
  const payload = JSON.parse(sync.payload);
  assert.deepEqual(payload.product.translations, translations);
  assert.equal(payload.product.productName, '电池');
  assert.deepEqual(payload.attachments, [{ id: 1 }]);
  assert.equal(payload.publishedAt, '2026-11-06T00:00:00.000Z');
});

test('草稿、有未发布修改或缺少公开快照的产品不同步后台译文', () => {
  const translations = { de: { productName: 'Batterie' } };
  const base = {
    status: 'published', review_status: 'approved', published_version_no: 3,
    published_payload: JSON.stringify({ product: { id: 9, translations: {} }, attachments: [] }),
  };
  assert.equal(buildPublishedTranslationSync({ ...base, status: 'draft' }, translations), null);
  assert.equal(buildPublishedTranslationSync({ ...base, review_status: 'unreviewed' }, translations), null);
  assert.equal(buildPublishedTranslationSync({ ...base, published_payload: null }, translations), null);
  assert.equal(buildPublishedTranslationSync({ ...base, published_version_no: null }, translations), null);
});

const fakeTransaction = (row, calls) => async (work) => work({
  query: async (sql, params) => {
    const normalized = sql.trim();
    calls.push({ sql: normalized, params });
    return normalized.startsWith('SELECT') ? [row] : { affectedRows: 1 };
  },
});

const publishedRow = (reviewStatus) => ({
  lock_version: 7, translations: JSON.stringify({ en: { productName: 'Battery' } }),
  status: 'published', review_status: reviewStatus, published_version_no: 3,
  published_payload: JSON.stringify({
    product: { id: 9, productName: '电池', translations: { en: { productName: 'Battery' } } },
    attachments: [{ id: 1 }], publishedAt: '2026-11-06T00:00:00.000Z',
  }),
});

test('翻译完成时把译文写进当前公开快照和当前发布版本', async () => {
  const calls = [];
  const job = { rerun: false };
  const applied = await commitBackgroundTranslations({
    companyId: 3, productId: 9, lockVersion: 7,
    translations: { de: { productName: 'Batterie' } }, warnings: [], job,
  }, fakeTransaction(publishedRow('approved'), calls));
  assert.equal(applied, true);
  assert.equal(job.rerun, false);
  const productUpdate = calls.find(({ sql }) => sql.startsWith('UPDATE products'));
  assert.equal(productUpdate.params.length, 9);
  assert.equal(JSON.parse(productUpdate.params[0]).de.productName, 'Batterie');
  assert.equal(JSON.parse(productUpdate.params[0]).en.productName, 'Battery');
  assert.equal(productUpdate.params[1], null);
  const payload = JSON.parse(productUpdate.params[5]);
  assert.equal(payload.product.translations.de.productName, 'Batterie');
  assert.equal(payload.product.productName, '电池');
  assert.deepEqual(payload.attachments, [{ id: 1 }]);
  assert.deepEqual(productUpdate.params.slice(6), [9, 3, 7]);
  const versionUpdate = calls.find(({ sql }) => sql.startsWith('UPDATE product_versions'));
  assert.equal(JSON.parse(versionUpdate.params[0]).product.translations.de.productName, 'Batterie');
  assert.deepEqual(versionUpdate.params.slice(1), [9, 3, 3]);
});

test('发布后仍有未发布修改时，译文只写入编辑态，不改动公开快照', async () => {
  const calls = [];
  const applied = await commitBackgroundTranslations({
    companyId: 3, productId: 9, lockVersion: 7,
    translations: { de: { productName: 'Batterie' } }, warnings: [], job: { rerun: false },
  }, fakeTransaction(publishedRow('unreviewed'), calls));
  assert.equal(applied, true);
  const productUpdate = calls.find(({ sql }) => sql.startsWith('UPDATE products'));
  assert.equal(productUpdate.params.length, 8);
  assert.equal(calls.some(({ sql }) => sql.startsWith('UPDATE product_versions')), false);
});

test('译文落库时同步写入「译文对应的中文源」基线：全量替换、增量按字段合并', async () => {
  const fullCalls = [];
  await commitBackgroundTranslations({
    companyId: 3, productId: 9, lockVersion: 7,
    translations: { de: { productName: 'Batterie' } }, warnings: [], job: { rerun: false },
    sourceFields: { productName: '电池', category: '锂离子电池' }, replaceSource: true,
  }, fakeTransaction({ ...publishedRow('approved'), translated_source: JSON.stringify({ productName: '旧名', overview: '旧简介' }) }, fullCalls));
  // 全量任务：基线整体替换为本次中文源，旧字段不残留
  const fullUpdate = fullCalls.find(({ sql }) => sql.startsWith('UPDATE products'));
  assert.deepEqual(JSON.parse(fullUpdate.params[1]), { productName: '电池', category: '锂离子电池' });

  const incrementalCalls = [];
  await commitBackgroundTranslations({
    companyId: 3, productId: 9, lockVersion: 7,
    translations: { de: { productName: 'Batterie' } }, warnings: [], job: { rerun: false },
    incremental: true, sourceFields: { productName: '新名' },
  }, fakeTransaction({ ...publishedRow('approved'), translated_source: JSON.stringify({ productName: '旧名', overview: '旧简介' }) }, incrementalCalls));
  const incrementalUpdate = incrementalCalls.find(({ sql }) => sql.startsWith('UPDATE products'));
  // 增量任务：只更新本次翻译的字段，其余基线保持不变
  assert.deepEqual(JSON.parse(incrementalUpdate.params[1]), { productName: '新名', overview: '旧简介' });
});

test('提交期间产品被再次保存时按最新中文重跑翻译', async () => {
  const calls = [];
  const job = { rerun: false };
  const applied = await commitBackgroundTranslations({
    companyId: 3, productId: 9, lockVersion: 7,
    translations: { de: { productName: 'Batterie' } }, warnings: [], job,
  }, fakeTransaction({ ...publishedRow('approved'), lock_version: 8 }, calls));
  assert.equal(applied, false);
  assert.equal(job.rerun, true);
  assert.equal(calls.some(({ sql }) => sql.startsWith('UPDATE')), false);
});

test('英文即时翻译未完成时，后台只补齐英文空缺字段', () => {
  const result = buildBackgroundTranslations(
    { en: { productName: 'Battery' } },
    { en: { productName: 'Should be ignored', overview: 'Overview' }, de: { productName: 'Batterie' } },
  );
  assert.deepEqual(result.en, { productName: 'Battery', overview: 'Overview' });
  assert.deepEqual(result.de, { productName: 'Batterie' });
});

test('完全没有英文译文时，后台兜底建立英文内容', () => {
  assert.deepEqual(buildBackgroundTranslations({}, { en: { productName: 'Battery' } }).en, { productName: 'Battery' });
});

test('后台英文兜底只挑中文有值且英文为空的字段', () => {
  const fields = {
    productName: '电池',
    overview: { mode: 'list', items: [{ icon: null, text: '说明' }] },
    certifications: [],
    empty: '',
  };
  const translations = { en: { productName: 'Battery', overview: null }, de: { productName: 'Batterie' } };
  const missing = pickMissingEnglishFields(fields, translations);
  assert.deepEqual(Object.keys(missing), ['overview']);
  assert.equal(missing.overview.items[0].text, '说明');
});

test('英文译文齐全时后台不重复翻译英文', () => {
  assert.deepEqual(pickMissingEnglishFields({ productName: '电池' }, { en: { productName: 'Battery' } }), {});
});

test('仅英文兜底任务保留其它语言译文，主动翻译才覆盖目标语言', () => {
  const existing = { en: { productName: 'Cell' }, de: { productName: 'Zelle' } };
  // 默认任务 targets=[]：只补英文空缺，德文原样保留，不产生其它语种的覆盖
  assert.deepEqual(
    buildBackgroundTranslations(existing, { en: { internalName: 'Core' } }, []),
    { en: { productName: 'Cell', internalName: 'Core' }, de: { productName: 'Zelle' } },
  );
  // 主动翻译 targets=['de']：只更新德文，英文人工内容保留
  assert.deepEqual(
    buildBackgroundTranslations(existing, { de: { productName: 'Neue Zelle' } }, ['de']),
    { en: { productName: 'Cell' }, de: { productName: 'Neue Zelle' } },
  );
});

test('主动翻译可把仅英文任务升级为全量，全量任务在跑时不重复排队', () => {
  assert.equal(shouldQueueTranslations({ requestTranslation: true, translationStatus: 'running', translationTotal: 1, includeOtherLanguages: true }), true);
  assert.equal(shouldQueueTranslations({ requestTranslation: true, translationStatus: 'pending', translationTotal: 24, includeOtherLanguages: true }), false);
  // 默认（保存/导入）路径遇到运行中的任务一律不重复排队
  assert.equal(shouldQueueTranslations({ requestTranslation: true, translationStatus: 'running', translationTotal: 1 }), false);
  assert.equal(shouldQueueTranslations({ requestTranslation: true, translationStatus: 'done', translationTotal: 24, includeOtherLanguages: true }), true);
});

test('增量译文按字段合并：只覆盖本次翻译的字段，该语言没产出新译文时删掉旧译文', () => {
  const existing = {
    en: { productName: 'Battery', category: 'Portable battery' },
    de: { productName: 'Batterie', category: 'Tragbarer Akku', overview: 'Übersicht' },
    fr: { productName: 'Batterie' },
  };
  const translated = {
    en: { productName: 'Cell' },
    de: { productName: 'Zelle' },
    fr: { productName: '' },
  };
  assert.deepEqual(mergeFieldTranslations(existing, translated), {
    en: { productName: 'Cell', category: 'Portable battery' },
    de: { productName: 'Zelle', category: 'Tragbarer Akku', overview: 'Übersicht' },
    fr: {},
  }, '法语没译出时删掉旧产品名，公开页回退英文/中文而不是展示过期译文');
});

test('增量译文可以新增语言与新增字段，不删除现有字段', () => {
  const existing = { en: { productName: 'Battery' } };
  const translated = { de: { productName: 'Zelle', overview: 'Übersicht' }, en: { overview: 'Overview' } };
  assert.deepEqual(mergeFieldTranslations(existing, translated), {
    en: { productName: 'Battery', overview: 'Overview' },
    de: { productName: 'Zelle', overview: 'Übersicht' },
  });
  assert.deepEqual(mergeFieldTranslations(existing, {}), existing);
  assert.deepEqual(mergeFieldTranslations(null, translated), { en: { overview: 'Overview' }, de: { productName: 'Zelle', overview: 'Übersicht' } });
});

test('增量任务的目标语言 = 产品已有的其它语言译文，不含中文与英文', () => {
  assert.deepEqual(existingTranslatedLanguages({ en: {}, de: {}, fr: {}, zh: {} }).sort(), ['de', 'fr']);
  assert.deepEqual(existingTranslatedLanguages({}), []);
  assert.deepEqual(existingTranslatedLanguages({ ja: {} }), [], '不在语言清单里的代码不译');
});

test('主动翻译只补未译内容：没有译文的语言整门补译，已有译文但缺字段的语言也要补，字段齐全的语言不译', () => {
  const [first, second, third] = BACKGROUND_TRANSLATE_TARGETS;
  const source = { productName: '电芯', chemistry: 'LFP', capacity: '5Ah' };
  const translated = {
    en: { productName: 'Cell' },
    // first 缺两个字段，second 字段齐全，third 完全没有译文，zh 不是后台目标语言
    [first]: { productName: 'X' },
    [second]: { productName: 'X', chemistry: 'LFP', capacity: '5Ah' },
    zh: { productName: '电芯' },
  };
  assert.deepEqual(incompleteBackgroundLanguages(source, translated), BACKGROUND_TRANSLATE_TARGETS.filter((code) => code !== second));
  // 全部语言字段齐全时没有需要补译的语言
  const all = Object.fromEntries(BACKGROUND_TRANSLATE_TARGETS.map((code) => [code, { ...source }]));
  assert.deepEqual(incompleteBackgroundLanguages(source, { en: {}, ...all }), []);
  // 空壳对象（没有任何字段内容）的语言仍视为未翻译；只有空白的译文也算缺
  assert.equal(incompleteBackgroundLanguages(source, { [first]: {} }).length, BACKGROUND_TRANSLATE_TARGETS.length);
  assert.deepEqual(incompleteBackgroundLanguages(source, { [first]: { ...source, capacity: '  ' } }), BACKGROUND_TRANSLATE_TARGETS);
  assert.deepEqual(incompleteBackgroundLanguages(source, null), BACKGROUND_TRANSLATE_TARGETS);
  // 中文没有内容的字段不算缺
  assert.deepEqual(missingTranslationFields({ productName: '电芯', chemistry: '' }, {}), { productName: '电芯' });
  // 英文人工译文只补空缺：已有的英文字段不重翻
  assert.deepEqual(pickMissingEnglishFields(source, { en: { productName: 'Cell' } }), { chemistry: 'LFP', capacity: '5Ah' });
});

test('增量任务提交时按字段合并，已发布且无未发布修改时同步进当前公开快照', async () => {
  const calls = [];
  const row = {
    ...publishedRow('approved'),
    translations: JSON.stringify({ en: { productName: 'Battery' }, de: { productName: 'Batterie', category: 'Akku' } }),
  };
  const applied = await commitBackgroundTranslations({
    companyId: 3, productId: 9, lockVersion: 7, incremental: true,
    translations: { de: { productName: 'Zelle' }, en: { productName: 'Cell' } }, warnings: [], job: { rerun: false },
  }, fakeTransaction(row, calls));
  assert.equal(applied, true);
  const productUpdate = calls.find(({ sql }) => sql.startsWith('UPDATE products'));
  const saved = JSON.parse(productUpdate.params[0]);
  assert.equal(saved.de.productName, 'Zelle');
  assert.equal(saved.de.category, 'Akku', '没翻译的字段保持不动');
  assert.equal(saved.en.productName, 'Cell');
  const payload = JSON.parse(productUpdate.params[5]);
  assert.equal(payload.product.translations.de.productName, 'Zelle');
});

// 线上案例（产品 157）：英文板块的 html 早已译出，后来板块改为逐项、逐项翻译失败回退了中文，
// 整个板块因 html 非空被当成「已翻译」，之后所有补译路径都跳过它，公开页英文一直显示中文逐项。
const docSource = { mode: 'list', items: [{ icon: null, text: '本产品符合欧盟电池指令' }, { icon: null, text: 'UL1642' }] };
const docEnWithChineseItems = { mode: 'list', html: '<p>Declaration of conformity</p>', items: [{ icon: null, text: '本产品符合欧盟电池指令' }, { icon: null, text: 'UL1642' }] };
const docEnDone = { mode: 'list', html: '<p>Declaration of conformity</p>', items: [{ icon: null, text: 'This product complies with the EU Battery Directive' }, { icon: null, text: 'UL1642' }] };

test('板块译文里残留中文（回退了原文）时视为未译：英文补译、其它语言补译都能识别', () => {
  const source = { productName: '电芯', complianceStatement: docSource };
  // 英文：产品名已译、板块非空但逐项是中文 → 仍需补译
  assert.deepEqual(Object.keys(pickMissingEnglishFields(source, { en: { productName: 'Cell', complianceStatement: docEnWithChineseItems } })), ['complianceStatement']);
  // 逐项已译出 → 不重翻
  assert.deepEqual(pickMissingEnglishFields(source, { en: { productName: 'Cell', complianceStatement: docEnDone } }), {});
  // 认证代码等不含中文的条目原样保留不算未译
  assert.deepEqual(untranslatedSectionFields({ complianceStatement: docSource }, { complianceStatement: docEnDone }), []);
  // 其它语言同理
  assert.equal(incompleteBackgroundLanguages(source, { en: { productName: 'Cell' }, ...Object.fromEntries(BACKGROUND_TRANSLATE_TARGETS.map((code) => [code, { productName: 'X', complianceStatement: docEnWithChineseItems }])) }).length, BACKGROUND_TRANSLATE_TARGETS.length);
  assert.deepEqual(incompleteBackgroundLanguages(source, { en: {}, ...Object.fromEntries(BACKGROUND_TRANSLATE_TARGETS.map((code) => [code, { productName: 'X', complianceStatement: docEnDone }])) }), []);
  // 非板块字段不受影响：纯文本译文为空才算未译
  assert.deepEqual(missingTranslationFields({ productName: '电芯', chemistry: 'LFP' }, { chemistry: 'LFP' }), { productName: '电芯' });
});

test('补译任务的 existing 摘掉残留中文的板块字段，让它们参与重翻，其它已有译文照旧跳过', () => {
  const existing = { en: { productName: 'Cell', complianceStatement: docEnWithChineseItems }, de: { productName: 'Zelle', complianceStatement: docEnWithChineseItems } };
  assert.deepEqual(withoutUntranslatedSections(existing, { productName: '电芯', complianceStatement: docSource }), {
    en: { productName: 'Cell' },
    de: { productName: 'Zelle' },
  });
  assert.deepEqual(withoutUntranslatedSections({ de: { productName: 'Zelle', complianceStatement: docEnDone } }, { productName: '电芯', complianceStatement: docSource }), { de: { productName: 'Zelle', complianceStatement: docEnDone } });
});

test('后台重翻出的英文板块替换旧译文，其余英文人工译文保留', () => {
  const existing = { en: { productName: 'Battery', complianceStatement: docEnWithChineseItems } };
  // 未指定覆盖字段：英文板块原样保留（旧行为）
  assert.deepEqual(buildBackgroundTranslations(existing, { en: { complianceStatement: docEnDone } }, []).en, existing.en);
  // 指定覆盖字段：板块换成新译文，产品名不动
  assert.deepEqual(buildBackgroundTranslations(existing, { en: { complianceStatement: docEnDone, productName: 'Should be ignored' } }, [], ['complianceStatement']).en, { productName: 'Battery', complianceStatement: docEnDone });
  // 新译文为空（再次失败）时不覆盖
  assert.deepEqual(buildBackgroundTranslations(existing, { en: { complianceStatement: '' } }, [], ['complianceStatement']).en, existing.en);
});

test('落库时按覆盖字段替换英文板块译文', async () => {
  const calls = [];
  const row = {
    ...publishedRow('unreviewed'),
    translations: JSON.stringify({ en: { productName: 'Battery', complianceStatement: docEnWithChineseItems } }),
  };
  await commitBackgroundTranslations({
    companyId: 3, productId: 9, lockVersion: 7, overwriteEnglish: ['complianceStatement'],
    translations: { en: { complianceStatement: docEnDone } }, warnings: [], job: { rerun: false }, targets: [],
  }, fakeTransaction(row, calls));
  const saved = JSON.parse(calls.find(({ sql }) => sql.startsWith('UPDATE products')).params[0]);
  assert.equal(saved.en.productName, 'Battery');
  assert.equal(saved.en.complianceStatement.items[0].text, 'This product complies with the EU Battery Directive');
});

test('hasUntranslatedSections: all languages present but a section still contains Chinese', () => {
  const source = { productName: '电芯', complianceStatement: docSource };
  const all = Object.fromEntries(BACKGROUND_TRANSLATE_TARGETS.map((code) => [code, { productName: 'X', complianceStatement: docEnDone }]));
  assert.equal(hasUntranslatedSections({ ...source, translations: { en: { productName: 'Cell', complianceStatement: docEnWithChineseItems }, ...all } }), true);
  assert.equal(hasUntranslatedSections({ ...source, translations: { en: { productName: 'Cell', complianceStatement: docEnDone }, ...all } }), false);
  // inherited section is translated by company config: residue in product does not count
  assert.equal(hasUntranslatedSections({ ...source, inheritedFields: ['complianceStatement'], translations: { en: { complianceStatement: docEnWithChineseItems } } }), false);
});

test('全量重翻：没译出的字段保留原有译文，原本没有译文的保持缺失', () => {
  const source = { productName: '电芯', chemistry: 'LFP', complianceStatement: docSource };
  const existing = {
    // de：产品名与板块都已有译文
    de: { productName: 'Zelle', complianceStatement: docEnDone, manualNote: '不在本次翻译范围内' },
    // fr：只有产品名有译文
    fr: { productName: 'Pile' },
    // ja：没有任何译文
    ja: {},
  };
  const translated = {
    // 引擎失败：产品名留空、板块回退成中文；化学式按规则原样保留
    de: { productName: '', chemistry: 'LFP', complianceStatement: docSource },
    fr: { productName: '', chemistry: 'LFP', complianceStatement: docSource },
    ja: { productName: '', chemistry: 'LFP', complianceStatement: docSource },
  };
  preserveUntranslatedFields(existing, translated, source);
  assert.deepEqual(translated.de, { productName: 'Zelle', chemistry: 'LFP', complianceStatement: docEnDone }, '没译出的两个字段沿用原有译文');
  assert.equal(Object.hasOwn(translated.de, 'manualNote'), false, '不在中文源里的字段不凭空补充');
  assert.deepEqual(translated.fr, { productName: 'Pile', chemistry: 'LFP' }, '只有产品名有旧译文：板块保持缺失，公开页按英文回退');
  assert.deepEqual(translated.ja, { chemistry: 'LFP' }, '原本没有译文的语言不会凭空产生内容');
  // 没有任何输入时原样返回
  assert.deepEqual(preserveUntranslatedFields({}, {}, {}), {});
  assert.equal(preserveUntranslatedFields(null, null, source), null);
});

test('需要翻译英文展示名的附件：只挑展示名含中文的，扩展名原样保留', () => {
  const rows = [
    { id: 1, display_name: 'UN38.3 运输鉴定报告.pdf' },
    { id: 2, display_name: 'IEC 62133 Test Report.pdf' },
    { id: 3, display_name: 'CB报告' },
    { id: 4, display_name: '  ' },
    { id: 5, display_name: null },
    { id: 6, display_name: 'UN38.3 中文 EN.pdf' },
  ];
  assert.deepEqual(attachmentsNeedingNameTranslation(rows), [
    { id: 1, displayName: 'UN38.3 运输鉴定报告.pdf' },
    { id: 3, displayName: 'CB报告' },
    { id: 6, displayName: 'UN38.3 中文 EN.pdf' },
  ]);
  assert.deepEqual(attachmentsNeedingNameTranslation([]), []);
  assert.deepEqual(attachmentsNeedingNameTranslation(null), []);
});

test('附件英文展示名与译文一样同步进当前公开快照；快照里没有的附件不凭空添加', () => {
  const translations = { de: { productName: 'Batterie' } };
  const row = publishedRow('approved');
  const names = { 1: 'UN38.3 Test Report', 2: '', 99: '不在快照里', bad: '无效编号' };
  const synced = buildPublishedTranslationSync(row, translations, names);
  const payload = JSON.parse(synced.payload);
  assert.deepEqual(payload.attachments, [{ id: 1, displayNameEn: 'UN38.3 Test Report' }], '空名称与无效编号被忽略');
  assert.equal(payload.product.translations.de.productName, 'Batterie');
  assert.equal(payload.product.productName, '电池');
  // 不传展示名时快照里的附件原样保留
  assert.deepEqual(JSON.parse(buildPublishedTranslationSync(row, translations).payload).attachments, [{ id: 1 }]);
  // 有未发布修改时不同步
  assert.equal(buildPublishedTranslationSync(publishedRow('unreviewed'), translations, names), null);
});

test('提交译文时把附件英文展示名写回附件记录，并与译文在同一事务里', async () => {
  const calls = [];
  const applied = await commitBackgroundTranslations({
    companyId: 3, productId: 9, lockVersion: 7,
    translations: { de: { productName: 'Batterie' } }, warnings: [], job: { rerun: false },
    attachmentNames: { 1: 'UN38.3 Test Report', 2: '', bad: '无效' },
  }, fakeTransaction(publishedRow('approved'), calls));
  assert.equal(applied, true);
  const productUpdate = calls.find(({ sql }) => sql.startsWith('UPDATE products'));
  const attachmentUpdates = calls.filter(({ sql }) => sql.startsWith('UPDATE attachments'));
  assert.equal(attachmentUpdates.length, 1, '空名称与无效编号不写库');
  assert.match(attachmentUpdates[0].sql, /display_name_en=\? WHERE id=\? AND product_id=\? AND company_id=\? AND deleted_at IS NULL/);
  assert.deepEqual(attachmentUpdates[0].params, ['UN38.3 Test Report', 1, 9, 3]);
  assert.ok(calls.indexOf(productUpdate) < calls.indexOf(attachmentUpdates[0]), '先锁定产品版本，再写附件');
  const payload = JSON.parse(productUpdate.params[5]);
  assert.equal(payload.attachments[0].displayNameEn, 'UN38.3 Test Report', '公开快照同步更新');
  const versionUpdate = calls.find(({ sql }) => sql.startsWith('UPDATE product_versions'));
  assert.equal(JSON.parse(versionUpdate.params[0]).attachments[0].displayNameEn, 'UN38.3 Test Report', '当前发布版本同步更新');
});
