// 097：二维码增加「开启短链接」。每张二维码可单独开启，开启后多一张短链二维码，
// 地址固定为 /t/{企业id}/{产品id}/{二维码id}，同一产品的多张二维码（批次 / 客户单号 / 型号）互不影响。
// 默认关闭；幂等：列已存在则跳过。
module.exports = {
  id: '097',
  name: 'trace-short-link',
  async up({ conn, log }) {
    const [traceColumns] = await conn.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='traces' AND COLUMN_NAME='short_link_enabled'");
    if (traceColumns.length) {
      log('traces.short_link_enabled 已存在，跳过');
    } else {
      await conn.query("ALTER TABLE traces ADD COLUMN short_link_enabled TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否开启短链接：开启后多一张地址为 /t/{企业id}/{产品id}/{二维码id} 的短链二维码' AFTER label_template_id");
      log('已添加 traces.short_link_enabled');
    }

    // 早期版本把开关放在产品上（products.short_link_enabled）：已开启的产品，把开关落到它的型号维度二维码上，再删除该列
    const [productColumns] = await conn.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='products' AND COLUMN_NAME='short_link_enabled'");
    if (productColumns.length) {
      const [moved] = await conn.query(
        "UPDATE traces t JOIN products p ON p.id=t.product_id AND p.company_id=t.company_id AND p.deleted_at IS NULL SET t.short_link_enabled=1 WHERE p.short_link_enabled=1 AND t.type='model' AND t.deleted_at IS NULL");
      log(`已把 ${moved.affectedRows} 张二维码的产品级短链开关迁移到二维码上`);
      await conn.query('ALTER TABLE products DROP COLUMN short_link_enabled');
      log('已删除 products.short_link_enabled');
    }
  },
};
