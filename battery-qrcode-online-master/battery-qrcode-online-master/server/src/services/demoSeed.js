import {
  buildDemoProductPayload, buildDemoTemplatePayload,
  DEMO_PRODUCT_MODEL, DEMO_TEMPLATE_DESCRIPTION, DEMO_TEMPLATE_NAME,
} from '../../../shared/demoSeed.js';
import { DEMO_TRANSLATION_FIELDS, buildDemoTranslations } from '../../../shared/demoSeedTranslations.js';
import { stableSerialize } from '../../../shared/autoTranslate.js';
import { normalizeSectionContent, sectionFieldSet, sectionToTranslatable } from '../../../shared/sectionContent.js';
import { cleanTranslations, DEFAULT_PARENT_INTERNAL_NAME, insertProduct, productFields, productPayload } from './products.js';
import { publishProductWithQuery } from './productPublisher.js';
import { markProductTranslationsDone } from './productTranslationQueue.js';

export { DEMO_PRODUCT_MODEL, DEMO_TEMPLATE_NAME } from '../../../shared/demoSeed.js';

// 早期版本的预置标识，用于部署时把存量示例数据升级为最新内容，避免改名后重复创建
export const LEGACY_TEMPLATE_NAME = '示例模板 · 聚合物锂离子电芯';
export const LEGACY_PRODUCT_MODEL = 'DEMO-7565121';
export const PREVIOUS_PRODUCT_MODEL = 'TY7565121';
/** 识别示例产品时兼容当前及全部历史型号；以后再改名，把旧型号追加进来即可。 */
export const DEMO_PRODUCT_MODELS = [DEMO_PRODUCT_MODEL, LEGACY_PRODUCT_MODEL, PREVIOUS_PRODUCT_MODEL];

/** 按 templates.js 同样的 productFields 白名单补齐模板 payload。 */
export function buildDemoTemplateRow() {
  const source = buildDemoTemplatePayload();
  const payload = Object.fromEntries(Object.keys(productFields).map((key) => [key, source[key] ?? null]));
  return { name: DEMO_TEMPLATE_NAME, description: DEMO_TEMPLATE_DESCRIPTION, payload };
}

/**
 * 为企业播种一份预置产品模板 + 一份预置产品（已发布，带型号二维码）。
 * 幂等：按新旧预置标识识别已有数据；模板刷新为最新内容，未发布的旧草稿示例产品
 * 升级内容后补发布并生成二维码；企业已发布/修改过的示例产品不再覆盖。
 * 示例产品的多语言译文是随代码发布的固定译文（见 shared/demoSeedTranslations.js），
 * 播种时直接写入，不调用机器翻译、不占用翻译任务。
 *
 * @param tx 事务对象（tx.query(sql, params) => rows），与 insertProduct / publishProductWithQuery 一致
 * @param options.publish 可注入的发布函数，便于回归测试
 */
