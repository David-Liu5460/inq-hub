// 修正示例数据里「铬」的化学式：误写成 Cd（镉），应为 Cr。
// 只替换 hazardous_substances / published_payload / 当前发布版本里「铬」那一项的 formula，
// 不动其它内容、不动企业改过的文案与更早的历史版本。幂等，可随部署重复执行。
module.exports = {
  id: '092',
  name: 'fix-demo-chromium-formula',

  async up({ conn, log }) {
    // 只匹配含「铬」的那个对象，且其 formula 正是 Cd；镉（Cd）等其它项不受影响
    const fixText = (text) => {
      if (typeof text !== 'string' || !text.includes('铬') || !text.includes('Cd')) return { value: text, changed: false };
      const next = text.replace(/\{[^{}]*"铬"[^{}]*\}/g, (item) => (
        /"formula"\s*:\s*"Cd"/.test(item) ? item.replace(/("formula"\s*:\s*")Cd(")/, '$1Cr$2') : item
      ));
      return { value: next, changed: next !== text };
    };

    // JSON 列经 mysql2 会自动解析成对象；发布快照是 LONGTEXT，保持字符串以避免重新序列化整份内容
    const fixJsonValue = (value) => {
      if (Array.isArray(value)) {
        let changed = false;
        const next = value.map((item) => {
          if (item && typeof item === 'object' && item.name === '铬' && item.formula === 'Cd') {
            changed = true;
            return { ...item, formula: 'Cr' };
          }
          return item;
        });
        return { value: next, changed };
      }
      if (typeof value === 'string') return fixText(value);
      return { value, changed: false };
    };

    // mysql2 会把顶层数组参数展开成多个占位符，JSON 列必须显式序列化后再作为标量传入
    const toDbValue = (value) => (typeof value === 'string' ? value : JSON.stringify(value));

    const [rows] = await conn.query(
      `SELECT id,company_id,model,hazardous_substances,published_payload,published_version_no
       FROM products WHERE hazardous_substances LIKE '%铬%' OR published_payload LIKE '%铬%'`);
    let productsFixed = 0;
    let snapshotsFixed = 0;
    let versionsFixed = 0;

    for (const row of rows) {
      const current = fixJsonValue(row.hazardous_substances);
      const snapshot = fixText(row.published_payload);
      if (!current.changed && !snapshot.changed) continue;

      const assignments = [];
      const params = [];
      if (current.changed) { assignments.push('hazardous_substances=?'); params.push(toDbValue(current.value)); }
      if (snapshot.changed) { assignments.push('published_payload=?'); params.push(toDbValue(snapshot.value)); }
      // 不刷新 updated_at：只改正一个笔误，不应让企业看到「内容被他人修改」
      assignments.push('updated_at=updated_at');
      params.push(row.id, row.company_id);
      await conn.query(`UPDATE products SET ${assignments.join(',')} WHERE id=? AND company_id=?`, params);
      productsFixed += 1;
      if (snapshot.changed) snapshotsFixed += 1;

      // 公开页读的是发布快照，当前发布版本同步修正，避免「查看已发布版本」仍显示错误
      if (snapshot.changed && row.published_version_no) {
        const [versions] = await conn.query(
          'SELECT payload FROM product_versions WHERE product_id=? AND company_id=? AND version_no=?',
          [row.id, row.company_id, row.published_version_no]);
        if (versions.length) {
          const version = fixText(versions[0].payload);
          if (version.changed) {
            await conn.query(
              'UPDATE product_versions SET payload=? WHERE product_id=? AND company_id=? AND version_no=?',
              [version.value, row.id, row.company_id, row.published_version_no]);
            versionsFixed += 1;
          }
        }
      }
      log(`产品 ${row.id}（企业 ${row.company_id}，型号 ${row.model}）铬化学式 Cd→Cr${snapshot.changed ? '，含发布快照' : ''}`);
    }

    log(`共修正 ${productsFixed} 个产品（其中 ${snapshotsFixed} 份发布快照、${versionsFixed} 个当前发布版本）`);
  },
};
