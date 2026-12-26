// 规格与运行新增充电截止电压、放电截止电压（共享固定单位 V）。
module.exports = {
  id: '050',
  name: 'charge-discharge-cutoff-voltage',
  async up({ conn, log }) {
    const [rows] = await conn.query(
      'SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME IN (?,?)',
      ['products', 'charge_cutoff_voltage', 'discharge_cutoff_voltage']);
    const existing = new Set(rows.map((row) => row.COLUMN_NAME));
    if (!existing.has('charge_cutoff_voltage')) {
      await conn.query("ALTER TABLE products ADD COLUMN charge_cutoff_voltage VARCHAR(120) NULL COMMENT '充电截止电压，单位 V' AFTER max_discharge_current");
    }
    if (!existing.has('discharge_cutoff_voltage')) {
      await conn.query("ALTER TABLE products ADD COLUMN discharge_cutoff_voltage VARCHAR(120) NULL COMMENT '放电截止电压，单位 V' AFTER charge_cutoff_voltage");
    }
    log('products 截止电压字段已就绪');
  },
};