export async function seedDemoForCompany(tx, companyId, userId, { publish = publishProductWithQuery } = {}) {
  const templateRow = buildDemoTemplateRow();
  const templateRows = await tx.query(
    'SELECT id,name FROM product_templates WHERE company_id=? AND name IN (?,?) LIMIT 1',
    [companyId, templateRow.name, LEGACY_TEMPLATE_NAME]);
  let templateId = templateRows[0]?.id ?? null;
  let createdTemplate = false;
  if (!templateId) {
    const inserted = await tx.query(
      'INSERT INTO product_templates(company_id,name,description,payload,created_by) VALUES(?,?,?,?,?)',
      [companyId, templateRow.name, templateRow.description, JSON.stringify(templateRow.payload), userId]);
    templateId = inserted.insertId;
    createdTemplate = true;
  } else {
    await tx.query(
      'UPDATE product_templates SET name=?,description=?,payload=? WHERE id=? AND company_id=?',
      [templateRow.name, templateRow.description, JSON.stringify(templateRow.payload), templateId, companyId]);
  }

  const productRows = await tx.query(
    `SELECT id,published_payload FROM products WHERE company_id=? AND parent_product_id IS NULL AND deleted_at IS NULL AND model IN (${DEMO_PRODUCT_MODELS.map(() => '?').join(',')}) LIMIT 1`,
    [companyId, ...DEMO_PRODUCT_MODELS]);
  const existing = productRows[0] || null;
  const data = productPayload({
    ...buildDemoProductPayload(), translations: buildDemoTranslations(), internalName: DEFAULT_PARENT_INTERNAL_NAME,
  });
  let productId = existing?.id ?? null;
  let createdProduct = false;
  let upgradedProduct = false;
  if (!existing) {
    data.template_id = templateId;
    productId = await insertProduct(tx, companyId, userId, data);
    createdProduct = true;
  } else if (!existing.published_payload) {
    // 旧版示例产品是未发布草稿：刷新内容并关联模板，随后补发布生成型号二维码
    const columns = Object.keys(data);
    await tx.query(
      `UPDATE products SET ${columns.map((column) => `${column}=?`).join(',')},template_id=?,updated_by=? WHERE id=? AND company_id=?`,
      [...columns.map((column) => data[column]), templateId, userId, productId, companyId]);
    upgradedProduct = true;
  }
  if (createdProduct || upgradedProduct) {
    // 固定译文已随产品写入：直接标记翻译完成，首次发布与列表都不会再排队翻译
    await markProductTranslationsDone(tx.query, productId, companyId);
  }

  const published = createdProduct || upgradedProduct;
  if (published) {
    await publish(tx.query, {
      companyId, productId, userId, description: '预置产品首次发布', createModelQrcode: true,
    });
  }
  return { templateId, productId, createdTemplate, createdProduct, upgradedProduct, published };
}

/* ---------- 存量预置数据的文案升级 ---------- */

/**
 * 上一版预置「废旧电池预防与管理」的逐项文案：注明 key 的在最新预置里换成同图标条目的文案，
 * 没注明 key 的直接删除（最新预置里已没有对应条目）。
 */
const LEGACY_WASTE_ITEMS = [
  { key: 'recycle', text: 'Möbius 循环标志：电池可回收，请交由授权回收机构处理，不要投入普通垃圾桶。' },
  { text: '免费交回：可通过指定回收点、零售商或官方收集设施免费退回废旧电池，无需购买新产品。' },
];

const parsePayload = (raw) => {
  if (raw == null || raw === '') return null;
  let value = raw;
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { return null; }
  }
  return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
};

/**
 * 把存量预置数据里的「废旧电池预防与管理」从上一版文案升级为最新预置文案。
 * 只动文字还与旧预置逐字相同的条目：在最新预置里还有同图标条目的换成最新文案，最新预置已去掉的删除；
 * 企业改过的条目、图标、模式与其它字段一律不动。不是逐项负载、或没有条目命中旧文案时返回 null。
 * @param {object|string} raw 板块负载（对象或其 JSON 文本）
 * @returns {{source: object, removedIndexes: number[]}|null} source 为升级后的负载；removedIndexes 为被删除条目在原负载中的序号
 */
export function upgradeLegacyDemoWasteSection(raw) {
  const source = parsePayload(raw);
  if (!source || source.mode !== 'list' || !Array.isArray(source.items)) return null;
  const latestTexts = new Map(
    buildDemoTemplatePayload().wasteManagement.items.map((item) => [item.icon?.key, item.text]));
  const legacyItems = new Map(LEGACY_WASTE_ITEMS.map((item) => [item.text, item]));
  const items = [];
  const removedIndexes = [];
  let changed = false;
  source.items.forEach((item, index) => {
    const text = typeof item === 'string' ? item.trim() : String(item?.text ?? '').trim();
    const legacy = legacyItems.get(text);
    if (!legacy) {
      items.push(item);
      return;
    }
    changed = true;
    const latestText = legacy.key ? latestTexts.get(legacy.key) : null;
    if (latestText == null) {
      removedIndexes.push(index);
      return;
    }
    items.push(typeof item === 'string' ? { icon: null, text: latestText } : { ...item, text: latestText });
  });
  return changed ? { source: { ...source, items }, removedIndexes } : null;
}

/**
 * 中文条目被删除后，把按序号对齐的译文板块同步删除同样的条目。
 * 译文不是逐项、没有条目、或条数与中文原本就对不上时返回 null（保持不动）。
 */
