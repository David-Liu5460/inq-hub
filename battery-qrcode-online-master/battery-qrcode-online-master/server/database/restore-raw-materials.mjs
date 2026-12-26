/**
 * 检查并恢复产品「关键原材料（rawMaterials）」：从备份库按产品 ID 精准拷回，不动其它字段。
 * 背景：线上执行补回镉铅汞后，客户反馈关键原材料变空；需在保留镉铅汞补回与开关设置等新改动的前提下恢复原材料。
 *
 * 前置：把备份导入为同实例的一个临时库（例如 bq_restore），保证产品 ID 与线上一致。
 *
 * 用法（在线上服务器、配好指向线上库的 server/.env 后执行）：
 *   node server/database/restore-raw-materials.mjs --backup-db=bq_restore          # 检查：列出线上缺失而备份有值的产品，不写库
 *   node server/database/restore-raw-materials.mjs --backup-db=bq_restore --apply  # 确认后执行恢复
 *   node server/database/restore-raw-materials.mjs --backup-db=bq_restore --all-companies  # 不限「华昊」，检查/恢复全公司
 *
 * 只恢复 rawMaterials 相关位置：
 *   products.raw_materials、products.translations[*].rawMaterials、products.translated_source.rawMaterials、
 *   products.published_payload.product.rawMaterials（及其 translations）、当前发布版本 product_versions.payload 同结构。
 */
import { pathToFileURL } from 'node:url';
import mysql from 'mysql2/promise';
import { config } from '../src/config.js';

const parseJson = (raw) => { try { return JSON.parse(raw); } catch { return null; } };
const hasItems = (value) => Array.isArray(value) && value.length > 0;

/** 取一份 payload（发布快照 / 版本 payload）里的 rawMaterials 相关片段。 */
function rawMaterialsInPayload(raw) {
  const obj = parseJson(raw);
  if (!obj || typeof obj !== 'object' || !obj.product) return {};
  const product = obj.product;
  const translations = {};
  if (product.translations && typeof product.translations === 'object') {
    for (const [lang, entry] of Object.entries(product.translations)) {
      if (hasItems(entry?.rawMaterials)) translations[lang] = entry.rawMaterials;
    }
  }
  return {
    rawMaterials: hasItems(product.rawMaterials) ? product.rawMaterials : null,
    translations,
  };
}

/** 把备份里的 rawMaterials 片段写回一份 payload；保留线上其它所有字段。 */
export function applyRawMaterialsToPayload(raw, backup) {
  const obj = parseJson(raw);
  if (!obj || typeof obj !== 'object' || !obj.product || typeof obj.product !== 'object') return { value: raw, changed: false };
  const product = { ...obj.product };
  let changed = false;
  if (backup.rawMaterials && !hasItems(product.rawMaterials)) {
    product.rawMaterials = backup.rawMaterials;
    changed = true;
  }
  const translations = (product.translations && typeof product.translations === 'object') ? { ...product.translations } : {};
  for (const [lang, list] of Object.entries(backup.translations || {})) {
    if (!translations[lang] || typeof translations[lang] !== 'object') continue;
    if (!hasItems(translations[lang].rawMaterials)) {
      translations[lang] = { ...translations[lang], rawMaterials: list };
      changed = true;
    }
  }
  if (changed && Object.keys(translations).length) product.translations = translations;
  return { value: changed ? JSON.stringify({ ...obj, product }) : raw, changed };
}

/** 把备份译文里的 rawMaterials 写回线上 translations；保留线上其它字段。 */
export function applyRawMaterialsToTranslations(raw, backupTranslations) {
  const obj = parseJson(raw);
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { value: raw, changed: false };
  const next = { ...obj };
  let changed = false;
  for (const [lang, list] of Object.entries(backupTranslations || {})) {
    if (!next[lang] || typeof next[lang] !== 'object') continue;
    if (!hasItems(next[lang].rawMaterials)) {
      next[lang] = { ...next[lang], rawMaterials: list };
      changed = true;
    }
  }
  return { value: changed ? JSON.stringify(next) : raw, changed };
}

