/**
 * 一次性数据修复：给名称含「华昊」的企业的产品补回有害物质「铅 / 镉 / 汞」（检测结果「未检出」）。
 * 背景：这些企业已关闭公开页标题的「（除镉铅汞外）」说明，但此前产品里的镉铅汞被统一去掉了，
 *       需要把这三项加回有害物质列表，并同步到发布快照、当前发布版本与多语言译文，公开页立即生效。
 *
 * 用法：
 *   node server/database/fix-huahao-hazard.cjs            # 默认预览：列出命中公司与将改动内容，不写库
 *   node server/database/fix-huahao-hazard.cjs --apply    # 确认命中无误后执行补充
 *
 * 幂等：按化学式 Pb/Cd/Hg 判断，已存在的项不重复补、不覆盖原有检测结果；重复执行无副作用。
 */
import { pathToFileURL } from 'node:url';
import mysql from 'mysql2/promise';
import { config } from '../src/config.js';
import { DEMO_TRANSLATIONS } from '../../shared/demoSeedTranslations.js';
import { LANGUAGE_CODES } from '../../shared/languages.js';

// 要补回的三项：中文名称、化学式、各语言名称键（取 DEMO_TRANSLATIONS）
const ADDITIONS = [
  { formula: 'Pb', name: '铅', result: '未检出', key: 'lead' },
  { formula: 'Cd', name: '镉', result: '未检出', key: 'cadmium' },
  { formula: 'Hg', name: '汞', result: '未检出', key: 'mercury' },
];

// 「未检出」的各语言译文；英文为兜底
const NOT_DETECTED = {
  en: 'Not detected', de: 'Nicht nachgewiesen', fr: 'Non détecté', es: 'No detectado', it: 'Non rilevato',
  nl: 'Niet aangetoond', pt: 'Não detectado', pl: 'Nie wykryto', sv: 'Ej upptäckt', da: 'Ikke påvist',
  fi: 'Ei havaittu', hr: 'Nije otkriveno', bg: 'Не е открито', cs: 'Nenalezeno', et: 'Ei tuvastatud',
  el: 'Δεν ανιχνεύθηκε', hu: 'Nem kimutatható', ga: 'Níor braitheadh', lv: 'Nav konstatēts', lt: 'Neaptikta',
  mt: 'Ma ġiex skopert', ro: 'Nedetectat', sk: 'Nezistené', sl: 'Ni zaznano', no: 'Ikke påvist',
};

/** 给某一语言的有害物质数组补上缺失的 Pb/Cd/Hg；formula 共享，按它判重。 */
export function mergeHazardousSubstances(list, language) {
  const arr = Array.isArray(list) ? list : [];
  const has = new Set(arr.map((item) => item?.formula).filter(Boolean));
  const missing = ADDITIONS.filter((item) => !has.has(item.formula));
  if (!missing.length) return { list: list ?? [], added: [] };
  const additions = missing.map((item) => ({
    name: language === 'zh' ? item.name : (DEMO_TRANSLATIONS[language]?.[item.key] || item.name),
    result: language === 'zh' ? item.result : (NOT_DETECTED[language] || NOT_DETECTED.en),
    formula: item.formula,
  }));
  return { list: [...arr, ...additions], added: additions.map((item) => `${item.name}(${item.formula})`) };
}

/** 补丁一份译文字典：{ [lang]: { hazardousSubstances: [...] } } */
export function patchTranslations(translations) {
  if (!translations || typeof translations !== 'object' || Array.isArray(translations)) return { value: translations, added: [] };
  const added = [];
  let changed = false;
  const next = { ...translations };
  for (const language of Object.keys(next)) {
    if (!LANGUAGE_CODES.includes(language)) continue;
    const entry = next[language];
    if (!entry || typeof entry !== 'object') continue;
    const merged = mergeHazardousSubstances(entry.hazardousSubstances, language);
    if (!merged.added.length) continue;
    changed = true;
    added.push(...merged.added);
    next[language] = { ...entry, hazardousSubstances: merged.list };
  }
  return { value: changed ? next : translations, added };
}

/** 补丁一份「中文主数据 + 各语言译文」结构（发布快照 / 版本 payload 里的 product 对象）。 */
function patchProductObject(product) {
  if (!product || typeof product !== 'object') return { value: product, added: [] };
  const added = [];
  let changed = false;
  const next = { ...product };
  const main = mergeHazardousSubstances(next.hazardousSubstances, 'zh');
  if (main.added.length) {
    changed = true;
    added.push(...main.added);
    next.hazardousSubstances = main.list;
  }
  const tr = patchTranslations(next.translations);
  if (tr.added.length) {
    changed = true;
    added.push(...tr.added);
    next.translations = tr.value;
  }
  return { value: changed ? next : product, added };
}

