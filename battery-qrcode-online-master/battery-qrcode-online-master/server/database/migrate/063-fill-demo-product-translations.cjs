// 给存量示例产品补上随代码发布的固定多语言译文（shared/demoSeedTranslations.js）。
// 背景：迁移 059 给存量企业播种示例产品时只发布、没有翻译（新建企业走接口会排队翻译），
// 所以这些示例产品的公开页在所有语言下都显示中文。示例内容固定、译文也固定，
// 这里直接写入固定译文，不调用机器翻译、不占用翻译任务，也不产生翻译费用。
// 只补「文字与预置逐字相同」且「该语言这个字段还没有译文」的字段：企业改过文案的字段、
// 已有译文（含人工填写的）一律不动。同时更新已发布快照（公开页读的是快照）与对应的当前发布版本；
// 更早的发布历史版本不动。文字全部与预置一致的产品标记为「翻译完成」，首次发布不会再排队翻译。
// 幂等：补过的字段已有译文，重复执行不再写库。
const path = require('node:path');
const { pathToFileURL } = require('node:url');

module.exports = {
  id: '063',
  name: 'fill-demo-product-translations',
  async up({ conn, log }) {
    const serviceUrl = pathToFileURL(path.resolve(__dirname, '../../src/services/demoSeed.js')).href;
    const queueUrl = pathToFileURL(path.resolve(__dirname, '../../src/services/productTranslationQueue.js')).href;
    const { DEMO_PRODUCT_MODELS, fillDemoProductRow } = await import(serviceUrl);
    const { DEMO_TRANSLATION_FIELDS } = await import(pathToFileURL(path.resolve(__dirname, '../../../shared/demoSeedTranslations.js')).href);
    const { BACKGROUND_TRANSLATION_TOTAL } = await import(queueUrl);

    const [rows] = await conn.query(
      `SELECT id,company_id,model,status,review_status,translation_status,published_version_no,
              product_name,category,manufacture_place,hazardous_substances,extinguishing_agents,
              overview,safety_warnings,waste_management,environmental_impact,compliance_statement,
              translations,published_payload
       FROM products
       WHERE deleted_at IS NULL AND parent_product_id IS NULL AND model IN (${DEMO_PRODUCT_MODELS.map(() => '?').join(',')})
       ORDER BY id`, DEMO_PRODUCT_MODELS);
    let filledProducts = 0;
    let filledSnapshots = 0;
    let doneProducts = 0;
    const skippedCount = {};
    for (const row of rows) {
      // 正在排队或翻译中的产品交给后台任务处理，避免两边同时写译文
      if (['pending', 'running'].includes(row.translation_status)) {
        skippedCount['翻译任务进行中'] = (skippedCount['翻译任务进行中'] || 0) + 1;
        continue;
      }
      const result = fillDemoProductRow(row);
      if (!result.current.filled && !result.snapshotResult?.filled) {
        // 早期版本的示例产品（内容与当前预置不同）、企业改过的字段，或译文已经齐全
        const reason = result.current.skipped.length ? '内容与当前预置不一致' : '译文已齐全';
        skippedCount[reason] = (skippedCount[reason] || 0) + 1;
        continue;
      }
      const complete = result.current.matched.length === DEMO_TRANSLATION_FIELDS.length;
      const assignments = ['updated_at=updated_at'];
      const params = [];
      if (result.translations) { assignments.push('translations=?'); params.push(result.translations); }
      if (complete) {
        assignments.push("translation_status='done'", 'translation_done=?', 'translation_total=?', 'translation_error=NULL', 'translation_updated_at=NOW()');
        params.push(BACKGROUND_TRANSLATION_TOTAL, BACKGROUND_TRANSLATION_TOTAL);
      }
      if (result.snapshot) { assignments.push('published_payload=?'); params.push(result.snapshot); }
      params.push(row.id, row.company_id);
      await conn.query(
        `UPDATE products SET ${assignments.join(',')} WHERE id=? AND company_id=? AND deleted_at IS NULL`, params);
      // 当前发布版本与快照保持一致，便于「查看已发布版本」时看到同样的译文；更早的历史版本不动
      if (result.snapshot && row.published_version_no) {
        await conn.query(
          'UPDATE product_versions SET payload=? WHERE product_id=? AND company_id=? AND version_no=?',
          [result.snapshot, row.id, row.company_id, row.published_version_no]);
      }
      filledProducts += result.current.filled ? 1 : 0;
      filledSnapshots += result.snapshot ? 1 : 0;
      doneProducts += complete ? 1 : 0;
      const detail = [
        result.current.filled ? `当前内容补 ${result.current.filled} 处` : null,
        result.snapshotResult?.filled ? `已发布快照补 ${result.snapshotResult.filled} 处` : null,
        complete ? null : `未补（与预置不一致）：${result.current.skipped.join('、')}`,
      ].filter(Boolean).join('，');
      log(`示例产品 ${row.id}（企业 ${row.company_id}，型号 ${row.model}）${detail}`);
    }
    for (const [key, count] of Object.entries(skippedCount)) log(`跳过 ${count} 个：${key}`);
    log(`示例产品 ${rows.length} 个：补译文 ${filledProducts} 个（其中 ${filledSnapshots} 个同步更新了已发布快照，${doneProducts} 个标记为翻译完成）`);
  },
};
