// 103：二维码增加「序列号」维度和随码字段（批次号、生产日期等），支持一张码一个序列号、各自带批次号和生产日期。
// 调整前：二维码只有批次 / 型号 / 客户单号三种维度，公开页只有批次号、订单号能被二维码自己的值覆盖。
// 调整后：traces.type 增加 serial（序列号），traces.meta 存随码字段，公开页用它覆盖产品档案的对应字段。
// 幂等：枚举已含 serial、列已存在时跳过。
module.exports = {
  id: '104',
  name: 'trace-serial-meta',
  async up({ conn, log }) {
    const [typeCol] = await conn.query(
      "SELECT COLUMN_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='traces' AND COLUMN_NAME='type'");
    if (!/serial/.test(typeCol[0]?.COLUMN_TYPE || '')) {
      await conn.query("ALTER TABLE traces MODIFY COLUMN type ENUM('batch','model','order','serial') NOT NULL COMMENT '二维码生成维度'");
      log('traces.type 已增加 serial');
    } else {
      log('traces.type 已含 serial，跳过');
    }
    const [metaCol] = await conn.query(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='traces' AND COLUMN_NAME='meta'");
    if (metaCol.length) {
      log('traces.meta 已存在，跳过');
      return;
    }
    await conn.query("ALTER TABLE traces ADD COLUMN meta JSON NULL COMMENT '随码字段（批次号、生产日期等），公开页覆盖产品档案的对应字段；维度自身的字段由 trace_value 覆盖，不在此重复' AFTER trace_value");
    log('已添加 traces.meta');
  },
};