/** 补丁一份完整发布快照 / 版本 payload：{ product, attachments, publishedAt } */
export function patchPayload(raw) {
  if (raw == null || raw === '') return { value: raw, added: [] };
  let obj;
  try { obj = JSON.parse(raw); } catch { return { value: raw, added: [] }; }
  const patched = patchProductObject(obj.product);
  if (!patched.added.length) return { value: raw, added: [] };
  return { value: JSON.stringify({ ...obj, product: patched.value }), added: patched.added };
}

const parseJson = (raw) => { try { return JSON.parse(raw); } catch { return null; } };

async function main() {
  const apply = process.argv.includes('--apply');
  const conn = await mysql.createConnection(config.db);
  try {
    const [companies] = await conn.query("SELECT id,name,name_en,hazard_exclusion_note FROM companies WHERE name LIKE '%华昊%' ORDER BY id");
    if (!companies.length) {
      console.log('没有找到名称含「华昊」的公司，未作任何改动。');
      return;
    }
    console.log(`命中 ${companies.length} 家公司：`);
    for (const c of companies) {
      console.log(`  - ${c.id}｜${c.name}${c.name_en ? ` (${c.name_en})` : ''}｜有害物质括号说明=${c.hazard_exclusion_note ? '开' : '关'}`);
    }
    console.log(apply ? '\n开始补充...' : '\n[预览模式] 未写库；确认上面公司无误后加 --apply 执行。');

    let productCount = 0;
    let snapshotCount = 0;
    let versionCount = 0;
    for (const c of companies) {
      // CAST 成 CHAR 避免 mysql2 把 JSON 列解析成对象后再展开成多个占位符
      const [products] = await conn.query(
        `SELECT id,model,published_version_no,
          CAST(hazardous_substances AS CHAR) AS hs,
          CAST(translations AS CHAR) AS tr,
          CAST(translated_source AS CHAR) AS ts,
          CAST(published_payload AS CHAR) AS pp
         FROM products WHERE company_id=? AND deleted_at IS NULL ORDER BY id`, [c.id]);

      let companyChanged = 0;
      for (const row of products) {
        const assignments = ['updated_at=updated_at'];
        const params = [];
        let touched = false;

        const hs = mergeHazardousSubstances(parseJson(row.hs), 'zh');
        if (hs.added.length) { assignments.push('hazardous_substances=?'); params.push(JSON.stringify(hs.list)); touched = true; }

        const tr = patchTranslations(parseJson(row.tr));
        if (tr.added.length) { assignments.push('translations=?'); params.push(JSON.stringify(tr.value)); touched = true; }

        // 翻译源快照同步补中文，避免后续增量翻译又认为主数据变化而重翻
        const tsRaw = parseJson(row.ts);
        if (tsRaw && typeof tsRaw === 'object') {
          const ts = mergeHazardousSubstances(tsRaw.hazardousSubstances, 'zh');
          if (ts.added.length) {
            assignments.push('translated_source=?');
            params.push(JSON.stringify({ ...tsRaw, hazardousSubstances: ts.list }));
            touched = true;
          }
        }

        const pp = patchPayload(row.pp);
        if (pp.added.length) { assignments.push('published_payload=?'); params.push(pp.value); touched = true; }

        if (touched) {
          companyChanged += 1;
          if (apply) {
            params.push(row.id, c.id);
            await conn.query(`UPDATE products SET ${assignments.join(',')} WHERE id=? AND company_id=?`, params);
          }
        }

        // 当前发布版本同步，避免「查看已发布版本」仍是去掉镉铅汞的旧内容
        if (row.published_version_no) {
          const [versions] = await conn.query(
            'SELECT id,CAST(payload AS CHAR) AS payload FROM product_versions WHERE product_id=? AND company_id=? AND version_no=?',
            [row.id, c.id, row.published_version_no]);
          if (versions.length) {
            const vp = patchPayload(versions[0].payload);
            if (vp.added.length) {
              versionCount += 1;
              if (apply) await conn.query('UPDATE product_versions SET payload=? WHERE id=?', [vp.value, versions[0].id]);
            }
          }
        }
        if (pp.added.length) snapshotCount += 1;
      }
      productCount += companyChanged;
      console.log(`  企业 ${c.id}（${c.name}）：${products.length} 个产品，需补 ${companyChanged} 个`);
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