function dropTranslatedItems(payload, sourceCount, removedIndexes) {
  if (!removedIndexes.length) return null;
  const section = parsePayload(payload);
  if (!section || !Array.isArray(section.items) || section.items.length !== sourceCount) return null;
  const removed = new Set(removedIndexes);
  return { ...section, items: section.items.filter((_, index) => !removed.has(index)) };
}

/**
 * 升级一行示例产品的「废旧电池预防与管理」：产品当前内容与已发布快照各自独立处理，
 * 两边都同步删除按序号对齐的译文条目；发布历史版本不动。
 * @param {object} row 产品行，需含 waste_management、translations 与 published_payload
 * @returns {{columns: Object<string,string>, snapshot: string|null, changes: Array<{where:string, removedIndexes:number[]}>}}
 *   columns 为需要写回的列（仅发生变化的），snapshot 为新的快照文本（未变化为 null）
 */
export function upgradeLegacyDemoProductRow(row) {
  const columns = {};
  const snapshot = {};
  const changes = [];
  const isText = (value) => typeof value === 'string';
  /** @returns 是否有译文条目被删除 */
  const upgrade = (translations, getSection, setSection, setTranslation, where) => {
    const result = upgradeLegacyDemoWasteSection(getSection());
    if (!result) return false;
    const sourceCount = parsePayload(getSection()).items.length;
    setSection(result.source);
    let translatedChanged = false;
    for (const [lang, fields] of Object.entries(translations || {})) {
      const next = dropTranslatedItems(fields?.wasteManagement, sourceCount, result.removedIndexes);
      if (next) {
        setTranslation(lang, next);
        translatedChanged = true;
      }
    }
    changes.push({ where, removedIndexes: result.removedIndexes });
    return translatedChanged;
  };

  let rowTranslations = parsePayload(row.translations) || {};
  const rowTranslatedChanged = upgrade(
    rowTranslations,
    () => row.waste_management,
    (source) => { columns.waste_management = JSON.stringify(source); },
    (lang, section) => { rowTranslations = { ...rowTranslations, [lang]: { ...rowTranslations[lang], wasteManagement: section } }; },
    'product',
  );
  if (rowTranslatedChanged) columns.translations = JSON.stringify(rowTranslations);

  // 快照只解析一次：后面的修改都落在这个对象上，最后整体写回
  const snapshotPayload = parsePayload(row.published_payload);
  const product = snapshotPayload?.product;
  if (product && typeof product === 'object') {
    let snapshotTranslations = isText(product.translations) ? (parsePayload(product.translations) || {}) : (product.translations || {});
    const snapshotChanged = upgrade(
      snapshotTranslations,
      () => product.wasteManagement,
      (source) => { product.wasteManagement = isText(product.wasteManagement) ? JSON.stringify(source) : source; },
      (lang, section) => {
        // 快照里的板块与译文通常是对象，个别可能是 JSON 文本：写回时保持原有类型
        const previous = snapshotTranslations[lang]?.wasteManagement;
        snapshotTranslations = { ...snapshotTranslations, [lang]: { ...snapshotTranslations[lang], wasteManagement: isText(previous) ? JSON.stringify(section) : section } };
      },
      'snapshot',
    );
    if (snapshotChanged) product.translations = isText(product.translations) ? JSON.stringify(snapshotTranslations) : snapshotTranslations;
    if (changes.some((change) => change.where === 'snapshot')) snapshot.value = JSON.stringify(snapshotPayload);
  }
  return { columns, snapshot: snapshot.value ?? null, changes };
}

/**
 * 升级一份预置模板负载（product_templates.payload）里的「废旧电池预防与管理」。
 * 注意该列是 JSON 类型：用 mysql2 读出来已经是对象（不是文本），所以入参两种形态都接受。
 * @param {object|string} payload 模板负载（对象或其 JSON 文本）
 * @returns {string|null} 升级后的负载 JSON 文本（可直接落库）；无需改动返回 null
 */
export function upgradeLegacyDemoTemplatePayload(payload) {
  const source = parsePayload(payload);
  const result = source && upgradeLegacyDemoWasteSection(source.wasteManagement);
  if (!result) return null;
  return JSON.stringify({ ...source, wasteManagement: result.source });
}

/* ---------- 存量示例产品补固定译文 ---------- */

let cachedTranslations = null;

