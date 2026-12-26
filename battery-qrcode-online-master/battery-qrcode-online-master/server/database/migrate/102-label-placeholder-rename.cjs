// 102：标签说明文字的名称与取值占位符保持一致（{文字:型号} → {文字:产品型号}，{原材料} → {关键原材料}）。
// 调整前：说明文字「型号」对应取值 {产品型号}，说明文字「关键原材料」对应取值 {原材料}，名称前后对不上。
// 调整后：两者同名。已保存版式里的旧写法是系统占位符而不是用户输入的内容，这里原样换成新写法，打印效果不变。
// 幂等：没有旧写法时不会改动任何行。
module.exports = {
  id: '102',
  name: 'label-placeholder-rename',
  async up({ conn, log }) {
    const renames = [['{文字:型号}', '{文字:产品型号}'], ['{文字:原材料}', '{文字:关键原材料}'], ['{原材料}', '{关键原材料}']];
    for (const [from, to] of renames) {
      const [result] = await conn.query(
        'UPDATE label_templates SET elements=REPLACE(CONVERT(elements USING utf8mb4), ?, ?) WHERE CONVERT(elements USING utf8mb4) LIKE ?',
        [from, to, `%${from}%`]);
      if (result.affectedRows) log(`${from} → ${to}：已更新 ${result.affectedRows} 张版式`);
    }
  },
};
