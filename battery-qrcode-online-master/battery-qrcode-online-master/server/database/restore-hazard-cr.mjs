/**
 * 一次性数据恢复：给产品 29（1260110-10000mAh）补回被「版本回退」清掉的
 * 六价铬「Cr⁶⁺ 在限值内」有害物质项（中文 + 25 种语言译文，取自模板产品 181），
 * 并同步翻译源、发布快照、当前发布版本。已补好的铅/镉/汞三项与其它字段不动。
 *
 * 用法：
 *   node server/database/restore-hazard-cr.mjs            # 预览，不写库
 *   node server/database/restore-hazard-cr.mjs --apply    # 执行
 *
 * 幂等：已含 Cr⁶⁺ 项则跳过，重复执行无副作用。
 */
import { pathToFileURL } from 'node:url';
import mysql from 'mysql2/promise';
import { config } from '../src/config.js';

const TARGET_ID = 29;
const TEMPLATE_ID = 181;
const CR_FORMULA = 'Cr⁶⁺';

const parseJson = (raw) => {
  try { return typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return null; }
};
const hasCr = (list) => (Array.isArray(list) ? list : []).some((it) => it?.formula === CR_FORMULA);

/** 给一份有害物质数组补上六价铬（放最前，与同类产品顺序一致）。 */
function mergeCr(list, zhItem) {
  const arr = Array.isArray(list) ? list : [];
  if (hasCr(arr)) return { list, changed: false };
  return { list: [zhItem, ...arr], changed: true };
}

/** 给译文字典的每种语言补上对应语言的六价铬项。 */
function patchTranslations(translations, crByLang) {
  if (!translations || typeof translations !== 'object' || Array.isArray(translations)) {
    return { value: translations, changed: false };
  }
  const next = { ...translations };
  let changed = false;
  for (const lang of Object.keys(next)) {
    const entry = next[lang];
    if (!entry || typeof entry !== 'object') continue;
    const item = crByLang[lang];
    if (!item) continue;
    const res = mergeCr(entry.hazardousSubstances, item);
    if (res.changed) { changed = true; next[lang] = { ...entry, hazardousSubstances: res.list }; }
  }
  return { value: changed ? next : translations, changed };
}

function patchProductObject(product, zhItem, crByLang) {
  if (!product || typeof product !== 'object') return { value: product, changed: false };
  const next = { ...product };
  let changed = false;
  const main = mergeCr(next.hazardousSubstances, zhItem);
  if (main.changed) { changed = true; next.hazardousSubstances = main.list; }
  const tr = patchTranslations(next.translations, crByLang);
  if (tr.changed) { changed = true; next.translations = tr.value; }
  return { value: changed ? next : product, changed };
}

function patchPayload(raw, zhItem, crByLang) {
  if (raw == null || raw === '') return { value: raw, changed: false };
  let obj;
  try { obj = JSON.parse(raw); } catch { return { value: raw, changed: false }; }
  const res = patchProductObject(obj.product, zhItem, crByLang);
  if (!res.changed) return { value: raw, changed: false };
  return { value: JSON.stringify({ ...obj, product: res.value }), changed: true };
}

async function main() {
  const apply = process.argv.includes('--apply');
  const conn = await mysql.createConnection(config.db);
  try {
    // 从模板产品提取六价铬中文项与各语言译文
    const [tplRows] = await conn.query(
      'SELECT CAST(hazardous_substances AS CHAR) AS hs, CAST(translations AS CHAR) AS tr FROM products WHERE id=?', [TEMPLATE_ID]);
    const tplHs = parseJson(tplRows[0].hs) || [];
    const zhItem = tplHs.find((it) => it?.formula === CR_FORMULA);
    if (!zhItem) throw new Error(`模板产品 ${TEMPLATE_ID} 缺少 ${CR_FORMULA}`);
    const tplTr = parseJson(tplRows[0].tr) || {};
    const crByLang = {};
    for (const [lang, entry] of Object.entries(tplTr)) {
      const item = (entry?.hazardousSubstances || []).find((it) => it?.formula === CR_FORMULA);
      if (item) crByLang[lang] = item;
    }
    console.log(`六价铬模板: ${JSON.stringify(zhItem)}；译文语言数=${Object.keys(crByLang).length}`);
    console.log(apply ? '\n开始恢复...' : '\n[预览模式] 未写库；确认后加 --apply 执行。');

    const [rows] = await conn.query(
      `SELECT id,company_id,model,published_version_no,
        CAST(hazardous_substances AS CHAR) AS hs,
        CAST(translations AS CHAR) AS tr,
        CAST(translated_source AS CHAR) AS ts,
        CAST(published_payload AS CHAR) AS pp
       FROM products WHERE id=? AND deleted_at IS NULL`, [TARGET_ID]);
    if (!rows.length) throw new Error(`目标产品 ${TARGET_ID} 不存在`);
    const row = rows[0];
    const assignments = ['updated_at=updated_at'];
    const params = [];
    let touched = false;

    const hs = mergeCr(parseJson(row.hs), zhItem);
    if (hs.changed) { assignments.push('hazardous_substances=?'); params.push(JSON.stringify(hs.list)); touched = true; }

    const tr = patchTranslations(parseJson(row.tr), crByLang);
    if (tr.changed) { assignments.push('translations=?'); params.push(JSON.stringify(tr.value)); touched = true; }

    const tsRaw = parseJson(row.ts);
    if (tsRaw && typeof tsRaw === 'object') {
      const ts = mergeCr(tsRaw.hazardousSubstances, zhItem);
      if (ts.changed) {
        assignments.push('translated_source=?');
        params.push(JSON.stringify({ ...tsRaw, hazardousSubstances: ts.list }));
        touched = true;
      }
    }

    const pp = patchPayload(row.pp, zhItem, crByLang);
    if (pp.changed) { assignments.push('published_payload=?'); params.push(pp.value); touched = true; }

    if (touched) {
      console.log(`  ${row.id} C${row.company_id} ${row.model}：主表=${hs.changed} 译文=${tr.changed} 发布快照=${pp.changed}`);
      if (apply) {
        params.push(row.id, row.company_id);
        await conn.query(`UPDATE products SET ${assignments.join(',')} WHERE id=? AND company_id=?`, params);
      }
    } else {
      console.log(`  ${row.id} ${row.model}：已含六价铬，无需改动`);
    }

    let versionChanged = false;
    if (row.published_version_no) {
      const [versions] = await conn.query(
        'SELECT id,CAST(payload AS CHAR) AS payload FROM product_versions WHERE product_id=? AND company_id=? AND version_no=?',
        [row.id, row.company_id, row.published_version_no]);
      if (versions.length) {
        const vp = patchPayload(versions[0].payload, zhItem, crByLang);
        if (vp.changed) {
          versionChanged = true;
          if (apply) await conn.query('UPDATE product_versions SET payload=? WHERE id=?', [vp.value, versions[0].id]);
        }
      }
    }
    console.log(apply
      ? `完成：主表/译文/翻译源/发布快照已同步=${touched}，当前发布版本同步=${versionChanged}。`
      : `[预览模式] 需恢复：主表/译文/翻译源/发布快照=${touched}，当前发布版本=${versionChanged}。`);
  } finally {
    await conn.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