/** 经过产品表单同样的清洗后的固定译文（语言码 → { 字段: 译文 }），只清洗一次。 */
function demoTranslations() {
  if (!cachedTranslations) cachedTranslations = parsePayload(cleanTranslations(buildDemoTranslations())) || {};
  return cachedTranslations;
}

/** 板块只比较可翻译的文字（条目、富文本、轮播文案），版式、模式、图标的差异不算企业改过文案。 */
const textSignature = (field, raw) => {
  const value = typeof raw === 'string' ? parseJsonText(field, raw) : raw;
  if (value == null || value === '' || (Array.isArray(value) && !value.length)) return null;
  return stableSerialize(sectionFieldSet.has(field) ? sectionToTranslatable(value) : value);
};
const jsonTextFields = new Set(['hazardousSubstances', 'extinguishingAgents', 'overview']);
function parseJsonText(field, text) {
  if (!sectionFieldSet.has(field) && !jsonTextFields.has(field)) return text;
  if (typeof text !== 'string') return text;
  try { return JSON.parse(text); } catch { return null; }
}
const hasContent = (value) => value != null && (typeof value !== 'string' || value.trim().length > 0)
  && (!Array.isArray(value) || value.length > 0);

/** 板块文字是否仍与预置示例模板逐字相同（不是企业自己填的）。 */
export function isDemoDefaultSection(field, raw) {
  const own = textSignature(field, raw);
  return own != null && own === textSignature(field, buildDemoTemplatePayload()[field]);
}

/**
 * 给一份数据（示例产品当前内容或已发布快照）补上固定译文。
 * 只补「文字与预置逐字相同」且「该语言这个字段还没有译文」的字段：
 * 企业改过文案的字段不补（补了译文就对不上），已有的译文（含人工填写的）一律不覆盖。
 * @param {object} product 产品的 camelCase 字段对象（DEMO_TRANSLATION_FIELDS + translations）；板块 / JSON 字段可以是对象或 JSON 文本
 * @returns {{translations: object, matched: string[], skipped: string[], filled: number}}
 *   translations 为补完后的完整译文对象；matched / skipped 为与预置文字一致 / 不一致的字段；filled 为实际补上的译文字段数（无可补时为 0）
 */
export function fillDemoTranslations(product) {
  const seed = buildDemoProductPayload();
  const statics = demoTranslations();
  const matched = [];
  const skipped = [];
  for (const field of DEMO_TRANSLATION_FIELDS) {
    const own = textSignature(field, product?.[field]);
    if (own != null && own === textSignature(field, seed[field])) matched.push(field);
    else skipped.push(field);
  }
  const translations = { ...(parsePayload(product?.translations) || {}) };
  let filled = 0;
  for (const [language, fields] of Object.entries(statics)) {
    for (const field of matched) {
      if (hasContent(translations[language]?.[field])) continue;
      translations[language] = { ...translations[language], [field]: fields[field] };
      filled += 1;
    }
  }
  return { translations, matched, skipped, filled };
}

/** products 行 → 供 fillDemoTranslations 使用的字段对象；板块 / JSON 列兼容对象与 JSON 文本两种形态。 */
const rowToProduct = (row) => ({
  productName: row.product_name, category: row.category, manufacturePlace: row.manufacture_place,
  hazardousSubstances: row.hazardous_substances, extinguishingAgents: row.extinguishing_agents,
  overview: row.overview, safetyWarnings: row.safety_warnings, wasteManagement: row.waste_management,
  environmentalImpact: row.environmental_impact, complianceStatement: row.compliance_statement,
  translations: row.translations,
});

/**
 * 给一行存量示例产品补固定译文：当前内容与已发布快照（公开页读的是快照）各自独立判断、独立补全。
 * 两边都只补空缺的译文字段，不改任何中文内容，也不动已有译文；发布历史版本不动（由调用方决定是否同步当前版本）。
 * @param {object} row 产品行，需含 product_name、category、manufacture_place、五个板块列、hazardous_substances、extinguishing_agents、translations 与 published_payload
 * @returns {{translations: string|null, snapshot: string|null, current: object, snapshotResult: object|null}}
 *   translations / snapshot 为需要写回的 JSON 文本（无需改动为 null）；current / snapshotResult 为 fillDemoTranslations 的结果（没有快照时 snapshotResult 为 null）
 */
