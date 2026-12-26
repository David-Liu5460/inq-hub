import { LANGUAGE_CODES, TRANSLATABLE_FIELDS } from './languages.js';
import { omitInheritedFields } from './companyCompliance.js';

export const AUTO_TRANSLATE_TARGETS = LANGUAGE_CODES.filter((code) => code !== 'zh');
export const AUTO_TRANSLATE_IMMEDIATE_TARGETS = ['en'];
export const BACKGROUND_TRANSLATE_TARGETS = AUTO_TRANSLATE_TARGETS.filter((code) => code !== 'en');

export function hasTranslatableFieldChange(changedValues) {
  return TRANSLATABLE_FIELDS.some((field) => Object.hasOwn(changedValues || {}, field));
}

export const stableSerialize = (value) => {
  if (Array.isArray(value)) return `[${value.map(stableSerialize).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableSerialize(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value === undefined ? null : value);
};

export function hasTranslatableContent(value) {
  if (value == null) return false;
  if (typeof value === 'string') return value.trim().length > 0;
  if (Array.isArray(value)) return value.some(hasTranslatableContent);
  if (typeof value === 'object') return Object.values(value).some(hasTranslatableContent);
  return true;
}

/** 内容里中文字符的个数。 */
export function countChinese(value) {
  return (String(value ?? '').match(/[\u3400-\u9fff]/g) || []).length;
}

/**
 * 编号类字段（生产批次、订单号、序列号）的内容是否是「说明文字」（需要按语言翻译），而不是普通编号。
 * 普通编号（如 20261005-001、LOT-A_2026、PO 2026-001）是各语言通用的编码，机翻既没有意义还可能被改写。
 * 判定为说明文字的情形：
 * - 中文字符超过 2 个（如 “详见实物”“标注在电池上，格式为 YYYYMMDD”）；只带 1～2 个汉字的编号
 *   （如 “一批”“深字2026-001”）仍按编号处理，各语言共用；
 * - 长度超过 30 个字符，且字母之间有空格（如 “Marked on the battery sleeve in YYYYMMDD format”）。
 */
export function isCodeDescription(value) {
  const text = String(value ?? '').trim();
  if (!text) return false;
  if (countChinese(text) > 2) return true;
  return Array.from(text).length > 30 && /[A-Za-z]\s+[A-Za-z]/.test(text);
}
const isBatchNoDescription = isCodeDescription;

/**
 * 制造日期栏的内容是否是一个具体日期（各语言通用，不需要翻译）。
 * 支持 2026-10-05 / 2026/10 / 2026.10 / 20261005 / 2026年10月5日 / 10/05/2026，
 * 以及英文月份写法 Oct 5, 2026 / 5 October 2026。
 */
export function isDateText(value) {
  const text = String(value ?? '').trim().replace(/\s+/g, ' ');
  if (!text) return false;
  const month = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)';
  const day = '\\d{1,2}(?:st|nd|rd|th)?';
  return [
    /^\d{4}\s*[.\-/年]\s*\d{1,2}(?:\s*[.\-/]\s*\d{1,2}|\s*月\s*\d{1,2}\s*日?|\s*月)?$/,
    /^\d{1,2}\s*[.\-/]\s*\d{1,2}\s*[.\-/]\s*\d{2,4}$/,
    /^\d{6,8}$/,
    new RegExp(`^${month}[a-z]*\\.?\\s+${day},?\\s+\\d{4}$`, 'i'),
    new RegExp(`^${day}\\s+${month}[a-z]*\\.?,?\\s+\\d{4}$`, 'i'),
  ].some((pattern) => pattern.test(text));
}

/**
 * 制造日期栏的内容是否是「说明文字」（需要按语言翻译），而不是具体日期。
 * 具体日期各语言通用，机翻还可能被改写成别的格式；写成说明文字（如“详见实物”“See the product label”）时才翻译。
 * 判定为说明文字：中文字符超过 2 个且不是中文日期，或含字母且由多个单词组成（纯数字、编号如 20261005-001 不算）。
 */
export function isManufacturingDateDescription(value) {
  const text = String(value ?? '').trim();
  if (!text || isDateText(text)) return false;
  if (countChinese(text) > 2) return true;
  return /[A-Za-z]/.test(text) && /\S+\s+\S+/.test(text);
}

/** 写成编码或日期时各语言通用、写成说明文字才翻译的字段；其余字段只要有内容就翻译。 */
const DESCRIPTION_ONLY_CHECKS = {
  batchNo: isCodeDescription, customerOrderNo: isCodeDescription, serialNo: isCodeDescription,
  manufacturingDate: isManufacturingDateDescription,
};

/** 字段的中文内容是否需要机器翻译；生产批次、订单号、序列号、制造日期按内容判断，其它字段有内容就翻译。 */
export function isAutoTranslatableField(field, value) {
  const check = DESCRIPTION_ONLY_CHECKS[field];
  return check ? check(value) : true;
}

export function pickTranslatableSource(values) {
  return Object.fromEntries(TRANSLATABLE_FIELDS
    .filter((field) => isAutoTranslatableField(field, values?.[field]))
    .map((field) => [field, values?.[field]]));
}

/** 只翻译发生变化的字段；清空的字段立即清除旧译文。 */
/**
 * 产品的可翻译字段：去掉引用企业「安全与合规」统一配置的板块。
 * 这些板块由企业配置统一翻译一次，不在每个产品里重复翻译；产品表单保存与后台翻译任务都用这个入口。
 * @param {object} values 表单值或已序列化的产品行（inheritedFields；兼容下划线的 inherited_fields）
 */
export function pickProductTranslatableSource(values) {
  return omitInheritedFields(pickTranslatableSource(values), values?.inheritedFields ?? values?.inherited_fields);
}

export function diffTranslatableSource(previous, next) {
  const changed = [];
  const cleared = [];
  for (const field of TRANSLATABLE_FIELDS) {
    if (stableSerialize(previous?.[field]) === stableSerialize(next?.[field])) continue;
    // 普通批次号不翻译：中文从说明文字改回普通批次号时，只需清掉旧译文
    if (!isAutoTranslatableField(field, next?.[field])) {
      if (hasTranslatableContent(previous?.[field])) cleared.push(field);
      continue;
    }
    if (hasTranslatableContent(next?.[field])) changed.push(field);
    else cleared.push(field);
  }
  return { changed, cleared };
}

export function clearTranslationFields(existing, fields) {
  const result = Object.fromEntries(Object.entries(existing || {}).map(([language, content]) => [language, { ...content }]));
  for (const content of Object.values(result)) {
    // 用 null 显式覆盖：表单保存时还会与服务端完整译文做浅合并，delete 会让旧值重新出现。
    for (const field of fields) content[field] = null;
  }
  return result;
}

/**
 * 只覆盖本次翻译的字段，其他字段及人工译文保持不变。
 * 某种语言未产出新译文时删除该字段旧译文，公开页按「英文 → 中文」回退而不是展示过期内容。
 */
/**
 * 合并「译文对应的中文源」基线：翻译落库时只更新本次翻译过的字段，其余保持不变。
 * 中文已被清空的字段从基线中移除，与 mergeFieldTranslations 的删除语义一致，
 * 避免基线里残留旧内容导致下次保存误判「未变化」。
 */
export function mergeTranslatedSource(existing, provided) {
  const base = existing && typeof existing === 'object' && !Array.isArray(existing) ? { ...existing } : {};
  if (!provided || typeof provided !== 'object' || Array.isArray(provided)) return base;
  for (const [field, value] of Object.entries(provided)) {
    if (hasTranslatableContent(value)) base[field] = value;
    else delete base[field];
  }
  return base;
}

export function applyAutomaticTranslations(existing, translated, fields, targets = AUTO_TRANSLATE_TARGETS) {
  const result = clearTranslationFields(existing, fields);
  for (const language of targets) {
    const content = translated?.[language];
    if (!content) continue;
    result[language] = { ...(result[language] || {}) };
    for (const field of fields) {
      if (hasTranslatableContent(content[field])) result[language][field] = content[field];
    }
  }
  return result;
}
