// 板块内容统一数据模型：所有内容型板块（信息总览 / 碳足迹说明 / 环境影响 /
// 安全警告 / 废旧电池管理 / 合规声明）都支持三种输入模式——
//   { mode: 'list', items: [{ icon: {url}|{type:'builtin',key}|null, text }] }  逐项输入（一行一条，可配图标，支持 emoji）
//   { mode: 'html', html: '<p>…</p>' }                     自由编排（富文本，可图文混排）
//   { mode: 'carousel', images: [url], texts: [文案] }     轮播图 + 文案（图片组与文案组相互独立）
// 三套内容同时保存在同一条负载里（items / html / images+texts 各存各的），mode 只记录用户
// 当前选择的模式；公开页按 mode 展示，mode 指向的内容为空时自动回退到其它有内容的，
// 因此来回切换模式不会丢内容。
// 入参只接受负载对象或其 JSON 文本，其他格式一律视为 null。

export const SECTION_FIELDS = [
  'carbonFootprintNote', 'environmentalImpact', 'safetyWarnings', 'wasteManagement', 'complianceStatement',
  'overview',
];

export const sectionFieldSet = new Set(SECTION_FIELDS);
/**
 * 逐项输入支持的内置图标 key（与 client/iconLibrary.js 的 ICON_GROUPS 对齐）。
 * 内置图标以 {type:'builtin',key} 存库：合规符号直接渲染七牛上的图片（shared/iconAssets.js），旧版图标渲染矢量/文字。
 */
export const SECTION_BUILTIN_ICONS = [
  'factory', 'hazard', 'materials', 'extinguisher',
  'ce', 'ukca', 'rohs', 'cb', 'reach', 'ul', 'un383', 'iec62133', 'kc', 'pse',
  // 没有官方统一图稿的认证与标准：自绘黑色实心图标
  'eu-battery', 'gb', 'msds',
  'ilac-mra', 'cnas', 'ma', 'iso', 'fcc', 'ccc', 'saa', 'sgs', 'cpc', 'bluetooth', 'gs', 'en71',
  'ce-color', 'cb-color', 'reach-color', 'ul-color', 'un383-color', 'rohs-color', 'weee-color',
  'weee', 'contains-lead', 'keep-out-of-reach', 'separate-collection', 'separate-collection-bar', 'battery-collection',
  'no-fire', 'recycle', 'warning', 'caution', 'extinguisher',
  // 旧版图标：不再提供选择，存量数据仍可保存与渲染
  'ce-box', 'ce-circle', 'rohs-leaf', 'lead-free',
  'recycle-resin', 'recycle-arrows', 'recycle-globe', 'recycle-bin',
  'no-general-waste', 'no-waste-bin', 'no-bin-prohibited', 'no-recycle-bin', 'no-wheeled-bin',
  'no-littering', 'no-bin-open', 'no-dumping', 'heavy-metal', 'no-fire-double',
  'fire-heat-warning', 'no-open-flame', 'no-disassemble', 'no-crush', 'keep-dry',
  'this-way-up', 'electrical',
  // 电池行业通用符号（自绘线稿）
  'keep-cool', 'no-sun', 'no-water', 'no-drop', 'no-charge', 'use-specified-charger', 'no-short', 'no-metal-contact', 'no-mix-metal',
  'observe-polarity', 'read-manual', 'battery-recycle',
];
const builtinIconSet = new Set(SECTION_BUILTIN_ICONS);
export const MAX_SECTION_ITEMS = 10;
// 单条文字上限同时约束译文：中文很紧凑，德语等语种译文约为中文的 5 倍，500 会把长条目的译文截断
export const MAX_SECTION_ITEM_TEXT = 1000;
export const MAX_SECTION_IMAGES = 3;
export const MAX_SECTION_TEXTS = 10;

const sectionKeys = new Set(SECTION_FIELDS);
export const isSectionField = (key) => sectionKeys.has(key);

