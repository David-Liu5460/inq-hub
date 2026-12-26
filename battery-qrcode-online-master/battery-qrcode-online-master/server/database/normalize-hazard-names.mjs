/**
 * 一次性数据纠偏：把产品 80（104050-2500mAh）、349（1260110-10000mAh 甘纳）里
 * 名称/结果/化学式有误的 Pb/Cd/Hg 项（如「铝」「锅」「N.D」「Pb」），
 * 按基准产品 82（103450-2000mAh）的对应各项规范化，并同步 25 种语言译文、
 * 发布快照、当前发布版本与翻译源。六价铬等非 Pb/Cd/Hg 项原样保留。
 *
 * 用法：
 *   node server/database/normalize-hazard-names.mjs            # 预览，不写库
 *   node server/database/normalize-hazard-names.mjs --apply    # 执行
 *
 * 幂等：已与基准一致的项不会被改动；重复执行无副作用。
 */
import { pathToFileURL } from 'node:url';
import mysql from 'mysql2/promise';
import { config } from '../src/config.js';
import { elementOf, buildTemplate } from './fill-hazard-from-reference.mjs';

const TARGET_IDS = [80, 349];

const parseJson = (raw) => {
  try { return typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return null; }
};

/** 把数组里属于 Pb/Cd/Hg 的项替换为对应基准项，其余项（如六价铬）原样保留。 */
export function normalizeList(list, templateForLang) {
  if (!Array.isArray(list)) return { list, changed: false };
  let changed = false;
  const next = list.map((item) => {
    const el = elementOf(item);
    const replacement = el ? templateForLang[el] : null;
    if (!replacement) return item;
    if (item.name === replacement.name && item.result === replacement.result && item.formula === replacement.formula) {
      return item;
    }
    changed = true;
    return replacement;
  });
  return { list: changed ? next : list, changed };
}

/** 规范化一份译文字典：{ [lang]: { hazardousSubstances: [...] } } */
export function normalizeTranslations(translations, template) {
  if (!translations || typeof translations !== 'object' || Array.isArray(translations)) {
    return { value: translations, changed: false };
  }
  const next = { ...translations };
  let changed = false;
  for (const lang of Object.keys(next)) {
    const entry = next[lang];
    if (!entry || typeof entry !== 'object' || !Array.isArray(entry.hazardousSubstances)) continue;
    const tpl = template.byLang[lang] || template.zh;
    const res = normalizeList(entry.hazardousSubstances, tpl);
    if (res.changed) {
      changed = true;
      next[lang] = { ...entry, hazardousSubstances: res.list };
    }
  }
  return { value: changed ? next : translations, changed };
}

/** 规范化发布快照 / 版本 payload 里的 product（主表项 + 其译文） */
function normalizeProductObject(product, template) {
  if (!product || typeof product !== 'object') return { value: product, changed: false };
  const next = { ...product };
  let changed = false;
  const main = normalizeList(next.hazardousSubstances, template.zh);
  if (main.changed) { changed = true; next.hazardousSubstances = main.list; }
  const tr = normalizeTranslations(next.translations, template);
  if (tr.changed) { changed = true; next.translations = tr.value; }
  return { value: changed ? next : product, changed };
}

export function normalizePayload(raw, template) {
  if (raw == null || raw === '') return { value: raw, changed: false };
  let obj;
  try { obj = JSON.parse(raw); } catch { return { value: raw, changed: false }; }
  const res = normalizeProductObject(obj.product, template);
  if (!res.changed) return { value: raw, changed: false };
  return { value: JSON.stringify({ ...obj, product: res.value }), changed: true };
}

async function main() {
  const apply = process.argv.includes('--apply');
  const conn = await mysql.createConnection(config.db);
  try {
    const [b] = await conn.query(
      'SELECT CAST(hazardous_substances AS CHAR) AS hs, CAST(translations AS CHAR) AS tr FROM products WHERE id=82');
    const template = buildTemplate({ hs: parseJson(b[0].hs), tr: parseJson(b[0].tr) });
    console.log('基准模板:', JSON.stringify(template.zh));
    console.log(apply ? '\n开始规范化...' : '\n[预览模式] 未写库；确认后加 --apply 执行。');

    let productCount = 0;
    let snapshotCount = 0;
    let versionCount = 0;
    for (const id of TARGET_IDS) {
      const [rows] = await conn.query(
        `SELECT id,company_id,model,published_version_no,
          CAST(hazardous_substances AS CHAR) AS hs,
          CAST(translations AS CHAR) AS tr,
          CAST(translated_source AS CHAR) AS ts,
          CAST(published_payload AS CHAR) AS pp
         FROM products WHERE id=? AND deleted_at IS NULL`, [id]);
      if (!rows.length) { console.log(`  产品 ${id} 不存在，跳过`); continue; }
      const row = rows[0];
      const assignments = ['updated_at=updated_at'];
      const params = [];
      let touched = false;

      const hs = normalizeList(parseJson(row.hs), template.zh);
      if (hs.changed) { assignments.push('hazardous_substances=?'); params.push(JSON.stringify(hs.list)); touched = true; }

      const tr = normalizeTranslations(parseJson(row.tr), template);
      if (tr.changed) { assignments.push('translations=?'); params.push(JSON.stringify(tr.value)); touched = true; }

      const tsRaw = parseJson(row.ts);
      if (tsRaw && typeof tsRaw === 'object') {
        const ts = normalizeList(tsRaw.hazardousSubstances, template.zh);
        if (ts.changed) {
          assignments.push('translated_source=?');
          params.push(JSON.stringify({ ...tsRaw, hazardousSubstances: ts.list }));
          touched = true;
        }
      }

      const pp = normalizePayload(row.pp, template);
      if (pp.changed) { assignments.push('published_payload=?'); params.push(pp.value); touched = true; snapshotCount += 1; }

      if (touched) {
        productCount += 1;
        console.log(`  ${row.id} C${row.company_id} ${row.model}：主表=${hs.changed} 译文=${tr.changed} 发布快照=${pp.changed}`);
        if (apply) {
          params.push(row.id, row.company_id);
          await conn.query(`UPDATE products SET ${assignments.join(',')} WHERE id=? AND company_id=?`, params);
        }
      } else {
        console.log(`  ${row.id} C${row.company_id} ${row.model}：已与基准一致，无需改动`);
      }

      if (row.published_version_no) {
        const [versions] = await conn.query(
          'SELECT id,CAST(payload AS CHAR) AS payload FROM product_versions WHERE product_id=? AND company_id=? AND version_no=?',
          [row.id, row.company_id, row.published_version_no]);
        if (versions.length) {
          const vp = normalizePayload(versions[0].payload, template);
          if (vp.changed) {
            versionCount += 1;
            if (apply) await conn.query('UPDATE product_versions SET payload=? WHERE id=?', [vp.value, versions[0].id]);
          }
        }
      }
    }
    console.log(apply
      ? `完成：规范化 ${productCount} 个产品、${snapshotCount} 份发布快照、${versionCount} 个当前发布版本。`
      : `[预览模式] 共需规范化 ${productCount} 个产品、${snapshotCount} 份发布快照、${versionCount} 个当前发布版本。`);
  } finally {
    await conn.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
