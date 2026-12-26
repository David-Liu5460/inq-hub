import { AUTO_TRANSLATE_TARGETS, hasTranslatableContent, pickProductTranslatableSource } from '../../../shared/autoTranslate.js';
import { productPayload } from './products.js';
import { translateProductFields } from './translator.js';

/** 以当前中文主内容为唯一来源，重建全部语言译文并生成可保存的产品负载。 */
export async function buildChineseRepairPayload(product, translate = translateProductFields) {
  const source = pickProductTranslatableSource(product);
  const fields = Object.fromEntries(Object.entries(source).filter(([, value]) => hasTranslatableContent(value)));
  let translations = {};
  let warnings = [];
  if (Object.keys(fields).length) {
    const result = await translate({
      fields,
      targetLanguages: AUTO_TRANSLATE_TARGETS,
      existing: {},
      overwrite: true,
    });
    translations = result.translations || {};
    warnings = result.warnings || [];
    // 服务整体异常时保留原产品，避免把现有译文一次性清空；部分语言失败由公开页按「英文 → 中文」回退。
    if (!Object.keys(translations).length && warnings.length) throw new Error('所有语言均翻译失败，本产品未修改');
  }
  const data = productPayload({
    ...product,
    translations,
    productNameEn: translations.en?.productName || null,
  }, false);
  return { data, warnings };
}