const safeUrl = (url) => {
  const value = String(url || '').trim();
  if (!value) return null;
  if (!/^https?:\/\//i.test(value) && !value.startsWith('/')) return null;
  if (value.length > 500) return null;
  return value;
};

/** 逐项图标：内置矢量 {type:'builtin',key} 或图片 URL {url}；非法 key / 地址一律丢弃。 */
function normalizeItemIcon(icon) {
  if (!icon || typeof icon !== 'object') {
    const url = safeUrl(icon);
    return url ? { url } : null;
  }
  if (icon.type === 'builtin') {
    const key = String(icon.key || '').trim();
    return builtinIconSet.has(key) ? { type: 'builtin', key } : null;
  }
  const url = safeUrl(icon.url);
  return url ? { url, ...(icon.name ? { name: String(icon.name).slice(0, 100) } : {}) } : null;
}

function normalizeItem(item) {
  if (item == null) return null;
  if (typeof item === 'string') {
    const text = item.trim();
    return text ? { icon: null, text: text.slice(0, MAX_SECTION_ITEM_TEXT) } : null;
  }
  if (typeof item !== 'object') return null;
  const text = String(item.text ?? '').trim().slice(0, MAX_SECTION_ITEM_TEXT);
  if (!text) return null;
  return { icon: normalizeItemIcon(item.icon), text };
}

function normalizeImage(url) {
  return safeUrl(url);
}

function normalizeText(text) {
  const value = String(text ?? '').trim().slice(0, MAX_SECTION_ITEM_TEXT);
  return value || null;
}

/** 富文本是否有可展示内容：可能只有图片（图文混排）。 */
export function htmlHasContent(html) {
  const text = String(html || '');
  if (!text.trim()) return false;
  if (/<img[\s>]/i.test(text)) return true;
  return text.replace(/<[^>]*>/g, ' ').replace(/&(?:nbsp|#160);/gi, ' ').trim().length > 0;
}

/** 解析板块负载：接受负载对象或其 JSON 文本，统一为 {mode,items,html}。 */
export function normalizeSectionContent(value) {
  if (value == null || value === '') return null;
  let raw = value;
  if (typeof raw === 'string') {
    if (!raw.trim()) return null;
    try { raw = JSON.parse(raw); } catch { return null; }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const source = Array.isArray(raw.items) ? raw.items : [];
  const items = source.map(normalizeItem).filter(Boolean).slice(0, MAX_SECTION_ITEMS);
  const html = typeof raw.html === 'string' ? raw.html : '';
  // 轮播：图片组与文案组相互独立；兼容早期 { carousel: [{ image, text }] } 结构
  const images = [];
  const texts = [];
  for (const url of Array.isArray(raw.images) ? raw.images : []) {
    const image = normalizeImage(url);
    if (image && !images.includes(image)) images.push(image);
  }
  for (const text of Array.isArray(raw.texts) ? raw.texts : []) {
    const value = normalizeText(text);
    if (value && !texts.includes(value)) texts.push(value);
  }
  for (const slide of Array.isArray(raw.carousel) ? raw.carousel : []) {
    if (!slide || typeof slide !== 'object') continue;
    const image = normalizeImage(slide.image?.url ?? slide.image ?? slide.src);
    if (image && !images.includes(image)) images.push(image);
    const text = normalizeText(slide.text);
    if (text && !texts.includes(text)) texts.push(text);
  }
  const imageList = images.slice(0, MAX_SECTION_IMAGES);
  const textList = texts.slice(0, MAX_SECTION_TEXTS);
  // mode 缺省时按已有内容推断，保证存量数据与手写负载也能正确展示
  const mode = raw.mode === 'html' ? 'html'
    : raw.mode === 'carousel' ? 'carousel'
      : raw.mode === 'list' ? 'list'
        : (htmlHasContent(html) ? 'html' : imageList.length || textList.length ? 'carousel' : items.length ? 'list' : 'html');
  if (!items.length && !imageList.length && !textList.length && !htmlHasContent(html)) return null;
  // 布局字段仅在显式设置时携带；缺省时渲染端按模式取默认（逐项=左右、轮播=上下），
  // 保证存量公开页版式不变。
  const layout = raw.layout === 'split' || raw.layout === 'stacked' ? raw.layout : undefined;
  const mediaFirst = typeof raw.mediaFirst === 'boolean' ? raw.mediaFirst : undefined;
  return {
    mode, items, html, images: imageList, texts: textList,
    ...(layout ? { layout } : {}),
    ...(mediaFirst !== undefined ? { mediaFirst } : {}),
  };
}

/**
 * 按 mode 选出实际展示的内容：mode 指向的内容为空时回退到另一套有内容的，
 * 避免切换模式后公开页出现空白。
 */
export function pickSectionDisplay(value) {
  const payload = normalizeSectionContent(value);
  if (!payload) return null;
  const hasCarousel = payload.images.length > 0 || payload.texts.length > 0;
  const build = (mode) => ({ mode, html: payload.html, items: payload.items, images: payload.images, texts: payload.texts, layout: payload.layout, mediaFirst: payload.mediaFirst });
  if (payload.mode === 'html') {
    if (htmlHasContent(payload.html)) return build('html');
    if (payload.items.length) return build('list');
    if (hasCarousel) return build('carousel');
    return null;
  }
  if (payload.mode === 'carousel') {
    if (hasCarousel) return build('carousel');
    if (payload.items.length) return build('list');
    if (htmlHasContent(payload.html)) return build('html');
    return null;
  }
  if (payload.items.length) return build('list');
  if (hasCarousel) return build('carousel');
  if (htmlHasContent(payload.html)) return build('html');
  return null;
}

/** 板块是否有可展示内容。 */
export function sectionHasContent(value) {
  return pickSectionDisplay(value) != null;
}

/**
 * 翻译适配：把板块负载转换成可翻译结构（html → 字符串，list / carousel → 字符串数组）。
 * 不包含 mode：模式属于结构信息，不参与翻译。
 */
export function sectionToTranslatable(value) {
  const payload = normalizeSectionContent(value);
  if (!payload) return null;
  return {
    html: htmlHasContent(payload.html) ? payload.html : null,
    items: payload.items.length ? payload.items.map((item) => item.text) : null,
    texts: payload.texts.length ? payload.texts : null,
  };
}

/**
 * 翻译结果还原：html 重新清洗，list / carousel 按位置回填文本并保留图标与图片；
 * 三套内容都保留，mode 沿用原文（决定公开页展示哪一套）。翻译为空时回退原文，避免丢内容。
 */
export function rebuildSectionFromTranslation(source, translated, cleanHtml) {
  const payload = normalizeSectionContent(source);
  if (!payload) return null;
  const rawHtml = typeof translated?.html === 'string' ? translated.html : '';
  // 译文清洗通过则用译文；译文含不安全标签被清洗为空则丢弃该段；未翻译/翻译失败回退原文
  const cleanedHtml = cleanHtml(rawHtml);
  const html = cleanedHtml ?? (rawHtml.trim() ? '' : payload.html);
  const texts = Array.isArray(translated?.items) ? translated.items : [];
  const items = payload.items
    .map((item, index) => ({ icon: item.icon, text: String(texts[index] ?? '').trim() || item.text }))
    .filter((item) => item.text);
  const translatedTexts = Array.isArray(translated?.texts) ? translated.texts : [];
  const carouselTexts = payload.texts
    .map((text, index) => String(translatedTexts[index] ?? '').trim() || text)
    .filter(Boolean);
  const result = { mode: payload.mode, items, html: html || '', images: payload.images, texts: carouselTexts, layout: payload.layout, mediaFirst: payload.mediaFirst };
  return (items.length || carouselTexts.length || result.images.length || htmlHasContent(result.html)) ? result : null;
}

const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
const hasCjk = (text) => typeof text === 'string' && CJK_RE.test(text);

/**
 * 板块译文中仍未译出的子结构（'html' / 'items' / 'texts'）。
 * 翻译失败或译文缺失时 rebuildSectionFromTranslation 会回退中文原文，整个板块因此「非空」，
 * 仅按字段是否为空判断会把它当成已翻译，之后永远不会重翻。
 * 判定：中文源的该部分含中文，而译文中对应部分缺失或仍含中文。
 *
 * 只看公开页实际展示的那一套内容（mode 指向的内容，为空时回退到其它有内容的，见 pickSectionDisplay）：
 * 板块三套内容各存各的，未展示的备用内容（如逐项模式下的备用富文本）可以不译，
 * 否则预置的逐项板块会因为备用富文本是中文而永远显示「部分未译出」；企业切到该模式保存时会按改动重翻。
 */
export function untranslatedSectionParts(source, translated) {
  const src = sectionToTranslatable(source);
  if (!src) return [];
  const dst = sectionToTranslatable(translated) || {};
  const parts = [];
  const pending = (text, output) => hasCjk(text) && (!String(output ?? '').trim() || hasCjk(output));
  const display = pickSectionDisplay(source)?.mode;
  if (display === 'html' && pending(src.html, dst.html)) parts.push('html');
  if (display === 'list' && src.items?.some((text, index) => pending(text, dst.items?.[index]))) parts.push('items');
  if (display === 'carousel' && src.texts?.some((text, index) => pending(text, dst.texts?.[index]))) parts.push('texts');
  return parts;
}
