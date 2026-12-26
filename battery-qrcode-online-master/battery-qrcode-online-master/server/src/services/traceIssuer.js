/**
 * 二维码签发：二维码记录 type + trace_value（序列号维度还可带随码字段 meta：批次号、生产日期），
 * 链接指向产品最近一次发布的公开快照（见 publicTrace.readPublicProduct），
 * 因此产品内容重新发布后，已印制的全部二维码自动展示新内容，无需重新生成。
 * 草稿产品也允许提前签发（用于提前印制），发布前扫码会提示「尚未发布」，发布后自动生效。
 */
import { transaction } from '../db.js';
import { domainSettingsByCompanyId } from './customDomains.js';
import { serializeProduct } from './products.js';
import { DIMENSION_LABEL, cleanTraceMeta } from './traceDimension.js';
import { parseJson, randomTraceToken } from '../utils.js';

export const TRACE_TYPES = ['model', 'batch', 'order', 'serial'];
const MAX_VALUES_PER_ENTRY = 50;
const traceUrl = (origin, token) => `${origin}/trace/${token}`;

/** 公开快照优先：草稿产品没有快照时退回当前内容，默认值与 /traces/values、公开页展示保持一致。 */
export function publishedProduct(row) {
  const snapshot = parseJson(row?.published_payload, null);
  return serializeProduct(snapshot?.product ? { ...row, ...snapshot.product } : row);
}

/** 产品三个维度的默认追溯值：优先最近一次发布快照，草稿取当前内容。 */
export function defaultTraceValues(row) {
  const product = publishedProduct(row);
  return {
    model: String(product.model || '').trim(),
    batch: String(product.batchNo || '').trim(),
    order: String(product.customerOrderNo || '').trim(),
    serial: String(product.serialNo || '').trim(),
  };
}

/**
 * 一张二维码的追溯值 + 随码字段：lines 每行 { traceValue, batchNo?, manufacturingDate?, serialNo?, customerOrderNo? }，
 * 所有维度（批次 / 订单 / 序列号）都支持逐行填写、每张码带自己的批次号、生产日期、序列号等随码字段。
 * 行里没有有效追溯值的跳过；随码字段由 cleanTraceMeta 按维度清洗（维度自身的字段不重复存）。
 */
function normalizeLines(lines, type) {
  if (!Array.isArray(lines)) return null;
  const result = [];
  const seen = new Set();
  for (const line of lines) {
    const value = String(line?.traceValue ?? line?.serialNo ?? '').trim();
    if (!value || value.length > 190 || seen.has(value)) continue;
    seen.add(value);
    result.push({ value, meta: cleanTraceMeta(line, type) });
    if (result.length >= MAX_VALUES_PER_ENTRY) break;
  }
  return result.length ? result : [];
}

function normalizeValues(values) {
  const list = Array.isArray(values) ? values : [values];
  const cleaned = [];
  for (const value of list) {
    const text = String(value ?? '').trim();
    if (!text || text.length > 190 || cleaned.includes(text)) continue;
    cleaned.push(text);
    if (cleaned.length >= MAX_VALUES_PER_ENTRY) break;
  }
  return cleaned;
}

/** 草稿也可提前签发：只校验产品存在且未删除，发布快照不是签发前提。 */
async function loadIssuableProduct(runQuery, companyId, productId) {
  const rows = await runQuery(
    'SELECT * FROM products WHERE id=? AND company_id=? AND deleted_at IS NULL',
    [productId, companyId]);
  return rows[0] || null;
}

/**
 * 批量签发（幂等）：同一产品已存在相同维度值则跳过，不产生重复二维码。
 * @param entries [{ productId, type, traceValues: string[] }]
 */
