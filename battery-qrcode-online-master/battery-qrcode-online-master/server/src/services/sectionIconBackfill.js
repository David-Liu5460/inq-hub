/**
 * 为存量产品的逐项板块补内置图标：只给「当前以逐项模式展示、且没有图标」的条目填 icon，
 * 文字、顺序、模式及其它结构一律原样保留（部分客户改过文案，不能覆盖）。
 * 图标按条目文字的关键词推断，匹配不上就不加，不做任何猜测。
 * 多语言译文里不存图标：公开页的条目图标统一取自中文主数据（见 shared/localizedProduct.js）。
 */
import { MAX_SECTION_ITEMS, MAX_SECTION_ITEM_TEXT, SECTION_BUILTIN_ICONS, pickSectionDisplay } from '../../../shared/sectionContent.js';

/** 板块字段 → products 表列名。 */
export const SECTION_COLUMNS = {
  safetyWarnings: 'safety_warnings',
  wasteManagement: 'waste_management',
  environmentalImpact: 'environmental_impact',
  complianceStatement: 'compliance_statement',
};

const builtinIconSet = new Set(SECTION_BUILTIN_ICONS);

/** 关键词 → 内置图标。数组顺序即优先级：认证标志最先，其后是防潮 / 拆解 / 火源 / 垃圾桶 / 交回 / 回收等。 */
export const ICON_MATCH_RULES = [
  [/(^|[^A-Za-z])CE([^A-Za-z]|$)/, 'ce'],
  [/UKCA/i, 'ukca'],
  [/ROHS/i, 'rohs'],
  [/UN\s?38[.．]?3/i, 'un383'],
  [/IEC\s?62133/i, 'iec62133'],
  [/REACH/, 'reach'],
  // 防潮排在拆解之前：「请勿浸入水中……否则短路」「存放于阴凉干燥处……以免短路」讲的是防水防潮，不是禁止拆解
  [/干燥|潮湿|受潮|淋雨|进水|浸水|入水|防水|阴凉|dry|damp|moist|wet/i, 'keep-dry'],
  // 不收录「短路」：它常作为后果出现在各种注意事项里（儿童误触、浸水、混放金属物），不能说明这一条在讲拆解
  [/拆卸|拆解|拆开|挤压|压碎|刺穿|穿刺|disassembl|crush|punctur/i, 'no-disassemble'],
  [/火|燃烧|焚烧|高温|加热|热源|暴晒|阳光直射|fire|flame|burn|heat/i, 'no-fire'],
  // 电池异常状态（鼓胀、漏液、异常发热）应停止使用：按产品要求统一用「有害物质」图标
  [/鼓胀|膨胀|漏液|异常发热|异常过热|变形|损坏|swell|leak|overheat|damag/i, 'hazard'],
  [/生活垃圾|垃圾桶|垃圾|丢弃|扔|wheeled|wheelie|bin\b|waste/i, 'no-wheeled-bin'],
  [/单独收集|退回|交回|回收点|收集点|回收站|收集设施|回收设施|回收箱|take-?back|return|collection/i, 'weee'],
  [/回收|循环|再生|recycl|reuse/i, 'recycle'],
  [/重金属|污染|土壤|水源|排放|heavy metal|pollut|soil|water/i, 'heavy-metal'],
  [/有害物质|化学物质|危害|健康|有毒|hazard|health|substance/i, 'hazard'],
  [/资源|原材料|材料|循环利用|resource/i, 'recycle-globe'],
];

/** 「标题：正文」里的标题：开头 1~30 个字符、不含冒号；没有这种结构返回 null。 */
const titleOf = (text) => text.match(/^([^：:]{1,30})[：:]/)?.[1] ?? null;

/**
 * 按条目文字推断内置图标 key；没有把握返回 null。
 * 客户文案常写成「标题：正文」，标题才说明这一条在讲什么（正文里常出现“否则短路”“存在起火风险”这类后果描述），
 * 因此先按标题判断，标题判断不出再按全文判断。
 */
export function matchSectionIcon(text) {
  const value = String(text ?? '').trim();
  if (!value) return null;
  const title = titleOf(value);
  for (const candidate of title ? [title, value] : [value]) {
    for (const [pattern, key] of ICON_MATCH_RULES) {
      if (pattern.test(candidate)) return builtinIconSet.has(key) ? key : null;
    }
  }
  return null;
}