export function fillDemoProductRow(row) {
  const current = fillDemoTranslations(rowToProduct(row));
  let snapshotResult = null;
  let snapshot = null;
  const snapshotPayload = parsePayload(row.published_payload);
  const product = snapshotPayload?.product;
  if (product && typeof product === 'object') {
    snapshotResult = fillDemoTranslations(product);
    if (snapshotResult.filled) {
      // 快照里的 translations 通常是对象，个别可能是 JSON 文本：写回时保持原有类型
      product.translations = typeof product.translations === 'string' ? JSON.stringify(snapshotResult.translations) : snapshotResult.translations;
      snapshot = JSON.stringify(snapshotPayload);
    }
  }
  return {
    translations: current.filled ? JSON.stringify(current.translations) : null,
    snapshot,
    current,
    snapshotResult,
  };
}

/* ---------- 存量预置数据升级为最新预置内容（安全警告 / 废旧电池管理 / 符合性声明） ---------- */

export const DEMO_REFRESH_FIELDS = ['safetyWarnings', 'wasteManagement', 'complianceStatement'];

/** 文案扩充前的三个逐项板块：线上一版预置，图标 key 与文字逐条照录。 */
export const PREVIOUS_DEMO_SECTIONS = {
  safetyWarnings: [
    ['no-fire', '禁止火源：请勿将电池投入火中或焚烧，远离明火、炉具等高温热源，过度受热可能导致漏液、起火或爆炸。'],
    ['no-disassemble', '禁止拆解：请勿拆卸、挤压、刺穿或短路电池，鼓胀、漏液或异常发热时立即停止使用。'],
    ['keep-dry', '干燥存放：置于阴凉干燥处，避免金属物品同时接触正负极。'],
  ],
  wasteManagement: [
    ['no-wheeled-bin', '带轮垃圾桶划掉标志：本电池不得作为生活垃圾丢弃，必须单独收集。'],
    ['recycle', '循环标志：电池可回收，请交由授权回收机构处理，不要投入普通垃圾桶。'],
  ],
  complianceStatement: [
    ['ce', 'CE 标志：表示本产品符合适用的欧盟法规，包括欧盟电池法规（EU）2023/1542 的要求。'],
    ['ukca', 'UKCA 标志：表示产品符合英国相关法规，由制造方承担符合性声明责任。'],
    ['rohs', 'RoHS 标志：表示产品符合欧盟 RoHS 指令对铅、镉、汞、六价铬等有害物质的限制要求。'],
  ],
};

/** 逐项板块「正在展示的内容」的签名：每条的图标与文字；不是逐项模式返回 null。 */
function listSignature(raw) {
  const section = normalizeSectionContent(raw);
  if (!section || section.mode !== 'list') return null;
  return stableSerialize(section.items.map((item) => [item.icon?.key ?? item.icon?.url ?? null, item.text]));
}

const previousSignatures = Object.fromEntries(Object.entries(PREVIOUS_DEMO_SECTIONS).map(([field, entries]) => [
  field,
  listSignature({ mode: 'list', items: entries.map(([key, text]) => ({ icon: { type: 'builtin', key }, text })) }),
]));

/**
 * 把仍与上一版预置逐条相同的板块换成最新预置内容：只换条目，版式与备用富文本不动。
 * 不是逐项、已被企业改过（文字或图标）或已是最新内容的板块返回 null。
 * @param {object|string} raw 板块负载（对象或其 JSON 文本）
 * @returns {object|null} 升级后的板块负载
 */
export function refreshDemoSection(field, raw) {
  const signature = listSignature(raw);
  if (!signature || signature !== previousSignatures[field]) return null;
  return { ...parsePayload(raw), items: buildDemoTemplatePayload()[field].items };
}

/**
 * 板块换成最新预置内容后，把各语言这个字段的译文同步换成最新固定译文。
 * 只换「没有译文」或「条数与上一版预置一致」的译文（它们对应的就是上一版条目）；
 * 条数对不上的译文不动，以免覆盖企业自己填的内容。
 * @param {object|string} translations 译文对象（语言码 → { 字段: 译文 }）或其 JSON 文本
 * @param {string} field 板块字段（camelCase）
 * @param {(section: object, previous: *) => *} [toValue] 写回时的类型转换；缺省为对象（products.translations 是 JSON 列）
 * @returns {{translations: object, changed: boolean}}
 */
