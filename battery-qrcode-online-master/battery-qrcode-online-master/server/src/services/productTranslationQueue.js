import { query, transaction } from '../db.js';
import {
  AUTO_TRANSLATE_IMMEDIATE_TARGETS, BACKGROUND_TRANSLATE_TARGETS, hasTranslatableContent, mergeTranslatedSource, pickProductTranslatableSource,
} from '../../../shared/autoTranslate.js';
import { DEFAULT_LANGUAGE, LANGUAGE_CODES } from '../../../shared/languages.js';
import { sectionFieldSet, untranslatedSectionParts } from '../../../shared/sectionContent.js';
import { cleanTranslations, serializeProduct } from './products.js';
import { parseJson } from '../utils.js';
import { translateAttachmentNames, translateProductFields } from './translator.js';
import { translationQueue } from './translationScheduler.js';
import { bindLogContext, keysByLanguage, logEvent, logSystem } from './auditLog.js';

const FULL_TOTAL = BACKGROUND_TRANSLATE_TARGETS.length;
const ENGLISH_TOTAL = 1;
const jobs = new Map();

/**
 * 只覆盖本次任务的目标语言，其余语言译文与英文人工内容原样保留。
 * 编辑页的英文翻译是异步任务，用户可能在它完成前保存或关闭抽屉；
 * 因此后台兜底译文只补英文里仍为空的字段，绝不覆盖人工填写的英文。
 */
export function buildBackgroundTranslations(existing, translated, targets = BACKGROUND_TRANSLATE_TARGETS, overwriteEnglish = []) {
  const targetCodes = new Set(targets);
  const preserved = Object.fromEntries(Object.entries(existing || {}).filter(([language]) => !targetCodes.has(language)));
  const accepted = Object.fromEntries(Object.entries(translated || {}).filter(([language]) => targetCodes.has(language)));
  const fallbackEn = translated?.en;
  if (!fallbackEn || typeof fallbackEn !== 'object') return { ...preserved, ...accepted };
  const currentEn = preserved.en || {};
  const extra = Object.fromEntries(Object.entries(fallbackEn)
    .filter(([key, value]) => hasTranslatableContent(value) && !hasTranslatableContent(currentEn[key])));
  // 后台重翻出的英文（板块里仍含中文而被判定未译完的字段）替换旧译文，其余英文人工译文照旧保留
  for (const key of overwriteEnglish || []) {
    if (hasTranslatableContent(fallbackEn[key])) extra[key] = fallbackEn[key];
  }
  if (!Object.keys(extra).length) return { ...preserved, ...accepted };
  return { ...preserved, ...accepted, en: { ...currentEn, ...extra } };
}

/** 中文有内容、但英文译文仍为空（或板块译文里仍残留中文）的字段：交给后台任务兜底翻译。 */
export function pickMissingEnglishFields(fields, translations) {
  return missingTranslationFields(fields, translations?.en || {});
}

/**
 * 按字段合并增量译文：只覆盖本次翻译的字段；该语言未产出新译文时删除该字段旧译文，
 * 公开页按「英文 → 中文」回退而不是展示过期内容；其它字段与语言一律不动。
 */
export function mergeFieldTranslations(existing, translated) {
  const result = Object.fromEntries(Object.entries(existing || {}).map(([language, fields]) => [language, { ...fields }]));
  for (const [language, fields] of Object.entries(translated || {})) {
    result[language] = { ...(result[language] || {}) };
    for (const [field, value] of Object.entries(fields || {})) {
      if (hasTranslatableContent(value)) result[language][field] = value;
      else delete result[language][field];
    }
  }
  return result;
}

/** 产品已有的其它语言译文：增量翻译的目标语言，只重翻已有语言的改动字段，不新加语言、不全量重翻。 */
export function existingTranslatedLanguages(translations) {
  return Object.keys(translations || {})
    .filter((code) => code !== DEFAULT_LANGUAGE && code !== 'en' && LANGUAGE_CODES.includes(code));
}

/** 中文有内容、但该语言译文仍为空的字段；板块字段的译文里若仍残留中文（回退了原文），同样算未译。 */
export function missingTranslationFields(source, translated) {
  return Object.fromEntries(Object.entries(source || {}).filter(([key, value]) => hasTranslatableContent(value)
    && (!hasTranslatableContent(translated?.[key])
      || (sectionFieldSet.has(key) && untranslatedSectionParts(value, translated?.[key]).length > 0))));
}