const hasIcon = (icon) => Boolean(icon && (typeof icon === 'string' || icon.url || (icon.type === 'builtin' && icon.key)));

const parseSection = (raw) => {
  if (raw == null || raw === '') return null;
  let value = raw;
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { return null; }
  }
  return value && typeof value === 'object' && !Array.isArray(value) && Array.isArray(value.items) ? value : null;
};

/**
 * 给一段板块内容补图标：只改「正在逐项展示且无图标」的条目的 icon 字段。
 * @param {object|string} raw 板块负载（对象或其 JSON 文本）
 * @returns {{ source: object|null, isText: boolean, added: Array<{index:number,key:string,text:string}> }}
 *   source 为补过图标的负载对象（未改动时与入参等价）；raw 不是逐项展示的负载时 source 为 null
 */
export function backfillSectionIcons(raw) {
  const source = parseSection(raw);
  if (!source || pickSectionDisplay(raw)?.mode !== 'list') return { source: null, isText: typeof raw === 'string', added: [] };
  const added = [];
  source.items.forEach((item, index) => {
    if (!item || typeof item !== 'object' || !String(item.text ?? '').trim() || hasIcon(item.icon)) return;
    const key = matchSectionIcon(item.text);
    if (!key) return;
    // 只写 icon，text 保持原引用/原值
    item.icon = { type: 'builtin', key };
    added.push({ index, key, text: item.text });
  });
  return { source, isText: typeof raw === 'string', added };
}

/**
 * 给一行产品补图标：同时处理产品当前内容与已发布快照（公开页读的是快照）。
 * 两边各自独立判断，互不影响；`translations` 与发布历史版本不动。
 * @param {object} row 产品行，需含四个板块列与 published_payload
 * @returns {{columns: Object<string,string>, snapshot: string|null, changes: Array<{field:string,where:string,index:number,key:string,text:string}>}}
 *   columns 为需要写回的列（仅发生变化的），snapshot 为新的快照文本（未变化为 null）
 */
export function backfillProductRow(row) {
  const columns = {};
  const snapshot = {};
  const changes = [];
  const collect = (field, raw, where) => {
    const result = backfillSectionIcons(raw);
    for (const item of result.added) changes.push({ field, where, ...item });
    return result;
  };
  for (const [field, column] of Object.entries(SECTION_COLUMNS)) {
    const result = collect(field, row[column], 'product');
    if (result.added.length) columns[column] = JSON.stringify(result.source);
  }
  if (row.published_payload) {
    let parsed;
    try { parsed = JSON.parse(row.published_payload); } catch { parsed = null; }
    const product = parsed?.product;
    if (product && typeof product === 'object') {
      let snapshotChanged = false;
      for (const field of Object.keys(SECTION_COLUMNS)) {
        const raw = product[field];
        const result = collect(field, raw, 'snapshot');
        if (!result.added.length) continue;
        // 快照里的板块可能是对象也可能是 JSON 文本，写回时保持原有类型
        product[field] = result.isText ? JSON.stringify(result.source) : result.source;
        snapshotChanged = true;
      }
      if (snapshotChanged) snapshot.value = JSON.stringify(parsed);
    }
  }
  return { columns, snapshot: snapshot.value ?? null, changes };
}

/* ---------- 自由编排 → 带图标的逐项输入 ---------- */