const SELECT_COLUMNS = `id,company_id,model,published_version_no,
  CAST(raw_materials AS CHAR) AS raw_materials,
  CAST(translations AS CHAR) AS translations,
  CAST(translated_source AS CHAR) AS translated_source,
  CAST(published_payload AS CHAR) AS published_payload`;

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const allCompanies = args.includes('--all-companies');
  const backupDbArg = args.find((a) => a.startsWith('--backup-db='));
  const backupDb = backupDbArg?.split('=')[1];
  if (!backupDb || !/^[A-Za-z0-9_]+$/.test(backupDb)) {
    console.error('请用 --backup-db=<临时库名> 指定导入了备份的库名（仅字母数字下划线）。');
    process.exitCode = 1;
    return;
  }
  const conn = await mysql.createConnection(config.db);
  const q = (sql, params) => conn.query(sql, params);
  const table = (db, name) => `\`${db}\`.\`${name}\``;
  try {
    const companyWhere = allCompanies ? '' : " AND name LIKE '%华昊%'";
    const [companies] = await q(`SELECT id,name FROM \`${config.db.database}\`.\`companies\` WHERE 1=1${companyWhere} ORDER BY id`);
    if (!companies.length) {
      console.log('没有命中目标公司，未作任何改动。');
      return;
    }
    const companyIds = companies.map((c) => c.id);
    const placeholders = companyIds.map(() => '?').join(',');
    const [liveRows] = await q(
      `SELECT ${SELECT_COLUMNS} FROM \`${config.db.database}\`.\`products\` WHERE company_id IN (${placeholders}) AND deleted_at IS NULL ORDER BY id`, companyIds);
    const [backupRows] = await q(
      `SELECT ${SELECT_COLUMNS} FROM ${table(backupDb, 'products')} WHERE company_id IN (${placeholders}) AND deleted_at IS NULL ORDER BY id`, companyIds);
    const backupById = new Map(backupRows.map((row) => [row.id, row]));
    const companyName = new Map(companies.map((c) => [c.id, c.name]));

    // 检查：列出「线上关键原材料为空、但备份里有」的产品
    const lost = liveRows.filter((row) => {
      if (hasItems(parseJson(row.raw_materials))) return false;
      const b = backupById.get(row.id);
      return b && (hasItems(parseJson(b.raw_materials))
        || hasItems(rawMaterialsInPayload(b.published_payload).rawMaterials));
    });
    console.log(`命中 ${companies.length} 家公司、${liveRows.length} 个产品；线上关键原材料缺失且备份有值的产品：${lost.length} 个`);
    for (const row of lost) {
      const b = backupById.get(row.id);
      const backupItems = parseJson(b.raw_materials) || rawMaterialsInPayload(b.published_payload).rawMaterials || [];
      console.log(`  - ${companyName.get(row.company_id)}(${row.company_id})｜产品 ${row.id}｜${row.model}｜备份原材料 ${backupItems.length} 条`);
    }
    if (!lost.length) { console.log('无需恢复。'); return; }
    if (!apply) { console.log('\n[检查模式] 未写库；确认上面清单后加 --apply 执行恢复。'); return; }

    // 恢复：逐个产品只补回 rawMaterials 相关字段
    let restored = 0;
    let payloadRestored = 0;
    let versionRestored = 0;
    for (const row of lost) {
      const b = backupById.get(row.id);
      const assignments = ['updated_at=updated_at'];
      const params = [];

      const backupMain = parseJson(b.raw_materials);
      if (hasItems(backupMain) && !hasItems(parseJson(row.raw_materials))) {
        assignments.push('raw_materials=?');
        params.push(JSON.stringify(backupMain));
      }
      const backupTr = rawMaterialsInPayload(b.published_payload).translations;
      const tr = applyRawMaterialsToTranslations(row.translations, backupTr);
      if (tr.changed) { assignments.push('translations=?'); params.push(tr.value); }
      const ts = applyRawMaterialsToTranslations(row.translated_source, backupTr);
      if (ts.changed) { assignments.push('translated_source=?'); params.push(ts.value); }
      const pp = applyRawMaterialsToPayload(row.published_payload, {
        rawMaterials: backupMain,
        translations: rawMaterialsInPayload(b.published_payload).translations,
      });
      if (pp.changed) { assignments.push('published_payload=?'); params.push(pp.value); }

      if (params.length) {
        params.push(row.id, row.company_id);
        await q(`UPDATE \`${config.db.database}\`.\`products\` SET ${assignments.join(',')} WHERE id=? AND company_id=?`, params);
        restored += 1;
        if (pp.changed) payloadRestored += 1;
      }

      // 当前发布版本同步补回，避免「查看已发布版本」仍是空的
      if (row.published_version_no) {
        const [versions] = await q(
          `SELECT id,CAST(payload AS CHAR) AS payload FROM \`${config.db.database}\`.\`product_versions\` WHERE product_id=? AND company_id=? AND version_no=?`,
          [row.id, row.company_id, row.published_version_no]);
        if (versions.length) {
          const vp = applyRawMaterialsToPayload(versions[0].payload, {
            rawMaterials: backupMain,
            translations: rawMaterialsInPayload(b.published_payload).translations,
          });
          if (vp.changed) {
            await q(`UPDATE \`${config.db.database}\`.\`product_versions\` SET payload=? WHERE id=?`, [vp.value, versions[0].id]);
            versionRestored += 1;
          }
        }
      }
    }
    console.log(`恢复完成：${restored} 个产品、${payloadRestored} 份发布快照、${versionRestored} 个当前发布版本。`);
  } finally {
    await conn.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
