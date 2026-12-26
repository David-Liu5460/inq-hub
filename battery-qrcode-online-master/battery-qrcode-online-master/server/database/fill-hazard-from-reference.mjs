/**
 * 一次性数据修复：以基准产品「103450-2000mAh」的有害物质为模板，
 * 给名称含「华昊」的 3 家公司其余产品补上缺失的铅 / 镉 / 汞（含 25 种语言译文），
 * 并同步到发布快照、当前发布版本与翻译源，公开页立即生效。
 *
 * 用法：
 *   node server/database/fill-hazard-from-reference.mjs            # 默认预览，不写库
 *   node server/database/fill-hazard-from-reference.mjs --apply    # 确认后执行补充
 *
 * 判重：按化学式里的金属元素 Pb / Cd / Hg 识别（兼容 "Pb" 与 "Lead(Pb)" 等写法），
 *       已有元素不重复补、不覆盖原有检测结果，已有的六价铬等非基准项原样保留；幂等。
 */
import { pathToFileURL } from 'node:url';
import mysql from 'mysql2/promise';
import { config } from '../src/config.js';

const ELEMENTS = ['Pb', 'Cd', 'Hg'];
const ELEMENT_RE = { Pb: /Pb/i, Cd: /Cd/i, Hg: /Hg/i };

const parseJson = (raw) => {
  try { return typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return null; }
};

/** 从一项有害物质里识别它对应的基准金属元素（Pb / Cd / Hg），识别不到返回 null。 */
export function elementOf(item) {
  const formula = String(item?.formula || '');
  for (const el of ELEMENTS) {
    if (ELEMENT_RE[el].test(formula)) return el;
  }
  return null;
}

/**
 * 从基准产品的中文列表 + 各语言译文构建模板：
 * { zh: { Pb, Cd, Hg }, byLang: { [lang]: { Pb, Cd, Hg } } }
 */
export function buildTemplate(reference) {
  const zh = {};
  const byLang = {};
  for (const item of Array.isArray(reference?.hs) ? reference.hs : []) {
    const el = elementOf(item);
    if (el) zh[el] = item;
  }
  for (const [lang, entry] of Object.entries(reference?.tr || {})) {
    const bucket = {};
    for (const item of Array.isArray(entry?.hazardousSubstances) ? entry.hazardousSubstances : []) {
      const el = elementOf(item);
      if (el) bucket[el] = item;
    }
    byLang[lang] = bucket;
  }
  return { zh, byLang };
}

/** 给一份有害物质数组补上缺失元素，缺失项取自 templateForLang。 */
export function mergeList(list, templateForLang) {
  const arr = Array.isArray(list) ? list : [];
  const has = new Set(arr.map(elementOf).filter(Boolean));
  const missing = ELEMENTS.filter((el) => !has.has(el) && templateForLang[el]);
  if (!missing.length) return { list: list ?? [], added: [] };
  const additions = missing.map((el) => templateForLang[el]);
  return { list: [...arr, ...additions], added: additions.map((it) => `${it.name}(${it.formula})`) };
}

/** 补丁一份译文字典：{ [lang]: { hazardousSubstances: [...] } } */
export function patchTranslations(translations, template) {
  if (!translations || typeof translations !== 'object' || Array.isArray(translations)) {
    return { value: translations, added: [] };
  }
  const next = { ...translations };
  let changed = false;
  const added = [];
  for (const language of Object.keys(next)) {
    const entry = next[language];
    if (!entry || typeof entry !== 'object') continue;
    const tpl = template.byLang[language] || template.zh;
    const merged = mergeList(entry.hazardousSubstances, tpl);
    if (!merged.added.length) continue;
    changed = true;
    added.push(...merged.added);
    next[language] = { ...entry, hazardousSubstances: merged.list };
  }
  return { value: changed ? next : translations, added };
}

/** 补丁一份「中文主数据 + 各语言译文」结构（发布快照 / 版本 payload 里的 product 对象）。 */
function patchProductObject(product, template) {
  if (!product || typeof product !== 'object') return { value: product, added: [] };
  const next = { ...product };
  let changed = false;
  const added = [];
  const main = mergeList(next.hazardousSubstances, template.zh);
  if (main.added.length) {
    changed = true;
    added.push(...main.added);
    next.hazardousSubstances = main.list;
  }
  const tr = patchTranslations(next.translations, template);
  if (tr.added.length) {
    changed = true;
    added.push(...tr.added);
    next.translations = tr.value;
  }
  return { value: changed ? next : product, added };
}

/** 补丁一份完整发布快照 / 版本 payload：{ product, attachments, publishedAt } */
export function patchPayload(raw, template) {
  if (raw == null || raw === '') return { value: raw, added: [] };
  let obj;
  try { obj = JSON.parse(raw); } catch { return { value: raw, added: [] }; }
  const patched = patchProductObject(obj.product, template);
  if (!patched.added.length) return { value: raw, added: [] };
  return { value: JSON.stringify({ ...obj, product: patched.value }), added: patched.added };
}

