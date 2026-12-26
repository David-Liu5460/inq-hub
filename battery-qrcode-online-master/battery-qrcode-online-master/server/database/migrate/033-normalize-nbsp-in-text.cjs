module.exports = {
  id: '033',
  name: 'normalize-nbsp-in-text',
  async up({ conn, log }) {
    // 机器翻译与 Office 粘贴会把空格写成不换行空格（U+00A0），
    // 浏览器视其为不可断行的连接符，整段文字按 max-content 宽度排版并溢出所在区块。
    // 这里把产品、版本快照与模板里的不换行空格统一还原为普通空格（幂等）。
    const nbsp = '\u00a0';
    const tables = ['products', 'product_versions', 'product_templates'];
    let total = 0;
    for (const table of tables) {
      const [exists] = await conn.query('SHOW TABLES LIKE ?', [table]);
      if (!exists.length) continue;
      const [columns] = await conn.query(
        `SELECT COLUMN_NAME FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?
           AND DATA_TYPE IN ('char','varchar','tinytext','text','mediumtext','longtext','json')`,
        [table]);
      for (const { COLUMN_NAME: column } of columns) {
        const [result] = await conn.query(
          `UPDATE \`${table}\` SET \`${column}\` = REPLACE(\`${column}\`, ?, ' ') WHERE \`${column}\` LIKE ?`,
          [nbsp, `%${nbsp}%`]);
        if (result.affectedRows) {
          total += result.affectedRows;
          log(`${table}.${column} 清理 ${result.affectedRows} 行不换行空格`);
        }
      }
    }
    log(total ? `共清理 ${total} 行` : '未发现不换行空格，无需处理');
  },
};
