import { query } from '../db.js';
import { HttpError, parseJson } from '../utils.js';
import {
  AUTO_TRANSLATE_IMMEDIATE_TARGETS, diffTranslatableSource, hasTranslatableContent, mergeTranslatedSource, pickTranslatableSource,
} from '../../../shared/autoTranslate.js';
import { COMPLIANCE_FIELDS, applyCompanyCompliance } from '../../../shared/companyCompliance.js';
import { DOC_COLUMN_OF, DOC_FIELDS, DOC_FIELD_DEFAULTS } from '../../../shared/docConfig.js';
import { DOC_TRANSLATION_DEFAULTS, mergeDocTranslationDefaults } from '../../../shared/docConfigTranslations.js';
import { buildDemoTemplatePayload } from '../../../shared/demoSeed.js';
import { buildDemoTranslations } from '../../../shared/demoSeedTranslations.js';
import { untranslatedSectionParts } from '../../../shared/sectionContent.js';
import { LANGUAGE_OPTIONS } from '../../../shared/languages.js';
import { cleanTranslations, cleanValue, collectTranslatedLanguages, productPayload, serializeProduct } from './products.js';
import {
  clipTranslationError, existingTranslatedLanguages, hasUntranslatedSections, incompleteBackgroundLanguages, mergeFieldTranslations, pickMissingEnglishFields,
  untranslatedSectionFields, withoutUntranslatedSections,
} from './productTranslationQueue.js';
import { translationQueue } from './translationScheduler.js';
import { translateProductFields } from './translator.js';
import { bindLogContext, briefValue, keysByLanguage, logEvent, logSystem } from './auditLog.js';

/**
 * 企业级「安全与合规」统一配置（company_compliance_profiles）。
 * 全企业一份内容、只翻译一次；产品通过 inherited_fields 引用，公开页取值时换成企业配置的内容与译文。
 * 配置行沿用产品的板块 / 译文结构，因此可直接复用产品的清洗、序列化与翻译函数。
 */
const COLUMN_OF = {
  safetyWarnings: 'safety_warnings', wasteManagement: 'waste_management', environmentalImpact: 'environmental_impact',
  carbonFootprintNote: 'carbon_footprint_note', complianceStatement: 'compliance_statement',
  ...DOC_COLUMN_OF,
};
// 企业配置行同时承载「安全与合规」五个板块和 DoC 四个统一条款；两者共用 translations 与后台翻译队列
const ALL_FIELDS = [...COMPLIANCE_FIELDS, ...DOC_FIELDS];
const pickFields = (source, keys) => Object.fromEntries(Object.entries(source || {}).filter(([key]) => keys.includes(key)));
/** 语言代码 → 中文名，用于失败提示里标明是哪种语言没译出 */
const languageName = (code) => LANGUAGE_OPTIONS.find((item) => item.code === code)?.label || String(code).toUpperCase();

export async function findComplianceRow(executor, companyId) {
  const rows = await executor('SELECT * FROM company_compliance_profiles WHERE company_id=?', [companyId]);
  return rows[0] || null;
}

/**
 * 预置的默认配置：与示例产品模板同一份文案，译文直接用随代码发布的固定译文，不需要机器翻译。
 * 碳足迹核算说明示例模板里没有，留给企业自己填。
 */
export function presetComplianceRow() {
  const preset = buildDemoTemplatePayload();
  const data = productPayload(preset, false);
  const statics = buildDemoTranslations();
  const row = {};
  for (const field of COMPLIANCE_FIELDS) row[COLUMN_OF[field]] = data[COLUMN_OF[field]] ?? null;
  for (const field of DOC_FIELDS) row[COLUMN_OF[field]] = DOC_FIELD_DEFAULTS[field];
  // DoC 统一条款的固定默认译文：预置配置直接带上全部语言，新建企业无需再翻译
  const staticTranslations = Object.fromEntries(Object.entries(statics).map(([lang, fields]) => [lang, pickFields(fields, COMPLIANCE_FIELDS)]));
  row.translations = cleanTranslations(mergeDocTranslationDefaults(staticTranslations, Object.keys(DOC_TRANSLATION_DEFAULTS)));
  // 翻译基线：固定译文覆盖到的板块记为「已翻译」，之后只有改动的板块才会重翻
  row.translated_source = JSON.stringify({
    ...pickFields(preset, COMPLIANCE_FIELDS.filter((field) => statics.en?.[field])),
    ...DOC_FIELD_DEFAULTS,
  });
  row.translation_status = 'done';
  return row;
}