export async function issueTracesWithQuery(runQuery, { companyId, userId, entries = [] }) {
  const created = [];
  const skipped = [];
  // 链接域名随企业：已验证企业域名的企业，新签发的二维码用企业域名（见 customDomains.js）
  const origin = (await domainSettingsByCompanyId(runQuery, companyId)).traceOrigin;
  for (const entry of entries) {
    const productId = Number(entry?.productId);
    const type = TRACE_TYPES.includes(entry?.type) ? entry.type : null;
    if (!Number.isSafeInteger(productId) || productId <= 0 || !type) continue;
    const row = await loadIssuableProduct(runQuery, companyId, productId);
    if (!row) { skipped.push({ productId, type, reason: '产品不存在' }); continue; }
    // 型号维度固定取产品型号，避免手输型号与公开档案不一致；也可带自己的随码字段（批次号、生产日期、序列号）
    // 其它维度支持 lines（每行带自己的批次号、生产日期、序列号等随码字段），否则是普通追溯值列表
    const items = type === 'model'
      ? [{ value: defaultTraceValues(row).model, meta: cleanTraceMeta(entry.lines?.[0], 'model') }]
      : (normalizeLines(entry.lines, type) ?? normalizeValues(entry.traceValues).map((value) => ({ value, meta: null })));
    for (const { value: traceValue, meta } of items) {
      if (!traceValue) { skipped.push({ productId, type, reason: `${DIMENSION_LABEL[type]}为空` }); continue; }
      const existing = await runQuery(
        'SELECT id,token FROM traces WHERE product_id=? AND type=? AND trace_value=? AND deleted_at IS NULL LIMIT 1',
        [productId, type, traceValue]);
      if (existing.length) {
        skipped.push({ productId, type, traceValue, reason: '已存在', id: existing[0].id, url: traceUrl(origin, existing[0].token) });
        continue;
      }
      const token = randomTraceToken();
      const result = await runQuery(
        'INSERT INTO traces(company_id,product_id,type,trace_value,meta,token,created_by) VALUES(?,?,?,?,?,?,?)',
        [companyId, productId, type, traceValue, meta, token, userId]);
      created.push({ id: result.insertId, productId, type, traceValue, token, url: traceUrl(origin, token) });
    }
  }
  return { created, skipped };
}

/**
 * 一键补齐：按产品的型号 / 批次号 / 客户单号补上缺失维度的二维码，草稿产品也可提前补齐。
 * 某维度已有任意二维码时不再追加默认值，避免用户维护多批次后又被塞回默认批次。
 */
export async function ensureTracesWithQuery(runQuery, {
  companyId, userId, productIds = [], types = TRACE_TYPES, onlyEmptyProducts = false,
}) {
  const ids = [...new Set(productIds.map(Number))]
    .filter((id) => Number.isSafeInteger(id) && id > 0).slice(0, 100);
  const entries = [];
  const skipped = [];
  for (const productId of ids) {
    const row = await loadIssuableProduct(runQuery, companyId, productId);
    if (!row) { skipped.push({ productId, reason: '产品不存在' }); continue; }
    const existing = await runQuery('SELECT type FROM traces WHERE product_id=? AND deleted_at IS NULL', [productId]);
    const hasType = new Set(existing.map((item) => item.type));
    // 首次发布场景：产品已有任意二维码就说明此前发布过，不再自动生成型号码
    if (onlyEmptyProducts && hasType.size) { skipped.push({ productId, reason: '已有二维码' }); continue; }
    const defaults = defaultTraceValues(row);
    for (const type of types) {
      if (!TRACE_TYPES.includes(type) || hasType.has(type) || !defaults[type]) continue;
      entries.push({ productId, type, traceValues: [defaults[type]] });
    }
  }
  const result = await issueTracesWithQuery(runQuery, { companyId, userId, entries });
  return { created: result.created, skipped: [...skipped, ...result.skipped] };
}

/** 发布事务内调用：首次发布且尚无任何二维码时，自动按产品型号生成一张。 */
export function ensureFirstPublishTraces(runQuery, { companyId, productId, userId, enabled = true }) {
  if (!enabled) return Promise.resolve({ created: [], skipped: [] });
  return ensureTracesWithQuery(runQuery, {
    companyId, userId, productIds: [productId], types: ['model'], onlyEmptyProducts: true,
  });
}

export function issueTraces(input) {
  return transaction((tx) => issueTracesWithQuery(tx.query, input));
}

export function ensureTraces(input) {
  return transaction((tx) => ensureTracesWithQuery(tx.query, input));
}