/** 该语言译文里仍残留中文的板块字段：翻译失败时回退了原文，整字段非空但并未译出。 */
export function untranslatedSectionFields(source, translated) {
  return Object.keys(source || {}).filter((key) => sectionFieldSet.has(key)
    && untranslatedSectionParts(source[key], translated?.[key]).length > 0);
}

/** 产品任一语言的板块译文里仍残留中文（回退了原文）：列表据此放出「主动翻译」按钮，而不是显示「已翻译 25 种语言」。 */
export function hasUntranslatedSections(product) {
  const source = pickProductTranslatableSource(product || {});
  return Object.values(product?.translations || {}).some((fields) => untranslatedSectionFields(source, fields).length > 0);
}

/** 补译任务传给翻译器的 existing：摘掉译文里仍残留中文的板块字段，让它们参与重翻，其余已有译文照旧跳过。 */
export function withoutUntranslatedSections(existing, source) {
  return Object.fromEntries(Object.entries(existing || {}).map(([language, fields]) => {
    const pending = new Set(untranslatedSectionFields(source, fields));
    return [language, Object.fromEntries(Object.entries(fields || {}).filter(([key]) => !pending.has(key)))];
  }));
}

/**
 * 其余语言里有未译出字段的语言：完全没有译文的语言整门都算未译。
 * 列表「主动翻译」只补这些语言，而且只补其中仍为空的字段，已有译文不重翻。
 */
export function incompleteBackgroundLanguages(source, translations) {
  return BACKGROUND_TRANSLATE_TARGETS
    .filter((code) => Object.keys(missingTranslationFields(source, translations?.[code])).length > 0);
}

/**
 * 全量重翻时个别字段没译出（引擎失败回退为空，或板块译文里仍残留中文）：
 * 保留该语言该字段的原有译文，不让一次引擎抖动把已经译好的内容清空；
 * 原本就没有译文的字段保持缺失，公开页照常按「英文 → 中文」回退。
 */
export function preserveUntranslatedFields(existing, translated, source) {
  for (const [language, output] of Object.entries(translated || {})) {
    if (!output) continue;
    for (const key of Object.keys(source || {})) {
      const value = output[key];
      const done = hasTranslatableContent(value)
        && !(sectionFieldSet.has(key) && untranslatedSectionParts(source[key], value).length > 0);
      if (done) continue;
      const previous = existing?.[language]?.[key];
      if (hasTranslatableContent(previous)) output[key] = previous;
      else delete output[key];
    }
  }
  return translated;
}

/** 展示名里含中文的附件：需要翻译英文展示名。纯英文、数字、编号命名的附件无需翻译。 */
export function attachmentsNeedingNameTranslation(rows) {
  return (Array.isArray(rows) ? rows : [])
    .filter((row) => /[\u3400-\u9fff\uf900-\ufaff]/.test(String(row?.display_name || '')))
    .map((row) => ({ id: Number(row.id), displayName: String(row.display_name).trim() }));
}

export function hasTranslatableSource(body) {
  return Object.values(pickProductTranslatableSource(body)).some(hasTranslatableContent);
}

/** 可译中文源的指纹：后台翻译只关心这部分内容有没有变，其它字段的保存不应让整轮翻译作废。 */
export function translationSourceKey(row) {
  return JSON.stringify(pickProductTranslatableSource(serializeProduct(row)));
}

/** 翻译期间产品被保存过，但可译中文一字未改（例如只改了附件、参数、图片）：这轮译文仍然有效，可以落库。 */
export function translationSourceUnchanged(before, row) {
  return translationSourceKey(row) === before;
}

/**
 * 只有点击「保存产品」按钮才把产品加入后台队列，且默认只补英文，不产生 24 语种全量费用。
 * 编辑期间不触发翻译：手动保存时即使 changedFields 为空、上次翻译已完成，也要按最新中文重译一遍。
 * 正在进行的任务由队列自行合并（rerun），无需重复排队。
 */
export function shouldQueueTranslations({ requestTranslation = false, translationStatus = 'idle', translationTotal = 0, includeOtherLanguages = false }) {
  if (!requestTranslation) return false;
  if (['pending', 'running'].includes(translationStatus)) {
    // 全量任务在跑时不重复排队；仅英文的兜底任务允许被列表「主动翻译」或首次发布升级为全量
    return includeOtherLanguages && Number(translationTotal || 0) <= ENGLISH_TOTAL;
  }
  return true;
}