/**
 * 插入配置行时只写表里实际存在的列。
 * 迁移 074 建表后会立刻播种预置配置，那时 083 的 DoC 条款列还没加，直接写会报 Unknown column。
 */
async function insertComplianceRow(executor, companyId, row, userId) {
  const result = await executor(
    "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='company_compliance_profiles'");
  // 迁移 074 传的是包装后的 tx.query（直接返回 rows），平时传的是 mysql2 的 [rows, fields]
  const columnsRows = Array.isArray(result?.[0]) ? result[0] : (Array.isArray(result) ? result : []);
  const existing = new Set(columnsRows.map((item) => item.COLUMN_NAME));
  const data = Object.fromEntries(Object.entries(row).filter(([key]) => existing.has(key)));
  const columns = ['company_id', ...Object.keys(data), 'created_by', 'updated_by'].filter((key) => existing.has(key));
  await executor(`INSERT INTO company_compliance_profiles(${columns.join(',')}) VALUES(${columns.map(() => '?').join(',')})`,
    [companyId, ...Object.values(data), userId, userId]);
}

/** 企业还没有配置时建一份预置配置（幂等）：新建企业与迁移存量企业时调用。 */
export async function seedCompanyCompliance(executor, companyId, userId) {
  if (await findComplianceRow(executor, companyId)) return false;
  await insertComplianceRow(executor, companyId, presetComplianceRow(), userId);
  return true;
}

/** 配置行 → 接口返回结构。没有配置时返回一份空配置（exists=false）。 */
export function serializeCompliance(row) {
  if (!row) return { exists: false, fields: { ...emptyFields(), ...DOC_FIELD_DEFAULTS }, translations: {}, translatedSource: null, translationStatus: 'idle', translationDone: 0, translationTotal: 0, translationError: null, translatedLanguages: [], untranslatedSections: false, incompleteLanguages: 0, translatableContent: false, lockVersion: 1, updatedAt: null };
  const product = serializeProduct(row);
  return {
    exists: true,
    fields: pickFields(product, ALL_FIELDS),
    translations: product.translations,
    translatedSource: parseJson(row.translated_source, null),
    translationStatus: row.translation_status || 'idle',
    translationDone: Number(row.translation_done || 0),
    translationTotal: Number(row.translation_total || 0),
    translationError: row.translation_error || null,
    // 与产品列表「语言翻译」列同一套判断：已有译文的语言、译文里仍残留中文的板块、是否有可翻译的中文内容
    translatedLanguages: collectTranslatedLanguages(product.translations),
    untranslatedSections: hasUntranslatedSections(product),
    // 「翻译全部语言」实际会补译的语言数（含已有译文但仍缺字段的语言）
    incompleteLanguages: incompleteBackgroundLanguages(pickTranslatableSource(product), product.translations).length,
    translatableContent: Object.values(pickTranslatableSource(product)).some(hasTranslatableContent),
    translationUpdatedAt: row.translation_updated_at || null,
    lockVersion: Number(row.lock_version || 1),
    updatedAt: row.updated_at || null,
  };
}

const emptyFields = () => Object.fromEntries(COMPLIANCE_FIELDS.map((field) => [field, null]));

/**
 * 保存时落库的译文。结构是 { 语言: { 板块: 译文 } }，每个语言只保留这五个板块。
 * 提交了的语言 / 板块以提交为准（清空即删除），没提交的语言 / 板块沿用库里已有的译文：
 * 页面只渲染当前语言的输入框，译文整列按请求覆盖会把没提交的语言清空，
 * 而后台只重翻英文与「已有语言」，丢失的语言不会自动补回。
 */
