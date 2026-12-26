// 084：产品「制造日期」manufacturing_date 由 VARCHAR(40) 放宽到 VARCHAR(120)。
// 线上用户填写的制造日期带说明文字，超过 40 字后保存报「服务器处理失败」（Data too long for column 'manufacturing_date'）。
// 与生产批次、序列号等同为 120 字；同时服务端保存时按字段长度做友好校验（见 services/products.js TEXT_FIELD_LIMITS）。幂等：已是 120 及以上则跳过。
module.exports = {
  id: '084',
  name: 'widen-product-manufacturing-date',
  async up({ conn, log }) {
    const [rows] = await conn.query(
      "SELECT CHARACTER_MAXIMUM_LENGTH AS len FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='products' AND COLUMN_NAME='manufacturing_date'");
    if (rows.length && Number(rows[0].len) >= 120) { log('manufacturing_date 已是 120 字及以上，跳过'); return; }
    await conn.query("ALTER TABLE products MODIFY COLUMN manufacturing_date VARCHAR(120) NULL");
    log('已将 products.manufacturing_date 放宽到 VARCHAR(120)');
  },
};