const BLOCK_TAG = /<\/?(?:p|div|ul|ol|li|h[1-6]|blockquote|pre|br|section|article|header|footer|dd|dt|figcaption)\b[^>]*>/gi;
const COMPLEX_TAG = /<(?:table|iframe|script|style|video|audio|svg|canvas|object|embed|picture|figure)\b/i;
const INLINE_TAG = /<\/?[a-z!][^>]*>/i;
const NAMED_ENTITIES = {
  nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", hellip: '…', mdash: '—', ndash: '–',
  times: '×', deg: '°', copy: '©', reg: '®', plusmn: '±', middot: '·', rarr: '→', larr: '←', micro: 'µ',
};
const codePoint = (value, radix) => {
  const code = parseInt(value, radix);
  return Number.isFinite(code) && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : '';
};
const decodeEntities = (text) => text
  .replace(/&#x([0-9a-f]+);/gi, (match, hex) => codePoint(hex, 16) || match)
  .replace(/&#(\d+);/g, (match, dec) => codePoint(dec, 10) || match)
  .replace(/&([a-z]+);/gi, (match, name) => NAMED_ENTITIES[name.toLowerCase()] ?? match);
const collapse = (text) => decodeEntities(text).replace(/\s+/g, ' ').trim();

/**
 * 把不含图片的富文本按段落（p / li / 标题 / 换行）拆成纯文本行。
 * 只做「能无损拆」的拆分，以下情况不拆并返回原因：
 * image 含图片；complex 含表格 / 嵌入内容；inline 含加粗、链接等行内格式（逐项条目是纯文本，拆了会丢格式）；
 * empty 没有文字；too-many 超过逐项条数上限；too-long 有段落超过单条字数上限（否则会被截断）。
 * @param {string} html 富文本
 * @returns {{texts?: string[], reason?: string}}
 */
export function splitHtmlToPlainTexts(html) {
  const source = String(html ?? '');
  if (!source.trim()) return { reason: 'empty' };
  if (/<img\b/i.test(source)) return { reason: 'image' };
  if (COMPLEX_TAG.test(source)) return { reason: 'complex' };
  const hasInline = INLINE_TAG.test(source.replace(BLOCK_TAG, ''));
  const texts = source
    .replace(BLOCK_TAG, '\n')
    .split(/\n+/)
    .map(collapse)
    .filter(Boolean);
  if (!texts.length) return { reason: 'empty' };
  if (hasInline) return { reason: 'inline' };
  if (texts.length > MAX_SECTION_ITEMS) return { reason: 'too-many' };
  if (texts.some((text) => text.length > MAX_SECTION_ITEM_TEXT)) return { reason: 'too-long' };
  return { texts };
}

const ICON_LIST_LAYOUT = { mode: 'list', layout: 'split', mediaFirst: true };
/** 由若干行纯文本组成逐项负载；withIcons 时中文主数据按关键词配内置图标（译文不带图标，图标取自主数据）。 */
const listSectionFrom = (texts, withIcons) => ({
  ...ICON_LIST_LAYOUT,
  items: texts.map((text) => {
    const key = withIcons ? matchSectionIcon(text) : null;
    return { icon: key ? { type: 'builtin', key } : null, text };
  }),
});

/**
 * 把一个「不含图片的自由编排」板块转成带图标的逐项输入，并同步切开各语言译文。
 * 原富文本原样保留在 html 字段里（切回自由编排即恢复）；任何一项不满足就整个板块不转：
 * 不是自由编排展示、富文本拆不了（见 splitHtmlToPlainTexts）、没有一段能配出图标、
 * 已存有自己的逐项内容、或任一语言的译文切不开 / 段落数与中文对不上（否则该语言页面会回退成中文或错位）。
 * @param {object|string} raw 中文主数据的板块负载
 * @param {Object<string, object|string>} translations 语言码 → 该语言的板块负载
 * @returns {{source?: object, translated?: Object<string,object>, texts: string[], reason?: string}}
 *   source 为转换后的中文负载；translated 为需要写回的「语言码 → 新板块负载」（只含被切开的语言）
 */
export function convertHtmlSectionToIconList(raw, translations = {}) {
  const display = pickSectionDisplay(raw);
  if (!display || display.mode !== 'html') return { reason: 'not-html' };
  const source = parseSection(raw);
  if (!source) return { reason: 'not-html' };
  if (source.items.some((item) => item && typeof item === 'object' && String(item.text ?? '').trim())) return { reason: 'has-items' };
  const split = splitHtmlToPlainTexts(display.html);
  if (!split.texts) return { reason: split.reason };
  const next = listSectionFrom(split.texts, true);
  if (!next.items.some((item) => item.icon)) return { reason: 'no-icon' };
  const translated = {};
  for (const [lang, payload] of Object.entries(translations || {})) {
    if (payload == null || payload === '') continue;
    const section = parseSection(payload);
    const html = section && typeof section.html === 'string' ? section.html : '';
    if (!html.trim()) {
      // 中文是自由编排而译文已是逐项：数据本身不一致，切开后译文条目会与中文条目错位
      if (section?.items?.some((item) => item && typeof item === 'object' && String(item.text ?? '').trim())) return { reason: `translation:${lang}:has-items` };
      continue;
    }
    const translatedSplit = splitHtmlToPlainTexts(html);
    if (!translatedSplit.texts) return { reason: `translation:${lang}:${translatedSplit.reason}` };
    if (translatedSplit.texts.length !== split.texts.length) return { reason: `translation:${lang}:count` };
    translated[lang] = listSectionFrom(translatedSplit.texts, false);
  }
  return { source: { ...source, ...next }, translated, texts: split.texts };
}

/**
 * 给一行产品里「不含图片的自由编排」板块整体转成带图标的逐项输入：产品当前内容与其已发布快照各自独立处理，
 * 两种形态里都同时转换中文板块与各语言译文；发布历史版本不动。
 * @param {object} row 产品行，需含四个板块列、translations 与 published_payload
 * @returns {{columns: Object<string,string>, snapshot: string|null, converted: Array<{field:string,where:string,texts:string[]}>, skipped: Array<{field:string,where:string,reason:string}>}}
 */
/** 解析 translations（对象或其 JSON 文本）；不是对象时返回空对象。 */
const parseTranslations = (raw) => {
  if (!raw) return {};
  let value = raw;
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { return {}; }
  }
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
};

/** 取各语言下某个板块的译文负载（对象或 JSON 文本），只要非空的。 */
const languageSections = (translations, field) => Object.fromEntries(
  Object.entries(translations)
    .filter(([, fields]) => fields && typeof fields === 'object' && fields[field] != null && fields[field] !== '')
    .map(([lang, fields]) => [lang, fields[field]]),
);

const SILENT_REASONS = new Set(['not-html', 'empty']);

export function convertProductRowHtmlSections(row) {
  const columns = {};
  const snapshot = {};
  const converted = [];
  const skipped = [];
  /**
   * 转换一份产品数据（当前内容或快照）里的四个板块。
   * @returns {{translations: object, translatedChanged: boolean}|null} 有板块被转换时返回更新后的 translations，否则 null
   */
  const convertData = (translationsRaw, getSection, setSection, where) => {
    const translations = parseTranslations(translationsRaw);
    let changed = false;
    let translatedChanged = false;
    for (const field of Object.keys(SECTION_COLUMNS)) {
      const result = convertHtmlSectionToIconList(getSection(field), languageSections(translations, field));
      if (!result.source) {
        if (result.reason && !SILENT_REASONS.has(result.reason)) skipped.push({ field, where, reason: result.reason });
        continue;
      }
      setSection(field, result.source);
      // 只有真的切开了译文才替换该语言对象，其余语言保持原样
      for (const [lang, section] of Object.entries(result.translated)) {
        // translations 内的板块通常是对象（cleanTranslations 已解析），个别可能是 JSON 文本：写回时保持原有类型
        const previous = translations[lang]?.[field];
        translations[lang] = { ...translations[lang], [field]: typeof previous === 'string' ? JSON.stringify(section) : section };
        translatedChanged = true;
      }
      converted.push({ field, where, texts: result.texts });
      changed = true;
    }
    return changed ? { translations, translatedChanged } : null;
  };

  const rowResult = convertData(
    row.translations,
    (field) => row[SECTION_COLUMNS[field]],
    (field, source) => { columns[SECTION_COLUMNS[field]] = JSON.stringify(source); },
    'product',
  );
  if (rowResult?.translatedChanged) columns.translations = JSON.stringify(rowResult.translations);

  let parsed;
  try { parsed = row.published_payload ? JSON.parse(row.published_payload) : null; } catch { parsed = null; }
  const product = parsed?.product;
  if (product && typeof product === 'object') {
    const wasText = (value) => typeof value === 'string';
    const snapshotResult = convertData(
      product.translations,
      (field) => product[field],
      // 快照里的板块可能是对象也可能是 JSON 文本，写回时保持原有类型
      (field, source) => { product[field] = wasText(product[field]) ? JSON.stringify(source) : source; },
      'snapshot',
    );
    if (snapshotResult) {
      product.translations = wasText(product.translations) ? JSON.stringify(snapshotResult.translations) : snapshotResult.translations;
      snapshot.value = JSON.stringify(parsed);
    }
  }
  return { columns, snapshot: snapshot.value ?? null, converted, skipped };
}