function refreshFieldTranslations(translations, field, toValue = (section) => section) {
  const previousCount = PREVIOUS_DEMO_SECTIONS[field].length;
  const statics = demoTranslations();
  const result = { ...(parsePayload(translations) || {}) };
  let changed = false;
  for (const language of Object.keys(statics)) {
    const previous = result[language]?.[field];
    const parsed = parsePayload(previous);
    const replaceable = !parsed?.items?.length || (parsed.mode === 'list' && parsed.items.length === previousCount);
    if (!replaceable) continue;
    result[language] = { ...result[language], [field]: toValue(statics[language][field], previous) };
    changed = true;
  }
  return { translations: result, changed };
}

/**
 * 升级一行示例产品的三个板块：当前内容与已发布快照各自独立处理，两边都同步换成最新固定译文；
 * 翻译基线（translated_source）里与上一版预置逐条相同的板块一并更新。发布历史版本不动。
 * @param {object} row 产品行，需含 safety_warnings、waste_management、compliance_statement、
 *   translations、translated_source 与 published_payload
 * @returns {{columns: Object<string,string>, snapshot: string|null, changes: Array<{where:string, field:string}>}}
 *   columns 为需要写回的列（仅发生变化的）；snapshot 为新的快照文本（未变化为 null）
 */
export function refreshDemoProductRow(row) {
  const columns = {};
  const snapshot = {};
  const changes = [];
  const isText = (value) => typeof value === 'string';
  const fieldColumns = {
    safetyWarnings: 'safety_warnings', wasteManagement: 'waste_management', complianceStatement: 'compliance_statement',
  };

  let rowTranslations = parsePayload(row.translations) || {};
  let rowTranslationsChanged = false;
  for (const [field, column] of Object.entries(fieldColumns)) {
    const next = refreshDemoSection(field, row[column]);
    if (!next) continue;
    columns[column] = JSON.stringify(next);
    changes.push({ where: 'product', field });
    const refreshed = refreshFieldTranslations(rowTranslations, field);
    if (refreshed.changed) {
      rowTranslations = refreshed.translations;
      rowTranslationsChanged = true;
    }
  }
  if (rowTranslationsChanged) columns.translations = JSON.stringify(rowTranslations);

  const baseline = parsePayload(row.translated_source);
  if (baseline) {
    let nextSource = baseline;
    let baselineChanged = false;
    for (const field of DEMO_REFRESH_FIELDS) {
      const next = refreshDemoSection(field, baseline[field]);
      if (!next) continue;
      nextSource = { ...nextSource, [field]: next };
      baselineChanged = true;
    }
    if (baselineChanged) columns.translated_source = JSON.stringify(nextSource);
  }

  // 快照只解析一次：修改都落在这个对象上，最后整体写回；板块与译文保持原有的对象 / JSON 文本类型
  const snapshotPayload = parsePayload(row.published_payload);
  const product = snapshotPayload?.product;
  if (product && typeof product === 'object') {
    let snapshotTranslations = isText(product.translations) ? (parsePayload(product.translations) || {}) : (product.translations || {});
    let snapshotTranslationsChanged = false;
    for (const field of DEMO_REFRESH_FIELDS) {
      const next = refreshDemoSection(field, product[field]);
      if (!next) continue;
      product[field] = isText(product[field]) ? JSON.stringify(next) : next;
      changes.push({ where: 'snapshot', field });
      const refreshed = refreshFieldTranslations(snapshotTranslations, field, (section, previous) => (isText(previous) ? JSON.stringify(section) : section));
      if (refreshed.changed) {
        snapshotTranslations = refreshed.translations;
        snapshotTranslationsChanged = true;
      }
    }
    if (snapshotTranslationsChanged) {
      product.translations = isText(product.translations) ? JSON.stringify(snapshotTranslations) : snapshotTranslations;
    }
    if (changes.some((change) => change.where === 'snapshot')) snapshot.value = JSON.stringify(snapshotPayload);
  }
  return { columns, snapshot: snapshot.value ?? null, changes };
}
