// 修复「安全与合规」引用方式的默认值漏洞（迁移 074 之后产生）：
// 074 只处理了 inherited_fields IS NULL 的存量产品；此后新建产品的引用方式未传时被写成空数组（= 本产品自定义），
// 预置示例产品、预置模板打底的新建产品、Excel 导入的产品因此默认都是「自定义」，而不是「使用企业统一配置」。
// 本迁移把 inherited_fields 为空数组的存量产品按 074 同样的规则重算：
//   板块没有内容、仍是系统默认文案、或仍与预置示例文案逐字相同的板块 → 改为引用企业统一配置；
//   企业自己写过内容的板块保持「自定义内容」。已发布快照同步更新引用方式，不需要逐个重新发布。
// 代码侧同步修复：products.cleanValue 未传引用方式时默认全部引用；预置模板 / 示例产品显式带上全部引用。
// 幂等。
const path = require('node:path');
const { pathToFileURL } = require('node:url');

module.exports = {
  id: '077',
  name: 'default-inherited-fields-for-products',
  async up({ conn, log }) {
    const { normalizeSectionContent, sectionHasContent } = await import(pathToFileURL(path.resolve(__dirname, '../../../shared/sectionContent.js')).href);
    const { COMPLIANCE_FIELDS, isLegacySystemDefaultSection } = await import(pathToFileURL(path.resolve(__dirname, '../../../shared/companyCompliance.js')).href);
    const { isDemoDefaultSection } = await import(pathToFileURL(path.resolve(__dirname, '../../src/services/demoSeed.js')).href);

    const columnOf = {
      safetyWarnings: 'safety_warnings', wasteManagement: 'waste_management', environmentalImpact: 'environmental_impact',
      carbonFootprintNote: 'carbon_footprint_note', complianceStatement: 'compliance_statement',
    };
    const fields = Object.keys(columnOf);
    const notCustomized = (field, raw) => !sectionHasContent(normalizeSectionContent(raw))
      || isLegacySystemDefaultSection(field, raw) || isDemoDefaultSection(field, raw);

    const apply = async (where, params = []) => {
      let scanned = 0;
      let changed = 0;
      let snapshots = 0;
      const counts = Object.fromEntries(fields.map((field) => [field, 0]));
      for (;;) {
        const [rows] = await conn.query(
          `SELECT id,published_payload,published_version_no,inherited_fields,${fields.map((field) => columnOf[field]).join(',')} FROM products WHERE ${where} ORDER BY id LIMIT 500`, params);
        if (!rows.length) break;
        for (const row of rows) {
          scanned += 1;
          let current = row.inherited_fields;
          if (typeof current === 'string') { try { current = JSON.parse(current); } catch { current = null; } }
          const currentList = Array.isArray(current) ? current : [];
          // 已经引用的板块保持引用；其余板块里不是企业自己写内容的改为引用
          const list = COMPLIANCE_FIELDS.filter((field) => currentList.includes(field) || notCustomized(field, row[columnOf[field]]));
          if (JSON.stringify(list) === JSON.stringify(currentList)) continue;
          for (const field of list) if (!currentList.includes(field)) counts[field] += 1;
          changed += 1;
          // 只调引用方式不算内容修改：保留 updated_at
          await conn.query('UPDATE products SET inherited_fields=?,updated_at=updated_at WHERE id=?', [JSON.stringify(list), row.id]);
          // 已发布产品的公开页读的是快照：快照里的引用方式同步更新，不用逐个重新发布就能生效
          const payload = typeof row.published_payload === 'string' ? JSON.parse(row.published_payload) : row.published_payload;
          if (payload?.product && typeof payload.product === 'object') {
            payload.product.inheritedFields = list;
            const next = JSON.stringify(payload);
            await conn.query('UPDATE products SET published_payload=? WHERE id=?', [next, row.id]);
            if (row.published_version_no) {
              await conn.query('UPDATE product_versions SET payload=? WHERE product_id=? AND version_no=?', [next, row.id, row.published_version_no]);
            }
            snapshots += 1;
          }
        }
        if (rows.length < 500) break;
      }
      return { scanned, changed, snapshots, counts };
    };

    // 引用方式为空数组（= 全部自定义）的产品：按内容重算，不是企业自己写的板块改为引用
    const empty = await apply('inherited_fields IS NOT NULL AND JSON_LENGTH(inherited_fields)=0');
    // 引用方式为 NULL 的产品（074 之后才出现、且未走 productPayload 的行）：按 074 规则补齐
    const missing = await apply('inherited_fields IS NULL');

    const summary = (label, result) => log(`${label}：扫描 ${result.scanned} 个，${result.changed} 个产品有板块改为引用企业配置`
      + `（${fields.map((field) => `${field} ${result.counts[field]}`).join('，')}），同步已发布快照 ${result.snapshots} 个`);
    summary('引用方式为空数组的存量产品', empty);
    summary('引用方式为空的存量产品', missing);
    log('「安全与合规」引用方式默认值修复完成');
  },
};
