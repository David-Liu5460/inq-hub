// 内置合规符号换成法规统一标识（图片在七牛，shared/iconAssets.js）。幂等。
// 逐项输入模式的内置图标按 {type:'builtin',key} 存库、页面实时渲染，改完渲染层即自动更新，无需迁移。
// 这里处理两类「存了当时生成的旧图片」的历史数据：
//   1. 标签模板：图标元素带 symbol（内置 key），图片以 data URL 存在 elements 里 → 换成新图标；
//   2. 富文本 / 逐项图标 / 板块图标里插入的内置图标：当时栅格化成 PNG 上传到企业图标库
//      （icon_assets.original_name = <key>.png，256×256）→ 把各内容副本里的旧图片地址换成新图标地址。
// 企业自己上传的图标（文件名、尺寸对不上系统生成规则）一律不动。
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const sharedRoot = path.join(__dirname, '../../../shared');
// 存放产品内容副本的表与列（均为文本 / JSON 列，图片以完整 URL 出现在其中）
const CONTENT_COLUMNS = {
  products: ['carbon_footprint_note', 'safety_warnings', 'waste_management', 'environmental_impact', 'compliance_statement', 'overview', 'section_icons', 'translations', 'published_payload'],
  product_templates: ['payload'],
  product_versions: ['payload'],
  product_revisions: ['payload'],
};
const LEGACY_ICON_SIZE = 256; // 旧版栅格化图标固定为 256×256，新图标是 512×512
const PNG_HEADER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** 读取旧图标文件的像素尺寸，用来确认它是系统生成的图标而不是企业自己上传的图片；读不到返回 null。 */
async function readPngSize(asset) {
  try {
    let buffer;
    if (String(asset.url).startsWith('/uploads/')) {
      const root = path.resolve(__dirname, '../../uploads');
      const target = path.resolve(root, String(asset.storage_key));
      if (!target.startsWith(`${root}${path.sep}`)) return null;
      buffer = fs.readFileSync(target);
    } else {
      const response = await fetch(String(asset.url), { signal: AbortSignal.timeout(15000) });
      if (!response.ok) return null;
      buffer = Buffer.from(await response.arrayBuffer());
    }
    if (buffer.length < 24 || !buffer.subarray(0, 8).equals(PNG_HEADER)) return null;
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  } catch {
    return null;
  }
}

module.exports = {
  id: '071',
  name: 'system-icons',
  async up({ conn, log }) {
    const { resolveSystemIcon, systemIconUrl } = await import(pathToFileURL(path.join(sharedRoot, 'iconAssets.js')).href);
    const pngDir = path.join(sharedRoot, 'system-icons/png');

    // 1. 标签模板：图标元素按 symbol 换成新图标（data URL）
    const [templates] = await conn.query('SELECT id, elements FROM label_templates');
    let labels = 0;
    const dataUrls = new Map();
    for (const template of templates) {
      let elements;
      try { elements = typeof template.elements === 'string' ? JSON.parse(template.elements) : template.elements; } catch { continue; }
      if (!Array.isArray(elements)) continue;
      let changed = false;
      for (const element of elements) {
        if (element?.type !== 'image' || !element.symbol) continue;
        const key = resolveSystemIcon(element.symbol);
        if (!key) continue;
        if (!dataUrls.has(key)) dataUrls.set(key, `data:image/png;base64,${fs.readFileSync(path.join(pngDir, `${key}.png`)).toString('base64')}`);
        const src = dataUrls.get(key);
        if (element.src !== src) { element.src = src; changed = true; }
      }
      if (!changed) continue;
      await conn.query('UPDATE label_templates SET elements=? WHERE id=?', [JSON.stringify(elements), template.id]);
      labels += 1;
    }
    log(`标签模板：${labels} 个模板的图标已更新`);

    // 2. 企业图标库里由系统生成的旧图标 → 旧地址换新地址
    const [assets] = await conn.query('SELECT id, company_id, original_name, storage_key, url FROM icon_assets');
    const replacements = [];
    for (const asset of assets) {
      const name = String(asset.original_name || '').trim().toLowerCase();
      const key = name.endsWith('.png') ? resolveSystemIcon(name.slice(0, -4)) : '';
      if (!key) continue;
      const target = systemIconUrl(key);
      if (asset.url === target) continue; // 已处理过
      const size = await readPngSize(asset);
      if (!size || size.width !== LEGACY_ICON_SIZE || size.height !== LEGACY_ICON_SIZE) {
        log(`跳过「${asset.original_name}」：不是系统生成的 256×256 旧图标（可能是企业自己上传的）`);
        continue;
      }
      replacements.push({ assetId: asset.id, companyId: asset.company_id, from: String(asset.url), to: target });
    }
    log(`企业图标库：${replacements.length} 个系统生成的旧图标待替换`);

    // 3. 替换各内容副本里的旧图片地址
    for (const { assetId, companyId, from, to } of replacements) {
      const like = `%${from}%`;
      for (const [table, columns] of Object.entries(CONTENT_COLUMNS)) {
        for (const column of columns) {
          const [rows] = await conn.query(`SELECT COUNT(*) AS n FROM \`${table}\` WHERE company_id=? AND \`${column}\` LIKE ?`, [companyId, like]);
          if (!Number(rows[0]?.n || 0)) continue;
          await conn.query(`UPDATE \`${table}\` SET \`${column}\`=REPLACE(CAST(\`${column}\` AS CHAR CHARACTER SET utf8mb4), ?, ?) WHERE company_id=? AND \`${column}\` LIKE ?`, [from, to, companyId, like]);
        }
      }
      // 翻译缓存按原文共享，不分企业
      await conn.query('UPDATE translation_cache SET translated_text=REPLACE(translated_text, ?, ?) WHERE translated_text LIKE ?', [from, to, like]);
    }
    // 4. 企业图标库自身的地址换成新图标；同一企业多条指向同一新地址时，保留一条
    for (const { assetId, to } of replacements) {
      try {
        await conn.query('UPDATE icon_assets SET url=?, mime_type=? WHERE id=?', [to, 'image/png', assetId]);
      } catch (error) {
        if (error?.code !== 'ER_DUP_ENTRY') throw error;
        await conn.query('DELETE FROM icon_assets WHERE id=?', [assetId]);
      }
    }
    log('内置图标替换完成');
  },
};