/**
 * 补译未译内容：只补尚未翻译的语言与未译出的字段，已有译文不重翻。
 * 首次发布的自动翻译使用；多语言任务在跑时不重复排队，
 * 译文齐全时直接跳过，不产生翻译费用。
 * @param row  products 表的行（发布时取发布前的作品内容）
 * @returns {queued, targets} targets 为本次需要补译的语言；为空表示译文已齐全
 */
export async function queueFillMissingTranslations({ companyId, productId, row }) {
  const translations = parseJson(row?.translations, {});
  const targets = incompleteBackgroundLanguages(pickProductTranslatableSource(serializeProduct(row)), translations);
  // 其余语言齐全、只有英文板块里残留中文时，也要排队重翻英文（仅英文任务，不产生其它语种费用）
  const englishMissing = Object.keys(pickMissingEnglishFields(pickProductTranslatableSource(serializeProduct(row)), translations.en)).length > 0;
  if (!targets.length && !englishMissing) return { queued: false, targets };
  if (!shouldQueueTranslations({
    requestTranslation: true,
    translationStatus: row?.translation_status || 'idle',
    translationTotal: row?.translation_total,
    includeOtherLanguages: true,
  })) {
    return { queued: false, targets };
  }
  if (!targets.length) return { ...await queueProductTranslations({ companyId, productId }), targets };
  return { ...await queueProductTranslations({ companyId, productId, includeOtherLanguages: true, targets, onlyMissing: true }), targets };
}

/**
 * 只有当公开快照「没有未发布修改」时，才允许把后台译文直接同步进去。
 * 发布后又编辑过内容的产品必须重新发布，避免绕过发布权限对外生效。
 * attachmentNames（{ 附件 id: 英文展示名 }）：附件展示名与译文一样属于机器生成内容，
 * 没有未发布修改时一并同步进快照，公开页不用重新发布就能看到翻译后的文件名。
 */
export function buildPublishedTranslationSync(row, translations, attachmentNames = null) {
  if (row.status !== 'published' || row.review_status !== 'approved') return null;
  const versionNo = Number(row.published_version_no || 0);
  if (!versionNo || !row.published_payload) return null;
  const payload = parseJson(row.published_payload, null);
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)
    || !payload.product || typeof payload.product !== 'object') return null;
  const names = new Map(Object.entries(attachmentNames || {})
    .map(([id, name]) => [Number(id), String(name || '').trim()])
    .filter(([id, name]) => Number.isSafeInteger(id) && id > 0 && name));
  if (names.size && Array.isArray(payload.attachments)) {
    payload.attachments = payload.attachments.map((item) => (item && names.has(Number(item.id)) ? { ...item, displayNameEn: names.get(Number(item.id)) } : item));
  }
  return {
    payload: JSON.stringify({ ...payload, product: { ...payload.product, translations } }),
    versionNo,
  };
}

// translation_error 列是 VARCHAR(1000)：语言 × 板块的警告拼起来很容易超过，写入前必须截断，否则 UPDATE 报 Data too long 把整个任务判成失败
export const clipTranslationError = (text) => (text ? String(text).slice(0, 1000) : null);

const setProgress = (productId, companyId, lockVersion, status, done, error = null, total = FULL_TOTAL) => query(
  `UPDATE products SET translation_status=?,translation_done=?,translation_total=?,translation_error=?,translation_updated_at=NOW()
   WHERE id=? AND company_id=? AND lock_version=?`,
  [status, done, total, clipTranslationError(error), productId, companyId, lockVersion]);

/**
 * 写入后台译文；若当前公开版本没有未发布修改，只替换快照中的译文部分，
 * 不生成新版本、不改变发布状态，也不改变快照里的附件与其它产品字段。
 */
