module.exports = {
  id: '016',
  name: 'spec-tolerance-text',
  async up({ conn, log }) {
    // 重量/电压/容量/能量改为文本，支持正负公差写法（如 60（+/-5））；DECIMAL 存量值自动转为字符串
    const columns = [
      "weight_g VARCHAR(80) NULL COMMENT '重量，支持公差文本如 60（+/-5）'",
      "nominal_voltage VARCHAR(80) NULL COMMENT '标称电压，支持公差文本'",
      "capacity_mah VARCHAR(80) NULL COMMENT '额定容量，支持公差文本'",
      "energy_wh VARCHAR(80) NULL COMMENT '额定能量，支持公差文本'",
    ];
    for (const definition of columns) {
      const name = definition.split(' ')[0];
      await conn.query(`ALTER TABLE products MODIFY COLUMN ${definition}`);
      log(`products.${name} 已改为文本类型`);
    }
  },
};
