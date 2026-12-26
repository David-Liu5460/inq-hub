module.exports = {
  id: '028',
  name: 'repair-upload-filename-encoding',
  async up({ conn, log }) {
    // multer 默认按 latin1 解析文件名，历史中文名入库即乱码。
    // 只处理「不含中日韩字符、且按 UTF-8 还原后能读出中文」的值，避免误伤正常名称。
    const hasCjk = (value) => /[\u3400-\u9fff]/.test(String(value || ''));
    const decode = (value) => {
      const raw = String(value || '');
      if (!raw || !/[^\x00-\x7F]/.test(raw)) return raw;
      if (hasCjk(raw)) return raw;
      const fixed = Buffer.from(raw, 'latin1').toString('utf8');
      if (fixed.includes('\uFFFD') || !hasCjk(fixed)) return raw;
      return fixed;
    };
    const tables = [
      { table: 'attachments', columns: ['original_name', 'display_name'] },
      { table: 'icon_assets', columns: ['original_name'] },
    ];
    for (const target of tables) {
      const [rows] = await conn.query(`SELECT id,${target.columns.join(',')} FROM ${target.table}`);
      let fixed = 0;
      for (const row of rows) {
        const updates = [];
        const params = [];
        for (const column of target.columns) {
          const next = decode(row[column]);
          if (next !== row[column]) { updates.push(`${column}=?`); params.push(next); }
        }
        if (!updates.length) continue;
        params.push(row.id);
        await conn.query(`UPDATE ${target.table} SET ${updates.join(',')} WHERE id=?`, params);
        fixed += 1;
      }
      if (fixed) log(`${target.table} 已修复 ${fixed} 条文件名编码`);
    }
  },
};