export async function commitBackgroundTranslations({ companyId, productId, lockVersion, translations, warnings, job, targets = BACKGROUND_TRANSLATE_TARGETS, total = FULL_TOTAL, incremental = false, sourceFields = null, replaceSource = false, overwriteEnglish = [], attachmentNames = null }, runTransaction = transaction) {
  return runTransaction(async (tx) => {
    const [row] = await tx.query(
      `SELECT lock_version,translations,translated_source,status,review_status,published_payload,published_version_no
       FROM products WHERE id=? AND company_id=? FOR UPDATE`, [productId, companyId]);
    if (!row || Number(row.lock_version || 1) !== lockVersion) {
      job.rerun = true;
      return false;
    }
    const merged = incremental
      ? mergeFieldTranslations(parseJson(row.translations, {}), translations)
      : buildBackgroundTranslations(parseJson(row.translations, {}), translations, targets, overwriteEnglish);
    const cleaned = cleanTranslations(merged);
    // 同步「译文对应的中文源」基线：全量任务整体替换，增量任务按字段合并
    const nextSource = sourceFields
      ? (replaceSource ? { ...sourceFields } : mergeTranslatedSource(parseJson(row.translated_source, null), sourceFields))
      : parseJson(row.translated_source, null);
    const names = Object.fromEntries(Object.entries(attachmentNames || {})
      .map(([id, name]) => [Number(id), String(name || '').trim().slice(0, 255)])
      .filter(([id, name]) => Number.isSafeInteger(id) && id > 0 && name));
    const published = buildPublishedTranslationSync(row, parseJson(cleaned, {}), names);
    const result = await tx.query(
      `UPDATE products SET translations=?,translated_source=?,translation_status='done',translation_done=?,translation_total=?,
       translation_error=?,translation_updated_at=NOW()${published ? ',published_payload=?' : ''}
       WHERE id=? AND company_id=? AND lock_version=?`,
      [cleaned, nextSource ? JSON.stringify(nextSource) : null, total, total, clipTranslationError(warnings.length ? warnings.join('；') : null),
        ...(published ? [published.payload] : []), productId, companyId, lockVersion]);
    if (!result.affectedRows) {
      job.rerun = true;
      return false;
    }
    // 附件英文展示名与译文在同一事务里落库；产品翻译期间被重新保存时整体重跑，不会写入一半
    for (const id of Object.keys(names)) {
      await tx.query('UPDATE attachments SET display_name_en=? WHERE id=? AND product_id=? AND company_id=? AND deleted_at IS NULL',
        [names[id], Number(id), productId, companyId]);
    }
    if (published) {
      await tx.query(
        'UPDATE product_versions SET payload=? WHERE product_id=? AND company_id=? AND version_no=?',
        [published.payload, productId, companyId, published.versionNo]);
    }
    return true;
  });
}

