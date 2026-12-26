// 为线上存量产品的逐项板块补左侧内置图标（废旧电池管理 / 安全警告 / 环境与健康影响 / 合规声明）。
// 只给「当前以逐项模式展示、且没有图标」的条目填 icon，文字、顺序、模式与自由编排内容一律不动，
// 因此客户改过的文案不会被覆盖；图标按条目文字的关键词推断，匹配不上的条目保持无图标。
// 同时更新已发布快照（公开页读的是快照）；translations 与发布历史版本不动。
// 幂等：只填空图标，重复执行不会再产生变更。
const path = require('node:path');
const { pathToFileURL } = require('node:url');

module.exports = {
  id: '060',
  name: 'backfill-section-icons',
  async up({ conn, log }) {
    const moduleUrl = pathToFileURL(path.resolve(__dirname, '../../src/services/sectionIconBackfill.js')).href;
    const { SECTION_COLUMNS, backfillProductRow } = await import(moduleUrl);
    const [rows] = await conn.query(
      `SELECT id,company_id,${Object.values(SECTION_COLUMNS).join(',')},published_payload FROM products
       WHERE deleted_at IS NULL ORDER BY id`);
    const excerpt = (text) => String(text).replace(/\s+/g, ' ').slice(0, 28);
    let touchedProducts = 0;
    let touchedItems = 0;
    for (const row of rows) {
      const result = backfillProductRow(row);
      if (!result.changes.length) continue;
      const columns = Object.keys(result.columns);
      const assignments = columns.map((column) => `${column}=?`);
      const params = columns.map((column) => result.columns[column]);
      // 只补图标不算内容修改：保留 updated_at，避免触发“已被他人修改”之类的编辑冲突提示
      assignments.push('updated_at=updated_at');
      if (result.snapshot) { assignments.push('published_payload=?'); params.push(result.snapshot); }
      params.push(row.id);
      await conn.query(`UPDATE products SET ${assignments.join(',')} WHERE id=? AND deleted_at IS NULL`, params);
      touchedProducts += 1;
      touchedItems += result.changes.length;
      for (const change of result.changes) {
        const line = `产品 ${row.id}（企业 ${row.company_id}）${change.where === 'snapshot' ? '快照' : '当前'} ${change.field}[${change.index}] → ${change.key}：「${excerpt(change.text)}」`;
        log(line);
      }
    }
    log(`存量产品 ${rows.length} 个：${touchedProducts} 个产品共补了 ${touchedItems} 个图标（含已发布快照）；自由编排板块与未匹配关键词的条目未改动`);
  },
};