async function main() {
  const apply = process.argv.includes('--apply');
  const conn = await mysql.createConnection(config.db);
  try {
    const [companies] = await conn.query("SELECT id,name FROM companies WHERE name LIKE '%华昊%' ORDER BY id");
    if (!companies.length) {
      console.log('没有找到名称含「华昊」的公司，未作任何改动。');
      return;
    }
    const companyIds = companies.map((c) => c.id);
    console.log(`命中 ${companies.length} 家公司：${companies.map((c) => `${c.id}｜${c.name}`).join('；')}`);

    // 在型号 103450-2000mAh 的产品里选有害物质最全（含 Pb/Cd/Hg 三项）的作为基准
    const [references] = await conn.query(
      `SELECT id,model,CAST(hazardous_substances AS CHAR) AS hs,CAST(translations AS CHAR) AS tr
       FROM products WHERE company_id IN (?) AND model='103450-2000mAh' AND deleted_at IS NULL ORDER BY id`,
      [companyIds]);
    const reference = references
      .map((r) => ({ ...r, hs: parseJson(r.hs), tr: parseJson(r.tr),
        score: ELEMENTS.filter((el) => ELEMENT_RE[el].test(JSON.stringify(parseJson(r.hs) || []))).length }))
      .sort((a, b) => b.score - a.score)[0];
    if (!reference || !reference.score) {
      console.log('未找到含铅/镉/汞的基准产品 103450-2000mAh，未作任何改动。');
      return;
    }
    const template = buildTemplate(reference);
    console.log(`基准产品：id=${reference.id} ${reference.model}；中文有害物质=${JSON.stringify(reference.hs)}`);
    console.log(`基准译文语言数=${Object.keys(template.byLang).length}，中文模板元素=${ELEMENTS.filter((el) => template.zh[el]).join('/')}`);
    console.log(apply ? '\n开始补充...' : '\n[预览模式] 未写库；确认清单无误后加 --apply 执行。');

    let productCount = 0;
    let snapshotCount = 0;
    let versionCount = 0;
    for (const c of companies) {
      const [products] = await conn.query(
        `SELECT id,model,internal_name,published_version_no,
          CAST(hazardous_substances AS CHAR) AS hs,
          CAST(translations AS CHAR) AS tr,
          CAST(translated_source AS CHAR) AS ts,
          CAST(published_payload AS CHAR) AS pp
         FROM products WHERE company_id=? AND deleted_at IS NULL ORDER BY id`, [c.id]);

      let companyChanged = 0;
      for (const row of products) {
        if (row.id === reference.id) continue; // 基准产品自身不动
        const assignments = ['updated_at=updated_at'];
        const params = [];
        let touched = false;
        const summary = [];

        const hs = mergeList(parseJson(row.hs), template.zh);
        if (hs.added.length) {
          assignments.push('hazardous_substances=?');
          params.push(JSON.stringify(hs.list));
          touched = true;
          summary.push(`主表+${hs.added.join(',')}`);
        }

        const tr = patchTranslations(parseJson(row.tr), template);
        if (tr.added.length) {
          assignments.push('translations=?');
          params.push(JSON.stringify(tr.value));
          touched = true;
          summary.push(`译文+${tr.added.length}项`);
        }

        // 翻译源快照同步补中文，避免后续增量翻译又认为主数据变化而重翻
        const tsRaw = parseJson(row.ts);
        if (tsRaw && typeof tsRaw === 'object') {
          const ts = mergeList(tsRaw.hazardousSubstances, template.zh);
          if (ts.added.length) {
            assignments.push('translated_source=?');
            params.push(JSON.stringify({ ...tsRaw, hazardousSubstances: ts.list }));
            touched = true;
          }
        }

        const pp = patchPayload(row.pp, template);
        if (pp.added.length) {
          assignments.push('published_payload=?');
          params.push(pp.value);
          touched = true;
          snapshotCount += 1;
          summary.push('发布快照');
        }

        if (touched) {
          companyChanged += 1;
          console.log(`  ${row.id} C${c.id} ${row.model} (${row.internal_name || ''})：${summary.join(' / ')}`);
          if (apply) {
            params.push(row.id, c.id);
            await conn.query(`UPDATE products SET ${assignments.join(',')} WHERE id=? AND company_id=?`, params);
          }
        }

        // 当前发布版本同步，避免「查看已发布版本」仍是缺项旧内容
        if (row.published_version_no) {
          const [versions] = await conn.query(
            'SELECT id,CAST(payload AS CHAR) AS payload FROM product_versions WHERE product_id=? AND company_id=? AND version_no=?',
            [row.id, c.id, row.published_version_no]);
          if (versions.length) {
            const vp = patchPayload(versions[0].payload, template);
            if (vp.added.length) {
              versionCount += 1;
              if (apply) await conn.query('UPDATE product_versions SET payload=? WHERE id=?', [vp.value, versions[0].id]);
            }
          }
        }
      }
      productCount += companyChanged;
      console.log(`企业 ${c.id}（${c.name}）：${products.length} 个产品，需补 ${companyChanged} 个`);
    }
    console.log(apply
      ? `完成：共补 ${productCount} 个产品、${snapshotCount} 份发布快照、${versionCount} 个当前发布版本。`
      : `[预览模式] 共需补 ${productCount} 个产品、${snapshotCount} 份发布快照、${versionCount} 个当前发布版本。`);
  } finally {
    await conn.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