async function runJob({ companyId, productId, job }) {
  const { targets, total, fields: requestedFields } = job;
  const [row] = await query('SELECT * FROM products WHERE id=? AND company_id=?', [productId, companyId]);
  if (!row) return;
  let lockVersion = Number(row.lock_version || 1);
  const product = serializeProduct(row);
  const source = pickProductTranslatableSource(product);
  const sourceKey = translationSourceKey(row);
  const allFields = Object.fromEntries(Object.entries(source).filter(([, value]) => hasTranslatableContent(value)));
  // 增量任务只翻译本次改动的字段，其余字段的译文保持不动
  const fields = requestedFields
    ? Object.fromEntries(Object.entries(allFields).filter(([key]) => requestedFields.includes(key)))
    : allFields;
  // 补译任务（首次发布）：目标语言里只翻仍为空的字段，已有译文不重翻
  const fillMissing = Boolean(job.fillMissing) && !requestedFields;
  // 全量重翻（列表「主动翻译」）：全部目标语言按当前中文重新翻译，已有译文照样覆盖，附件的中文展示名一并翻译
  const full = Boolean(job.full) && !requestedFields;
  const savedTranslations = parseJson(row.translations, {});
  // 保存时触发的英文翻译是异步任务，用户可能在它完成前就关闭抽屉；
  // 后台按本次中文源补齐英文仍为空的字段，避免英文永久缺失。
  const englishFields = pickMissingEnglishFields(fields, savedTranslations);
  await setProgress(productId, companyId, lockVersion, 'running', 0, null, total);
  logEvent('translation.product.start', '产品后台翻译开始', {
    productId, targets, total, fields: Object.keys(fields), englishFields: Object.keys(englishFields),
    incremental: Boolean(requestedFields), fillMissing, full,
  }, { companyId });
  let progressWrites = Promise.resolve();
  let translated = {};
  let warnings = [];
  try {
    // 英文是其它所有语言的兜底语言：先补齐英文，只有「主动翻译」任务才继续翻译其余语言，
    // 避免长队列里英文排到最后导致公开页长期只能回退中文。失败时重试一次。
    if (Object.keys(englishFields).length) {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          const englishResult = await translateProductFields({
            fields: englishFields,
            targetLanguages: AUTO_TRANSLATE_IMMEDIATE_TARGETS,
            existing: {},
            overwrite: true,
          });
          translated.en = { ...(translated.en || {}), ...(englishResult.translations?.en || {}) };
          warnings.push(...(englishResult.warnings || []));
          break;
        } catch (error) {
          if (attempt === 1) warnings.push(`英文：${error.message || '翻译失败'}`);
        }
      }
      // 板块译文重翻后仍残留中文（翻译再次失败回退了原文）：丢弃本次结果，保留原英文译文，不把中文当成英文落库
      for (const key of Object.keys(englishFields)) {
        const value = translated.en?.[key];
        if (translated.en && (!hasTranslatableContent(value) || untranslatedSectionParts(englishFields[key], value).length)) delete translated.en[key];
      }
    }
    // 默认任务到此为止：只有「主动翻译」全量任务与首次发布才会翻译其余 24 种语言
    if (targets.length && Object.keys(fields).length) {
      const result = await translateProductFields({
        fields,
        targetLanguages: targets,
        existing: fillMissing ? withoutUntranslatedSections(savedTranslations, fields) : {},
        overwrite: !fillMissing,
        onProgress: (progress) => {
          progressWrites = progressWrites.then(() => setProgress(
            productId, companyId, lockVersion, 'running', Math.min(total, Number(progress.done || 0)), null, total,
          ));
        },
      });
      // 补译后仍残留中文的板块字段：不覆盖旧译文（旧译文至少已译出一部分），等下次再补
      if (fillMissing) {
        for (const language of targets) {
          const output = result.translations?.[language];
          if (!output) continue;
          for (const key of untranslatedSectionFields(fields, output)) delete output[key];
        }
      }
      // 全量重翻时个别字段没译出：保留原有译文，不让一次引擎失败把已经译好的内容清空
      if (full) preserveUntranslatedFields(savedTranslations, result.translations, fields);
      translated = { ...(result.translations || {}), ...(translated.en ? { en: translated.en } : {}) };
      warnings = [...warnings, ...(result.warnings || [])];
    }
    // 附件公开展示名（仅全量重翻）：中文文件名翻译成英文展示名，已有英文名的一并重翻，
    // 不再因为「已经有译文」而跳过。附件名翻译失败只记提示，不影响已经译好的产品字段。
    let attachmentNames = {};
    if (full) {
      try {
        const rows = await query('SELECT id,display_name FROM attachments WHERE product_id=? AND company_id=? AND deleted_at IS NULL',
          [productId, companyId]);
        const pending = attachmentsNeedingNameTranslation(rows);
        if (pending.length) {
          const names = await translateAttachmentNames({ attachments: pending, language: 'en' });
          attachmentNames = names.names;
          warnings.push(...names.failed);
        }
      } catch (error) {
        warnings.push(`附件英文展示名：${error.message || '翻译失败'}`);
      }
    }
    await progressWrites;
    // 产品已在翻译期间被保存：可译中文一字未改（只改了附件、参数、图片等）时这轮译文仍然有效，
    // 按最新版本号落库；中文改过则本轮结果作废，按最新中文重新执行。
    // 否则轻微的保存会让翻译反复停在「重跑」，发布后公开页长期没有译文。
    const [current] = await query('SELECT * FROM products WHERE id=? AND company_id=?', [productId, companyId]);
    if (!current) return;
    if (Number(current.lock_version || 1) !== lockVersion) {
      if (!translationSourceUnchanged(sourceKey, current)) {
        logEvent('translation.product.rerun', '产品后台翻译：翻译期间中文被修改，本轮作废并重跑', { productId }, { companyId });
        job.rerun = true;
        return;
      }
      lockVersion = Number(current.lock_version || 1);
    }
    // 其它语言全部失败时，只要英文已译出也要落库：英文是所有语言的兜底，不能一起丢弃。
    const englishReady = Object.keys(translated.en || {}).length > 0;
    const allFailed = targets.length > 0 && !targets.some((code) => translated[code]) && warnings.length > 0;
    if (allFailed && !englishReady) {
      await setProgress(productId, companyId, lockVersion, 'failed', 0, warnings.join('；') || '所有语言均翻译失败', total);
      logEvent('translation.product.finish', '产品后台翻译结束：全部失败', { productId, warnings }, { companyId }, 'WARN');
      return;
    }
    // 增量任务与补译任务只带回本次翻译的字段，按字段合并进已有译文；全量任务整体覆盖目标语言
    const overwriteEnglish = Object.keys(englishFields);
    const merged = requestedFields || fillMissing
      ? translated
      : buildBackgroundTranslations(parseJson(current.translations, {}), translated, targets, overwriteEnglish);
    // fields 是本次任务实际翻译的中文源：全量任务整体替换基线，增量任务按字段合并
    const committed = await commitBackgroundTranslations({
      companyId, productId, lockVersion, translations: merged, warnings, job, targets, total, overwriteEnglish,
      incremental: Boolean(requestedFields) || fillMissing, sourceFields: fields, replaceSource: !requestedFields, attachmentNames,
    });
    logEvent('translation.product.finish', committed ? '产品后台翻译完成' : '产品后台翻译：产品在翻译期间被保存，本轮作废并重跑', {
      productId, committed, produced: keysByLanguage(translated), englishFields: Object.keys(englishFields),
      attachmentNames: Object.keys(attachmentNames).length, full, warnings,
    }, { companyId }, warnings.length ? 'WARN' : 'INFO');
  } catch (error) {
    logSystem('ERROR', '产品后台翻译任务失败', { productId, error: error?.stack || String(error) }, { companyId });
    const [current] = await query('SELECT lock_version FROM products WHERE id=? AND company_id=?', [productId, companyId]);
    if (current && Number(current.lock_version || 1) === lockVersion) {
      await setProgress(productId, companyId, lockVersion, 'failed', 0, error.message || '后台翻译失败', total);
    } else {
      job.rerun = true;
    }
  }
}

