module.exports = {
  id: '023',
  name: 'section-content',
  async up({ conn, log }) {
    // 内容板块改为双模式负载 {mode:'html',html} | {mode:'list',items:[{icon,text}]}
    const columns = ['carbon_footprint_note', 'environmental_impact', 'safety_warnings', 'waste_management', 'compliance_statement'];
    const [rows] = await conn.query(`SELECT id, ${columns.join(',')}, translations FROM products`);
    let changed = 0;
    for (const row of rows) {
      const updates = {};
      for (const column of columns) {
        const next = convertPayload(row[column]);
        if (next !== null && next !== (row[column] ?? null)) updates[column] = next;
      }
      const translations = convertTranslations(row.translations);
      if (translations) updates.translations = translations;
      const keys = Object.keys(updates);
      if (!keys.length) continue;
      await conn.query(`UPDATE products SET ${keys.map((key) => `${key}=?`).join(',')} WHERE id=?`, [...keys.map((key) => updates[key]), row.id]);
      changed += 1;
    }
    log(`产品板块负载转换完成，更新 ${changed} 行`);
  },
};

function tryParse(text) {
  try { return JSON.parse(text); } catch { return null; }
}

/** 转换单个字段：已是新负载返回 null（无需更新），旧字符串→html，旧数组→list。 */
function convertPayload(value) {
  if (value == null || value === '') return null;
  const raw = typeof value === 'string' && /^\s*[[{]/.test(value) ? tryParse(value) : value;
  if (raw && typeof raw === 'object' && !Array.isArray(raw) && (raw.mode === 'html' || raw.mode === 'list')) return null;
  if (Array.isArray(raw)) {
    const items = raw.map((item) => ({ icon: null, text: String(item ?? '').trim() })).filter((item) => item.text);
    return items.length ? JSON.stringify({ mode: 'list', items }) : null;
  }
  const html = String(raw ?? '').trim();
  return html ? JSON.stringify({ mode: 'html', html }) : null;
}

function convertTranslations(value) {
  if (value == null || value === '') return null;
  const parsed = tryParse(value);
  if (!parsed || typeof parsed !== 'object') return null;
  let dirty = false;
  const next = {};
  for (const [lang, fields] of Object.entries(parsed)) {
    if (!fields || typeof fields !== 'object') { next[lang] = fields; continue; }
    const converted = { ...fields };
    for (const [key, fieldValue] of Object.entries(fields)) {
      const convertedField = convertPayload(fieldValue);
      if (convertedField !== null && convertedField !== JSON.stringify(fieldValue ?? null)) {
        converted[key] = JSON.parse(convertedField);
        dirty = true;
      }
    }
    next[lang] = converted;
  }
  return dirty ? JSON.stringify(next) : null;
}
