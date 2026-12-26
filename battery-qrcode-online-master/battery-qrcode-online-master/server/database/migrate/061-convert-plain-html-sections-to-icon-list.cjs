// 把线上存量产品里「不含图片的自由编排」板块按段落拆成带图标的逐项输入
// （废旧电池管理 / 安全警告 / 环境与健康影响 / 合规声明）。逐项按段落实时拆出，文字照搬；
// 各语言译文按同样的段落切开，避免其它语言页面回退成中文。原富文本保留在 html 字段里，
// 客户在编辑器里切回「自由编排」即可原样恢复。
// 宁可跳过也不改坏，以下板块整体不动：含图片 / 表格 / 行内格式（加粗、链接）、段落超过逐项条数上限、
// 有段落超过单条字数上限、没有一段能配出图标、已存有自己的逐项内容、任一语言译文切不开或段落数对不上。
// 同时更新已发布快照（公开页读的是快照）；发布历史版本不动。幂等：转过的板块已是逐项模式，重复执行不再变更。
const path = require('node:path');
const { pathToFileURL } = require('node:url');

module.exports = {
  id: '061',
  name: 'convert-plain-html-sections-to-icon-list',
  async up({ conn, log }) {
    const moduleUrl = pathToFileURL(path.resolve(__dirname, '../../src/services/sectionIconBackfill.js')).href;
    const { SECTION_COLUMNS, convertProductRowHtmlSections } = await import(moduleUrl);
    const [rows] = await conn.query(
      `SELECT id,company_id,${Object.values(SECTION_COLUMNS).join(',')},translations,published_payload
       FROM products WHERE deleted_at IS NULL ORDER BY id`);
    const excerpt = (text) => String(text).replace(/\s+/g, ' ').slice(0, 30);
    const skippedCount = {};
    let touchedProducts = 0;
    let touchedSections = 0;
    for (const row of rows) {
      const result = convertProductRowHtmlSections(row);
      for (const { field, where, reason } of result.skipped) {
        if (where !== 'product') continue;
        const key = `${field} · ${reason}`;
        skippedCount[key] = (skippedCount[key] || 0) + 1;
      }
      const columns = Object.keys(result.columns);
      if (!columns.length) continue;
      const params = columns.map((column) => result.columns[column]);
      // 只调展示方式不算内容修改：保留 updated_at，避免触发“已被他人修改”之类的编辑冲突提示
      const assignments = [...columns.map((column) => `${column}=?`), 'updated_at=updated_at'];
      if (result.snapshot) { assignments.push('published_payload=?'); params.push(result.snapshot); }
      params.push(row.id);
      await conn.query(`UPDATE products SET ${assignments.join(',')} WHERE id=? AND deleted_at IS NULL`, params);
      touchedProducts += 1;
      for (const { field, where, texts } of result.converted) {
        if (where !== 'product') continue;
        touchedSections += 1;
        const items = JSON.parse(result.columns[SECTION_COLUMNS[field]]).items;
        for (const item of items) {
          log(`产品 ${row.id}（企业 ${row.company_id}）${field} → ${item.icon ? item.icon.key : '无图标'}：「${excerpt(item.text)}」`);
        }
        log(`产品 ${row.id}（企业 ${row.company_id}）${field} 共 ${texts.length} 段转为逐项，原富文本已保留`);
      }
    }
    const skipped = Object.entries(skippedCount).sort((a, b) => b[1] - a[1]);
    for (const [key, count] of skipped) log(`未转换 ${count} 处：${key}`);
    log(`存量产品 ${rows.length} 个：${touchedProducts} 个产品共 ${touchedSections} 个板块转为带图标的逐项输入（已发布快照同步更新）`);
  },
};