export function mergeComplianceTranslations(submitted, stored) {
  const picked = Object.fromEntries(Object.entries(submitted || {})
    .map(([language, fields]) => [language, fields && typeof fields === 'object' ? pickFields(fields, ALL_FIELDS) : fields]));
  return cleanTranslations(mergeFieldTranslations(parseJson(stored, {}) || {}, picked));
}

/**
 * 保存企业配置。请求里带了哪些板块就更新哪些板块；译文按语言清洗，没提交的语言 / 板块保留库里已有的（见 mergeComplianceTranslations）。
 * 改动过的板块在后台重翻（英文 + 已有语言），没改动的板块译文保持不动。
 */
export async function saveCompliance({ companyId, userId, body }) {
  const current = await findComplianceRow(query, companyId);
  const lockVersion = Number(body.lockVersion);
  if (current && Number.isFinite(lockVersion) && lockVersion > 0 && lockVersion !== Number(current.lock_version || 1)) {
    throw new HttpError(409, '该配置已被他人更新，请刷新页面后重试');
  }
  const data = {};
  for (const field of ALL_FIELDS) {
    if (!Object.hasOwn(body, field)) continue;
    data[COLUMN_OF[field]] = cleanValue(field, body[field]);
  }
  // 译文：提交的板块以提交为准，没提交的语言 / 板块保留库里已有的
  if (body.translations !== undefined) data.translations = mergeComplianceTranslations(body.translations, current ? current.translations : null);
  if (current) {
    if (!Object.keys(data).length) throw new HttpError(400, '没有需要保存的内容');
    const columns = Object.keys(data);
    await query(
      `UPDATE company_compliance_profiles SET ${columns.map((column) => `${column}=?`).join(',')},updated_by=?,lock_version=lock_version+1 WHERE company_id=?`,
      [...columns.map((column) => data[column]), userId, companyId]);
  } else {
    await insertComplianceRow(query, companyId, { ...presetComplianceRow(), ...data }, userId);
  }
  const saved = await findComplianceRow(query, companyId);
  // 翻译：与上次翻译时的中文相比有改动的板块，重翻到英文和已有语言；
  // 没有改动时只补英文空缺（首次保存、之前英文没译出的情况）
  const source = pickTranslatableSource(serializeProduct(saved));
  const baseline = parseJson(saved.translated_source, null);
  const { changed } = baseline
    ? diffTranslatableSource(baseline, source)
    : { changed: Object.keys(source) };
  const englishMissing = Object.keys(pickMissingEnglishFields(source, parseJson(saved.translations, {}))).length > 0;
  let translationQueued = false;
  if (changed.length || englishMissing) {
    if (changed.length) await query("UPDATE company_compliance_profiles SET translation_status='pending' WHERE company_id=?", [companyId]);
    translationQueued = queueComplianceTranslation({ companyId, fields: changed.length ? changed : null }).queued;
  }
  // 行为日志：记录这次保存提交了什么、译文在保存前后的结构（语言 → 板块），以及后台翻译的范围。
  // 译文整列会被本次保存覆盖，提交的译文缺了哪些语言 / 板块，对比前后即可看出
  const submittedTranslations = body.translations !== undefined ? body.translations : null;
  logEvent('compliance.save', '保存企业安全与合规配置', {
    lockVersion: Number(saved.lock_version || 1),
    submittedSections: Object.fromEntries(ALL_FIELDS.filter((field) => Object.hasOwn(body, field)).map((field) => [field, briefValue(body[field], field)])),
    submittedTranslationLanguages: Object.keys(submittedTranslations || {}),
    translationsBefore: keysByLanguage(current ? parseJson(current.translations, {}) : null),
    translationsAfter: keysByLanguage(parseJson(saved.translations, {})),
    changed, englishMissing, translationQueued,
  }, { companyId });
  return { ...serializeCompliance(await findComplianceRow(query, companyId)), translationQueued };
}

/**
 * 列表「翻译全部语言」：只补未译内容，已有译文不重翻；译文齐全时不产生翻译费用。
 */
