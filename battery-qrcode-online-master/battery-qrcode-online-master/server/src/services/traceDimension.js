/**
 * 二维码生成维度（批次 / 型号 / 客户订单 / 序列号）与产品主数据的解耦。
 *
 * 背景：同一产品会有多个生产批次、也会供给不同客户，批次号与订单号本质上是
 * 「这一张二维码」的属性，而不是产品档案的唯一属性。产品信息里的批次号 / 订单号
 * 只作为默认值存在，生成二维码时允许直接使用新值，无需来回修改产品信息。
 * 序列号维度更进一步：一张码一个序列号，随码还可以带批次号、生产日期等字段
 * （traces.meta），公开页用二维码自己保存的值覆盖产品档案的对应字段。
 *
 * 型号是例外：它是产品身份字段，签发时固定取当时型号且不允许手输（见 traceIssuer.js）。
 * 二维码链接指向产品最近一次发布的公开快照，型号修改并重新发布后，已印制的二维码
 * 也应展示新型号，因此不能用签发时写死的 trace_value 反向覆盖公开档案。
 */

/** 需要用二维码维度值覆盖的公开档案字段；型号不参与覆盖。 */
export const DIMENSION_FIELD = { batch: 'batchNo', order: 'customerOrderNo', serial: 'serialNo' };

/** 维度中文名（用于报错与提示）。 */
export const DIMENSION_LABEL = { batch: '生产批次号', model: '产品型号', order: '客户订单号', serial: '序列号' };

/**
 * 随码字段（traces.meta）：这些字段随二维码保存，公开页覆盖产品档案里的共享值。
 * 维度自身的字段（如序列号码的序列号）由 trace_value 覆盖，不重复存进 meta。
 */
export const TRACE_META_KEYS = Object.freeze(['batchNo', 'customerOrderNo', 'manufacturingDate', 'serialNo']);

/** 清洗随码字段：只保留允许的键，去掉空值与维度自身的字段；没有有效内容时返回 null。 */
export function cleanTraceMeta(value, type) {
  if (value == null || value === '') return null;
  let source = value;
  if (typeof source === 'string') {
    try { source = JSON.parse(source); } catch { return null; }
  }
  if (!source || typeof source !== 'object' || Array.isArray(source)) return null;
  const ownField = DIMENSION_FIELD[type];
  const result = {};
  for (const key of TRACE_META_KEYS) {
    if (key === ownField) continue;
    const text = String(source[key] ?? '').trim();
    if (text) result[key] = text.slice(0, 190);
  }
  return Object.keys(result).length ? JSON.stringify(result) : null;
}

const parseMeta = (meta) => {
  if (!meta) return null;
  if (typeof meta === 'object') return meta;
  try { return JSON.parse(meta); } catch { return null; }
};

/**
 * 用一个值覆盖公开档案的某个字段；覆盖值没有对应的译文，同时清掉快照翻译里的同名字段，
 * 避免被旧翻译覆盖（例如产品默认制造日期是说明文字、这张码自带具体日期时，公开页显示这张码的日期）。
 */
function applyField(product, field, value) {
  const text = String(value || '').trim();
  if (!product || !field || !text) return product;
  // 与产品档案里的值相同：不算覆盖，保留该字段可能存在的说明文字译文
  if (text === String(product[field] ?? '').trim()) return product;
  const next = { ...product, [field]: text };
  if (product.translations && typeof product.translations === 'object') {
    const translations = {};
    for (const [lang, fields] of Object.entries(product.translations)) {
      if (!fields || typeof fields !== 'object') { translations[lang] = fields; continue; }
      const { [field]: ignored, ...rest } = fields;
      translations[lang] = rest;
    }
    next.translations = translations;
  }
  return next;
}

/**
 * 按二维码维度覆盖公开档案中的对应字段（批次号 / 客户订单号 / 序列号），
 * 再用随码字段（生产日期等）覆盖产品档案的共享值。
 * 例如序列号二维码的公开页应展示这张码自己的序列号、批次号和生产日期。
 * 型号二维码不覆盖：公开页始终展示最近一次发布快照里的型号。
 */
export function applyTraceDimension(product, type, value, meta = null) {
  let next = product;
  const overrides = parseMeta(meta);
  for (const key of TRACE_META_KEYS) next = applyField(next, key, overrides?.[key]);
  return applyField(next, DIMENSION_FIELD[type], value);
}

/**
 * 合并某产品某维度的候选追溯值：产品信息默认值在前，历史二维码使用过的值随后（去重、保持传入顺序）。
 * @param {string} defaultValue 产品信息里的默认批次号 / 订单号 / 型号 / 序列号
 * @param {Array<string|{traceValue?:string,trace_value?:string}>} rows 历史二维码记录
 */
export function mergeTraceValues(defaultValue, rows = []) {
  const values = [];
  const push = (value) => {
    const text = String(value ?? '').trim();
    if (text && !values.includes(text)) values.push(text);
  };
  push(defaultValue);
  for (const row of rows) push(typeof row === 'string' ? row : row?.traceValue ?? row?.trace_value);
  return values;
}
