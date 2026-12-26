import { isAutoTranslatableField } from './autoTranslate.js';
import { htmlHasContent, normalizeSectionContent, sectionFieldSet } from './sectionContent.js';

// 只保存一份中文主数据、所有语言共用的字段：固定单位的内置规格、化学体系（化学式）、
// 合规认证（标准编号）。化学式与认证编号国际通用，机翻会改写甚至串成别的内容，
// 因此英文/预览/公开页统一取主数据。这些字段不能出现在 TRANSLATABLE_FIELDS 里，
// 历史译文会被 cleanTranslations 清洗掉，解析时也会被这里直接短路。
export const SHARED_SPEC_FIELDS = new Set([
  'chemistry', 'certifications', 'dimensions',
  'chargeCurrent', 'dischargeCurrent', 'maxChargeCurrent', 'maxDischargeCurrent',
  'chargeCutoffVoltage', 'dischargeCutoffVoltage',
  'chargeTemp', 'dischargeTemp', 'storageTemp', 'thicknessExpansion',
]);

const objectListFields = {
  hazardousSubstances: new Set(['formula']),
  otherHazardousSubstances: new Set(['formula']),
  rawMaterials: new Set(['percentage']),
  recycledContent: new Set(['percentage']),
  customSpecifications: new Set(),
};
const stringListFields = new Set(['extinguishingAgents']);

const hasValue = (value) => value != null && (typeof value !== 'string' || value.trim().length > 0);
/** 目标语言译文缺失时优先用英文，英文也缺失才回退中文主数据。 */
const withEnglishFallback = (translated, english, source) => hasValue(translated)
  ? translated : hasValue(english) ? english : source;

/**
 * 中文数组决定条目数量与顺序，译文只覆盖文字。
 * 这样中文后新增的条目会立即出现在其他语言中，删除的条目也不会被旧译文复活。
 */
function mergeObjectList(source, translated, sharedKeys, english) {
  const sourceItems = Array.isArray(source) ? source : [];
  const translatedItems = Array.isArray(translated) ? translated : [];
  const englishItems = Array.isArray(english) ? english : [];
  return sourceItems.map((item, index) => {
    const targetItem = translatedItems[index];
    const englishItem = englishItems[index];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return withEnglishFallback(targetItem, englishItem, item);
    }
    const targetObject = targetItem && typeof targetItem === 'object' && !Array.isArray(targetItem) ? targetItem : {};
    const englishObject = englishItem && typeof englishItem === 'object' && !Array.isArray(englishItem) ? englishItem : {};
    const result = { ...item };
    const keys = new Set([...Object.keys(item), ...Object.keys(targetObject), ...Object.keys(englishObject)]);
    for (const key of keys) {
      if (sharedKeys.has(key)) { result[key] = item[key]; continue; }
      result[key] = withEnglishFallback(targetObject[key], englishObject[key], item[key]);
    }
    return result;
  });
}

function mergeStringList(source, translated, english) {
  const sourceItems = Array.isArray(source) ? source : [];
  const translatedItems = Array.isArray(translated) ? translated : [];
  const englishItems = Array.isArray(english) ? english : [];
  return sourceItems.map((item, index) => withEnglishFallback(translatedItems[index], englishItems[index], item));
}

const imageTagPattern = /<img\b[^>]*>/gi;

/** 富文本保留译文文字，但图片标签完全以中文主内容为准。 */
export function syncSectionHtmlImages(sourceHtml, translatedHtml) {
  const sourceImages = String(sourceHtml || '').match(imageTagPattern) || [];
  let index = 0;
  let html = String(translatedHtml || '').replace(imageTagPattern, () => sourceImages[index++] || '');
  if (index < sourceImages.length) html += sourceImages.slice(index).join('');
  return html;
}

/** 板块的结构、模式、图标、图片共享，文字按「目标语言 → 英文 → 中文」逐条回退。 */
export function mergeLocalizedSection(source, translated, english) {
  const sourcePayload = normalizeSectionContent(source);
  if (!sourcePayload) return null;
  const translatedPayload = normalizeSectionContent(translated);
  const englishPayload = normalizeSectionContent(english);
  const items = sourcePayload.items.map((item, index) => ({
    ...item,
    text: withEnglishFallback(translatedPayload?.items?.[index]?.text, englishPayload?.items?.[index]?.text, item.text),
  }));
  const translatedHtml = htmlHasContent(translatedPayload?.html) ? translatedPayload.html
    : htmlHasContent(englishPayload?.html) ? englishPayload.html : '';
  const html = htmlHasContent(sourcePayload.html)
    ? (translatedHtml ? syncSectionHtmlImages(sourcePayload.html, translatedHtml) : sourcePayload.html)
    : '';
  return normalizeSectionContent({
    ...sourcePayload,
    items,
    html,
    images: sourcePayload.images,
    texts: mergeStringList(sourcePayload.texts, translatedPayload?.texts, englishPayload?.texts),
  });
}

/** 公开页与预览共用的字段解析：共享值取中文主数据，译文只负责可翻译文字。 */
export function resolveProductField(product, field, language) {
  const source = product?.[field];
  if (!product || language === 'zh' || SHARED_SPEC_FIELDS.has(field)) return source;
  // 普通批次号、具体日期各语言通用：即使译文里残留同名内容，也显示主数据本身
  if (!isAutoTranslatableField(field, source)) return source;
  const translations = product.translations || {};
  const translated = translations[language]?.[field];
  // 其它语言缺译文时优先展示英文（英文由编辑页即时翻译 + 后台优先兜底保障），
  // 英文也缺失才回退中文主数据，避免海外访客看到中文占位内容。
  const english = language === 'en' ? undefined : translations.en?.[field];
  if (sectionFieldSet.has(field)) return mergeLocalizedSection(source, translated, english);
  if (Object.hasOwn(objectListFields, field)) return mergeObjectList(source, translated, objectListFields[field], english);
  if (stringListFields.has(field)) return mergeStringList(source, translated, english);
  if (hasValue(translated) && (!Array.isArray(translated) || translated.length)) return translated;
  if (hasValue(english) && (!Array.isArray(english) || english.length)) return english;
  if (field === 'productName' && hasValue(product.productNameEn)) return product.productNameEn;
  return source;
}