export async function translateAllCompliance({ companyId }) {
  const row = await findComplianceRow(query, companyId);
  if (!row) throw new HttpError(404, '尚未配置安全与合规内容');
  const source = pickTranslatableSource(serializeProduct(row));
  if (!Object.values(source).some(hasTranslatableContent)) throw new HttpError(400, '暂无可翻译的中文内容');
  const targets = incompleteBackgroundLanguages(source, parseJson(row.translations, {}));
  const englishMissing = Object.keys(pickMissingEnglishFields(source, parseJson(row.translations, {}))).length > 0;
  if (!targets.length && !englishMissing) {
    if (row.translation_error) await query('UPDATE company_compliance_profiles SET translation_error=NULL WHERE company_id=?', [companyId]);
    return { queued: false, message: '全部语言已翻译完成，无需重复翻译' };
  }
  const { queued } = queueComplianceTranslation({ companyId, fillMissing: true });
  logEvent('compliance.translateAll', '企业安全与合规配置：翻译全部语言', { targets, englishMissing, queued }, { companyId });
  return queued
    ? { queued: true, message: '已加入后台翻译队列，完成后自动更新全部产品的公开页' }
    : { queued: false, message: '该配置正在翻译中，请稍后查看进度' };
}

/* ---------- 后台翻译：与产品共用同一个翻译队列（全局并发 / 单企业并发限制一致） ---------- */

const running = new Map();

const setProgress = (companyId, status, done, error = null, total = 0) => query(
  `UPDATE company_compliance_profiles SET translation_status=?,translation_done=?,translation_total=?,translation_error=?,translation_updated_at=NOW()
   WHERE company_id=?`,
  [status, done, total, clipTranslationError(error), companyId]);

/**
 * 加入后台翻译队列。fields 给定时只重翻这些板块（英文 + 已有语言）；
 * fillMissing=true 时补齐全部语言的未译内容；都不给时只补英文空缺。
 * 同一企业同时只跑一个任务，进行中再次调用会合并为「跑完再来一轮」。
 */
export function queueComplianceTranslation({ companyId, fields = null, fillMissing = false, traceId = null }) {
  const spec = { companyId: Number(companyId), fields, fillMissing, traceId };
  if (running.has(spec.companyId)) {
    running.get(spec.companyId).rerun = spec;
    return { queued: false };
  }
  const state = { rerun: null };
  running.set(spec.companyId, state);
  void processJob(spec, state).catch((error) => logSystem('ERROR', '企业安全与合规配置翻译任务异常', { companyId: spec.companyId, error: error?.stack || String(error) }, { companyId: spec.companyId }));
  return { queued: true };
}

async function processJob(spec, state) {
  let next = spec;
  try {
    do {
      state.rerun = null;
      // 绑定触发任务的请求链路上下文（traceId 为空时沿用当前上下文），任务日志才能与请求串起来
      await bindLogContext({ companyId: spec.companyId, ...(spec.traceId ? { traceId: spec.traceId } : {}) }, () => runJob(next, state));
      next = state.rerun;
    } while (next);
  } catch (error) {
    logSystem('ERROR', '企业安全与合规配置翻译任务异常', { companyId: spec.companyId, error: error?.stack || String(error) }, { companyId: spec.companyId });
    try {
      await setProgress(spec.companyId, 'failed', 0, error?.message || '后台翻译失败');
    } catch { /* 不阻塞任务退出 */ }
  } finally {
    running.delete(spec.companyId);
    // 任务收尾期间又排进来一轮：不能丢
    if (state.rerun) queueComplianceTranslation(state.rerun);
  }
}

/**
 * 翻译任务里英文的范围：
 * - 保存触发的任务（requestedFields 非空）：改动过的板块英文必须重翻。产品编辑页靠保存时的即时翻译刷新英文，
 *   企业配置页没有这一步，只在缺失时补会让英文永久停留在旧文案（公开页默认语言是英文）。
 * - 补译任务（fillMissing）与默认任务：只补英文仍为空的板块，不覆盖已有英文。
 */
export function englishTranslationScope(requestedFields, fields, savedTranslations) {
  if (requestedFields) return { ...fields };
  return pickMissingEnglishFields(fields, savedTranslations);
}

