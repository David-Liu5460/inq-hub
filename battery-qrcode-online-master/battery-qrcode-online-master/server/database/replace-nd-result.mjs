/**
 * 把华昊 3 家公司产品「有害物质检测结果」里的 N.D / N.D. 字面替换为 Not detected。
 * 同步范围：主表 hazardous_substances、translations（各语言）、translated_source、
 * published_payload（含其 product.translations）、当前发布版本 product_versions。
 * 只改 result 字段的精确字面值，不动 name / formula / 其它内容；幂等。
 *
 * 用法：
 *   node server/database/replace-nd-result.mjs            # 只读预览
 *   node server/database/replace-nd-result.mjs --apply    # 执行
 */
import mysql from 'mysql2/promise';

export const COMPANY_IDS = [7, 10, 29];
export const TARGET = 'Not detected';
const ND_VALUES = new Set(['N.D', 'N.D.']);

const J = (s) => { try { return typeof s === 'string' ? JSON.parse(s) : s; } catch { return null; } };
const isND = (v) => ND_VALUES.has(String(v ?? '').trim());

/** 替换单个有害物质数组里的 result；返回新数组与改动条数（不修改原数组）。 */
export function replaceNDInHazardous(list) {
  if (!Array.isArray(list)) return { list, count: 0 };
  let count = 0;
  const next = list.map((item) => {
    if (item && typeof item === 'object' && isND(item.result)) {
      count += 1;
      return { ...item, result: TARGET };
    }
    return item;
  });
  return { list: count ? next : list, count };
}

/** 替换 translations（语言 -> 字段对象）里各语言的 hazardousSubstances。 */
export function replaceNDInTranslations(translations) {
  if (!translations || typeof translations !== 'object' || Array.isArray(translations)) return { translations, count: 0 };
  let count = 0;
  let changed = false;
  const next = {};
  for (const [lang, fields] of Object.entries(translations)) {
    if (fields && typeof fields === 'object' && !Array.isArray(fields) && Array.isArray(fields.hazardousSubstances)) {
      const r = replaceNDInHazardous(fields.hazardousSubstances);
      count += r.count;
      if (r.count) { next[lang] = { ...fields, hazardousSubstances: r.list }; changed = true; continue; }
    }
    next[lang] = fields;
  }
  return { translations: changed ? next : translations, count };
}

/** 同步替换一份 payload（products.published_payload / product_versions.payload）里的有害物质。 */
export function replaceNDInPayload(payload) {
  if (!payload || typeof payload !== 'object') return { payload, count: 0 };
  let count = 0;
  const product = payload.product && typeof payload.product === 'object' ? payload.product : null;
  let nextProduct = product;
  if (product) {
    const h = replaceNDInHazardous(product.hazardousSubstances);
    count += h.count;
    const t = replaceNDInTranslations(product.translations);
    count += t.count;
    if (h.count || t.count) {
      nextProduct = { ...product };
      if (h.count) nextProduct.hazardousSubstances = h.list;
      if (t.count) nextProduct.translations = t.translations;
    }
  }
  // 兼容历史上 payload 顶层直接放字段的情况
  const topH = product ? { list: payload.hazardousSubstances, count: 0 } : replaceNDInHazardous(payload.hazardousSubstances);
  count += topH.count;
  const topT = product ? { translations: payload.translations, count: 0 } : replaceNDInTranslations(payload.translations);
  count += topT.count;
  if (!count) return { payload, count: 0 };
  return {
    payload: {
      ...payload,
      ...(product ? { product: nextProduct } : {}),
      ...(topH.count ? { hazardousSubstances: topH.list } : {}),
      ...(topT.count ? { translations: topT.translations } : {}),
    },
    count,
  };
}

export async function run({ apply = false, dbConfig } = {}) {
  const conn = await mysql.createConnection(dbConfig || {
    host: process.env.DB_HOST || '127.0.0.1', port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'battery_qrcode',
  });
  try {
    const [rows] = await conn.query(
      `SELECT id,model,published_version_no,CAST(hazardous_substances AS CHAR) AS hs,CAST(translations AS CHAR) AS tr,
        CAST(translated_source AS CHAR) AS ts,CAST(published_payload AS CHAR) AS pp
       FROM products WHERE company_id IN (?,?,?) AND deleted_at IS NULL ORDER BY id`, COMPANY_IDS);
    let total = 0;
    const reports = [];
    for (const row of rows) {
      const hs = J(row.hs), tr = J(row.tr), ts = J(row.ts), pp = J(row.pp);
      const rHs = replaceNDInHazardous(hs);
      const rTr = replaceNDInTranslations(tr);
      const rTs = replaceNDInPayload({ hazardousSubstances: ts?.hazardousSubstances, translations: ts?.translations });
      const rPp = replaceNDInPayload(pp);
      const count = rHs.count + rTr.count + rTs.count + rPp.count;
      if (!count) continue;
      total += count;
      reports.push({ id: row.id, model: row.model, count, main: rHs.count, tr: rTr.count, ts: rTs.count, pp: rPp.count });
      if (apply) {
        const sets = [];
        const params = [];
        if (rHs.count) { sets.push('hazardous_substances=?'); params.push(JSON.stringify(rHs.list)); }
        if (rTr.count) { sets.push('translations=?'); params.push(JSON.stringify(rTr.translations)); }
        if (rTs.count) {
          const tsNext = { ...(ts || {}) };
          if (rTs.payload.hazardousSubstances !== undefined) tsNext.hazardousSubstances = rTs.payload.hazardousSubstances;
          if (rTs.payload.translations !== undefined) tsNext.translations = rTs.payload.translations;
          sets.push('translated_source=?'); params.push(JSON.stringify(tsNext));
        }
        if (rPp.count) { sets.push('published_payload=?'); params.push(JSON.stringify(rPp.payload)); }
        if (sets.length) await conn.query(`UPDATE products SET ${sets.join(',')} WHERE id=?`, [...params, row.id]);
        if (row.published_version_no) {
          const [vers] = await conn.query(
            'SELECT id,CAST(payload AS CHAR) AS payload FROM product_versions WHERE product_id=? AND version_no=?',
            [row.id, row.published_version_no]);
          for (const v of vers) {
            const rV = replaceNDInPayload(J(v.payload));
            if (rV.count) await conn.query('UPDATE product_versions SET payload=? WHERE id=?', [JSON.stringify(rV.payload), v.id]);
          }
        }
      }
    }
    return { total, products: reports };
  } finally { await conn.end(); }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const apply = process.argv.includes('--apply');
  const result = await run({ apply });
  console.log(`${apply ? '已执行' : '预览'}：${result.products.length} 个产品，共 ${result.total} 处 N.D → ${TARGET}`);
  for (const r of result.products) {
    console.log(`  ${r.id} ${r.model}: 主表${r.main} 译文${r.tr} 翻译源${r.ts} 发布快照${r.pp}`);
  }
}