async function processJob(key, input, job) {
  try {
    do {
      job.rerun = false;
      // 任务在请求结束之后才执行：绑定触发它的请求的链路上下文，任务日志才能按 Trace-ID 与请求串起来
      await bindLogContext(input.traceId ? { traceId: input.traceId, companyId: input.companyId } : { companyId: input.companyId }, () => runJob({ ...input, job }));
    } while (job.rerun);
  } catch (error) {
    logSystem('ERROR', '后台翻译任务异常', { productId: input.productId, error: error?.stack || String(error) }, { companyId: input.companyId });
    try {
      await query("UPDATE products SET translation_status='failed',translation_error=?,translation_updated_at=NOW() WHERE id=? AND company_id=?",
        [String(error?.message || '后台翻译失败').slice(0, 1000), input.productId, input.companyId]);
    } catch { /* 不阻塞任务退出 */ }
  } finally {
    jobs.delete(key);
  }
}

/**
 * 加入后台翻译队列。
 * includeOtherLanguages=false（默认）：只补齐英文空缺字段，用于创建/保存/导入/示例产品，不产生 24 语种全量费用。
 * includeOtherLanguages=true：翻译其余语言，由首次发布触发；
 * 传 targets 时只翻译指定的语言；onlyMissing=true 时只补这些语言里仍为空的字段
 * （首次发布：补尚未翻译的语言与「部分未译出」的字段，已有译文不重翻，不产生重复费用）。
 * fields 非空时为增量任务：只翻译这几个改动过的字段，目标语言取产品已有的其它语言译文
 * （已有多少译多少，不新加语言、不全量重翻，也不会覆盖这些语言里的其它字段）。
 * 同一产品已有任务时合并为一次最新内容重跑。
 * full=true：全量重翻（列表「主动翻译」）。其余语言按当前中文全部重译并覆盖已有译文，不再因为
 * 「已有译文」跳过任何语言或字段；附件的中文展示名一并翻译。英文是兜底语言，仍只补空缺、不覆盖人工译文。
 * traceId：触发本次任务的请求链路 ID，任务日志据此与请求串起来。
 */