async function runJob({ companyId, fields: requestedFields, fillMissing }, job) {
  const row = await findComplianceRow(query, companyId);
  if (!row) return;
  const product = serializeProduct(row);
  const source = pickTranslatableSource(product);
  const sourceKey = JSON.stringify(source);
  const allFields = Object.fromEntries(Object.entries(source).filter(([, value]) => hasTranslatableContent(value)));
  const fields = requestedFields ? pickFields(allFields, requestedFields) : allFields;
  const savedTranslations = product.translations;
  const englishFields = englishTranslationScope(requestedFields, fields, savedTranslations);
  // 改动过的板块：已有的语言都要重翻；补译任务：只翻仍有未译内容的语言
  const targets = fillMissing
    ? incompleteBackgroundLanguages(fields, savedTranslations)
    : [...existingTranslatedLanguages(savedTranslations)].filter((code) => code !== 'en');
  const total = targets.length + (Object.keys(englishFields).length ? 1 : 0);
  if (!total) {
    await setProgress(companyId, 'done', 0, null, 0);
    // 本轮范围内没有需要翻译的内容；如果范围之外仍有英文空缺，这里记录下来，便于解释「为何没有触发翻译」
    logEvent('translation.compliance.skip', '企业配置翻译任务：本轮没有需要翻译的内容', {
      scopeFields: Object.keys(fields), requestedFields,
      englishStillMissing: Object.keys(pickMissingEnglishFields(allFields, savedTranslations)),
    }, { companyId });
    return;
  }
  await setProgress(companyId, 'pending', 0, null, total);
  logEvent('translation.compliance.start', '企业配置翻译任务开始', {
    scopeFields: Object.keys(fields), englishFields: Object.keys(englishFields), targets, total, fillMissing: Boolean(fillMissing),
  }, { companyId });
  let progressWrites = Promise.resolve();
  let translated = {};
  let warnings = [];
  await translationQueue.run({
    companyId,
    onStart: () => { progressWrites = progressWrites.then(() => setProgress(companyId, 'running', 0, null, total)); },
    task: async () => {
      // 英文是其它语言的兜底，先译；失败重试一次
      if (Object.keys(englishFields).length) {
        for (let attempt = 0; attempt < 2; attempt += 1) {
          try {
            const englishResult = await translateProductFields({
              fields: englishFields, targetLanguages: AUTO_TRANSLATE_IMMEDIATE_TARGETS, existing: {}, overwrite: true,
            });
            translated.en = { ...(translated.en || {}), ...(englishResult.translations?.en || {}) };
            warnings.push(...(englishResult.warnings || []));
            break;
          } catch (error) {
            if (attempt === 1) warnings.push(`英文：${error.message || '翻译失败'}`);
          }
        }
      }
      // 板块译文重翻后仍残留中文（翻译再次失败回退了原文）：丢弃本次结果，保留原译文，不把中文当成英文落库
      for (const key of Object.keys(englishFields)) {
        const value = translated.en?.[key];
        if (!translated.en) continue;
        if (!hasTranslatableContent(value)) continue;
        if (untranslatedSectionParts(englishFields[key], value).length) {
          delete translated.en[key];
          warnings.push(`英文 · ${key}：译文仍残留中文，本次结果未采用`);
        }
      }
      if (targets.length && Object.keys(fields).length) {
        const result = await translateProductFields({
          fields, targetLanguages: targets,
          // 补译任务：译文里仍残留中文的板块字段要从 existing 里摘掉才会参与重翻，
          // 否则翻译器把它们当作「已有译文」跳过，任务没有任何产出却以「翻译失败」收尾
          existing: fillMissing ? withoutUntranslatedSections(savedTranslations, fields) : {},
          overwrite: !fillMissing,
          onProgress: (progress) => {
            progressWrites = progressWrites.then(() => setProgress(companyId, 'running', Math.min(total, Number(progress.done || 0)), null, total));
          },
        });
        // 补译后仍残留中文的板块字段：不覆盖旧译文（旧译文至少已译出一部分），等下次再补；记下语言与字段，失败提示才能说清是哪里没译出
        if (fillMissing) {
          for (const language of targets) {
            const output = result.translations?.[language];
            if (!output) continue;
            for (const key of untranslatedSectionFields(fields, output)) {
              delete output[key];
              warnings.push(`${languageName(language)} · ${key}：译文仍残留中文，本次结果未采用`);
            }
          }
        }
        translated = { ...(result.translations || {}), ...(translated.en ? { en: translated.en } : {}) };
        warnings = [...warnings, ...(result.warnings || [])];
      }
    },
  });
  await progressWrites.catch(() => { /* 进度写入失败不影响译文落库 */ });
  const current = await findComplianceRow(query, companyId);
  if (!current) return;
  if (JSON.stringify(pickTranslatableSource(serializeProduct(current))) !== sourceKey) {
    // 翻译期间中文又改过：本轮作废，按最新中文补齐全部语言
    logEvent('translation.compliance.rerun', '企业配置翻译任务：翻译期间中文被修改，本轮作废并重跑', { companyId }, { companyId });
    job.rerun = { companyId, fillMissing: true };
    return;
  }
  const englishReady = Object.keys(translated.en || {}).length > 0;
  if (!englishReady && !targets.some((code) => translated[code])) {
    // 没有任何产出也没有引擎报错时（例如全部被跳过），至少说明本次要译的是哪些语言、哪些板块
    const scope = [...(Object.keys(englishFields).length ? ['英文'] : []), ...targets.map(languageName)].join('、');
    await setProgress(companyId, 'failed', 0, warnings.join('；') || `${scope} 未能译出（板块：${Object.keys(fields).join('、') || '无'}）`, total);
    logEvent('translation.compliance.finish', '企业配置翻译任务结束：全部失败', { warnings, produced: keysByLanguage(translated) }, { companyId }, 'WARN');
    return;
  }
  // 只带回本次翻译的板块，按字段合并进已有译文；基线同步记录这些板块的最新中文
  const merged = cleanTranslations(mergeFieldTranslations(parseJson(current.translations, {}), translated));
  const nextSource = mergeTranslatedSource(parseJson(current.translated_source, null), fields);
  const result = await query(
    `UPDATE company_compliance_profiles SET translations=?,translated_source=?,translation_status='done',translation_done=?,translation_total=?,
     translation_error=?,translation_updated_at=NOW() WHERE company_id=? AND lock_version=?`,
    [merged, nextSource ? JSON.stringify(nextSource) : null, total, total, clipTranslationError(warnings.length ? warnings.join('；') : null), companyId, current.lock_version]);
  // 行为日志：本次产出、合并后各语言的译文板块、以及仍缺英文的板块
  logEvent('translation.compliance.finish', result.affectedRows ? '企业配置翻译任务完成' : '企业配置翻译任务完成但写入被并发修改覆盖，将重跑', {
    scopeFields: Object.keys(fields), produced: keysByLanguage(translated), saved: keysByLanguage(parseJson(merged, {})),
    englishStillMissing: Object.keys(pickMissingEnglishFields(allFields, parseJson(merged, {}))),
    warnings, total,
  }, { companyId }, warnings.length ? 'WARN' : 'INFO');
  if (!result.affectedRows) job.rerun = { companyId, fillMissing: true };
}

/** 服务重启后恢复中断的翻译任务（状态停留在 pending / running 的配置按补译处理）。 */
export async function resumeComplianceTranslations() {
  const rows = await query("SELECT company_id FROM company_compliance_profiles WHERE translation_status IN ('pending','running')");
  for (const row of rows) queueComplianceTranslation({ companyId: row.company_id, fillMissing: true });
  return rows.length;
}

/**
 * 公开页取值：产品里引用企业配置的板块，换成企业配置的当前内容与译文。
 * 没有引用、或企业没有配置行时原样返回（公开页显示产品自己的内容）；
 * 引用方式只用于服务端取值，不下发给公开页。
 */
export async function applyCompanyComplianceToProduct(product, companyId = product?.companyId) {
  if (!product?.inheritedFields?.length) return product;
  const row = await findComplianceRow(query, companyId);
  if (!row) return product;
  const next = applyCompanyCompliance(product, serializeProduct(row));
  delete next.inheritedFields;
  return next;
}