export async function queueProductTranslations({ companyId, productId, includeOtherLanguages = false, fields = null, targets: requestedTargets = null, onlyMissing = false, full: requestFull = false, traceId = null }) {
  const key = `${companyId}:${productId}`;
  const [row] = await query('SELECT lock_version,translations FROM products WHERE id=? AND company_id=?', [productId, companyId]);
  if (!row) return { queued: false };
  const lockVersion = Number(row.lock_version || 1);
  const incremental = Array.isArray(fields) && fields.length > 0;
  // 增量任务只翻改动的字段，不能升级成全量；其余情况由调用方决定是否全量
  const full = Boolean(requestFull) && !incremental;
  const requested = Array.isArray(requestedTargets) ? requestedTargets.filter((code) => BACKGROUND_TRANSLATE_TARGETS.includes(code)) : [];
  const targets = incremental
    ? existingTranslatedLanguages(parseJson(row.translations, {}))
    : full || includeOtherLanguages ? (requested.length && !full ? requested : BACKGROUND_TRANSLATE_TARGETS) : [];
  const total = targets.length || ENGLISH_TOTAL;
  const fillMissing = onlyMissing && targets.length > 0 && !full;
  const existing = jobs.get(key);
  if (existing?.running) {
    if (full) {
      // 任何任务在跑时点「主动翻译」：都升级为全量重翻，避免补译任务把范围缩小
      existing.targets = targets;
      existing.total = total;
      existing.fields = null;
      existing.fillMissing = false;
      existing.full = true;
    } else if (existing.full) {
      // 全量任务在跑：保存 / 发布触发的补译并入本次全量，不缩小范围
    } else if (includeOtherLanguages && targets.length) {
      existing.targets = targets;
      existing.total = total;
      existing.fields = null;
      existing.fillMissing = fillMissing;
    } else if (incremental && !existing.targets.length) {
      // 只有仅英文的任务才升级为增量任务；多语言任务在跑时让本轮覆盖本次改动，不能缩小范围
      existing.targets = targets;
      existing.total = total;
      existing.fields = fields;
    }
    existing.rerun = true;
    return { queued: true, rerun: true };
  }
  await setProgress(productId, companyId, lockVersion, 'pending', 0, null, total);
  const job = { running: true, rerun: false, targets, total, fields: incremental ? fields : null, fillMissing, full };
  jobs.set(key, job);
  void translationQueue.run({
    companyId,
    onQueued: (position) => {
      void setProgress(productId, companyId, lockVersion, 'pending', 0, `排队中（第 ${position} 位）`, total).catch(() => {});
    },
    onStart: () => {
      void setProgress(productId, companyId, lockVersion, 'running', 0, null, total).catch(() => {});
    },
    task: () => processJob(key, { companyId, productId, traceId }, job),
  }).catch(async (error) => {
    jobs.delete(key);
    try { await setProgress(productId, companyId, lockVersion, 'failed', 0, error.message || '翻译任务未进入队列', total); } catch { /* 忽略状态写入失败 */ }
  });
  return { queued: true };
}

/** 批量纠错直接生成全部语言，标记为后台翻译已完成，避免留下过期进度。 */
export async function markProductTranslationsDone(executor, productId, companyId) {
  await executor(
    `UPDATE products SET translation_status='done',translation_done=?,translation_total=?,
     translation_error=NULL,translation_updated_at=NOW() WHERE id=? AND company_id=?`,
    [FULL_TOTAL, FULL_TOTAL, productId, companyId]);
}

/**
 * 服务重启后恢复中断的 pending/running 任务，避免列表进度永久停留在运行中。
 * 中断的多语言任务按全量重翻恢复（与列表「主动翻译」同一口径）：结果不会错，
 * 中断前没来得及处理的附件中文展示名也能一并译出，不需要为恢复引入额外的持久化状态。
 * 仅英文的任务照旧只补英文，重启不会把它放大成多语言翻译。
 */
export async function resumePendingTranslations() {
  const rows = await query(
    "SELECT * FROM products WHERE deleted_at IS NULL AND translation_status IN ('pending','running') ORDER BY translation_updated_at ASC LIMIT 100");
  for (const row of rows) {
    const includeOtherLanguages = Number(row.translation_total || 0) > ENGLISH_TOTAL;
    await queueProductTranslations({
      companyId: row.company_id, productId: row.id, includeOtherLanguages, full: includeOtherLanguages,
    });
  }
  return rows.length;
}

export const BACKGROUND_TRANSLATION_TOTAL = FULL_TOTAL;
