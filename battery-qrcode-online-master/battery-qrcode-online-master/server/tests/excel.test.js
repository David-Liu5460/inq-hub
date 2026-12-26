import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { createProductTemplate, parseProductWorkbook } from '../src/services/excel.js';

const SAMPLE_HEAD = '填写示例（在「产品信息」第 2 行起按一行一个产品填写）';
const HAZARD_LABEL = '有害物质（名称|化学式|说明）';
const OTHER_HAZARD_LABEL = '有害物质（除铅镉汞以外）（名称|化学式|说明）';
const MATERIAL_LABEL = '关键原材料（名称|占比%）';
const OMITTED_LABELS = [
  '自定义规格JSON', '再生材料JSON', '认证JSON',
  '产品图片URL JSON', '板块图标JSON', '信息总览', '碳足迹说明',
  '安全警告', '废旧电池管理', '环境与健康影响', '符合性声明', '内部备注',
];

test('导入模板只保留产品信息列，去掉记录类型、模板通用字段与通用板块', () => {
  const workbook = createProductTemplate();
  assert.deepEqual(workbook.worksheets.map((item) => item.name), ['填写说明', '选项', '产品信息']);
  assert.equal(workbook.getWorksheet('选项').state, 'hidden');
  const sheet = workbook.getWorksheet('产品信息');
  const headerRow = sheet.getRow(1).values.slice(1);
  assert.equal(headerRow[0], '产品名称*');
  assert.ok(headerRow.includes('型号*'));
  assert.ok(headerRow.includes('对内命名'));
  assert.ok(headerRow.includes('客户名称'));
  assert.ok(headerRow.includes('法规信息版本'));
  assert.ok(!headerRow.includes('版本'));
  assert.ok(headerRow.includes(HAZARD_LABEL));
  assert.ok(headerRow.includes(OTHER_HAZARD_LABEL));
  assert.ok(headerRow.includes(MATERIAL_LABEL));
  assert.equal(headerRow.length, 35);
  assert.ok(!headerRow.includes('记录类型'));
  for (const label of OMITTED_LABELS) assert.ok(!headerRow.includes(label), `不应包含 ${label}`);
  assert.ok(!headerRow.some((label) => String(label).includes('JSON')));
  assert.ok(!headerRow.some((label) => label === undefined || String(label) === 'undefined'), '每个字段都必须有中文表头');
  assert.equal(sheet.getRow(2).getCell(1).value, null);

  const guideCells = [];
  workbook.getWorksheet('填写说明').eachRow((row) => {
    guideCells.push(String(row.getCell(1).value || ''));
    guideCells.push(String(row.getCell(2).value || ''));
  });
  assert.ok(guideCells.includes(SAMPLE_HEAD));
  assert.ok(guideCells.includes(HAZARD_LABEL));
  assert.ok(guideCells.includes(OTHER_HAZARD_LABEL));
  assert.ok(guideCells.includes('法规信息版本'));
  assert.ok(guideCells.includes('(EU) 2023/1542'), '示例应使用真实的法规信息版本默认值');
  assert.ok(guideCells.includes('多项数据的写法'));
  assert.ok(guideCells.includes('客户名称'));
  // 说明里必须给出可直接照抄的具体例子
  assert.ok(guideCells.some((text) => text.includes('六氟磷酸锂|LiPF₆|含有；铅|Pb|未检出')));
  assert.ok(guideCells.some((text) => text.includes('锂|2.48%；钴|1.12%；石墨|20%')));
});

test('产品模板预设值打底，Excel 填写的值覆盖模板', async () => {
  const workbook = createProductTemplate();
  const sheet = workbook.getWorksheet('产品信息');
  const headers = sheet.getRow(1).values.slice(1);
  const columnOf = (label) => headers.indexOf(label) + 1;
  const row = sheet.getRow(2);
  row.getCell(columnOf('产品名称*')).value = '聚合物锂离子电池';
  row.getCell(columnOf('型号*')).value = '1260110';
  row.getCell(columnOf('化学体系')).value = '';
  row.getCell(columnOf('对内命名')).value = '客户 A 版';
  row.getCell(columnOf('标准充电电流(C)')).value = '0.2';
  row.getCell(columnOf('充电温度范围(℃)')).value = '0-45';
  row.getCell(columnOf('厚度膨胀(%)')).value = '8';

  const templatePayload = {
    productName: '模板里的名称', model: 'TPL-001',
    chemistry: 'LiFePO4', internalName: '模板默认值',
    customSpecifications: [{ name: '防水等级', value: 'IP67' }],
    certifications: ['CE', 'RoHS'],
    safetyWarnings: { mode: 'list', items: [{ icon: null, text: '远离火源' }], html: '', images: [], texts: [] },
    notes: '模板备注',
  };
  const buffer = await workbook.xlsx.writeBuffer();
  const loaded = new ExcelJS.Workbook();
  await loaded.xlsx.load(buffer);
  const records = parseProductWorkbook(loaded, templatePayload);
  assert.equal(records.length, 1);
  const [record] = records;
  assert.equal(record.product_name, '聚合物锂离子电池');
  assert.equal(record.model, '1260110');
  assert.equal(record.chemistry, 'LiFePO4');
  assert.equal(record.internal_name, '客户 A 版');
  assert.equal(record.charge_current, '0.2C');
  assert.equal(record.charge_temp, '0℃～45℃');
  assert.equal(record.thickness_expansion, '≤8%');
  assert.deepEqual(JSON.parse(record.custom_specifications), [{ name: '防水等级', value: 'IP67' }]);
  assert.deepEqual(JSON.parse(record.certifications), ['CE', 'RoHS']);
  assert.equal(JSON.parse(record.safety_warnings).mode, 'list');
  assert.equal(record.notes, '模板备注');
});

test('有害物质与关键原材料按「；」分多项、「|」分项内多值导入', () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('产品信息');
  sheet.addRow(['产品名称*', '型号*', HAZARD_LABEL, MATERIAL_LABEL]);
  sheet.addRow(['完整写法', 'MULTI-001', '六氟磷酸锂|LiPF₆|含有；铅|Pb|未检出；镉|Cd|未检出', '锂|2.48%；钴|1.12%；石墨|20%']);
  sheet.addRow(['简写', 'MULTI-002', '铅|Pb；镉；汞', '石墨|20；铝|5%']);
  const records = parseProductWorkbook(workbook);
  assert.equal(records.length, 2);
  assert.deepEqual(JSON.parse(records[0].hazardous_substances), [
    { name: '六氟磷酸锂', formula: 'LiPF₆', result: '含有' },
    { name: '铅', formula: 'Pb', result: '未检出' },
    { name: '镉', formula: 'Cd', result: '未检出' },
  ]);
  assert.deepEqual(JSON.parse(records[0].raw_materials), [
    { name: '锂', percentage: 2.48 }, { name: '钴', percentage: 1.12 }, { name: '石墨', percentage: 20 },
  ]);
  assert.deepEqual(JSON.parse(records[1].hazardous_substances), [
    { name: '铅', formula: 'Pb' }, { name: '镉' }, { name: '汞' },
  ]);
  assert.deepEqual(JSON.parse(records[1].raw_materials), [
    { name: '石墨', percentage: 20 }, { name: '铝', percentage: 5 },
  ]);
});

test('有害物质（除铅镉汞以外）按「；」分多项、「|」分项内多值导入', () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('产品信息');
  sheet.addRow(['产品名称*', '型号*', OTHER_HAZARD_LABEL]);
  sheet.addRow(['新区块', 'OTHER-HAZ-001', '六氟磷酸锂|LiPF₆|含有；硫酸乙烯酯|DTD|未检出']);
  const records = parseProductWorkbook(workbook);
  assert.equal(records.length, 1);
  assert.deepEqual(JSON.parse(records[0].other_hazardous_substances), [
    { name: '六氟磷酸锂', formula: 'LiPF₆', result: '含有' },
    { name: '硫酸乙烯酯', formula: 'DTD', result: '未检出' },
  ]);
});

test('多项明细列留空时沿用产品模板里的预设值', () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('产品信息');
  sheet.addRow(['产品名称*', '型号*', HAZARD_LABEL, MATERIAL_LABEL]);
  sheet.addRow(['沿用模板', 'TPL-USE-001', '', '']);
  sheet.addRow(['自行填写', 'TPL-USE-002', '铅|Pb|含有', '锂|2%']);
  const records = parseProductWorkbook(workbook, {
    hazardousSubstances: [{ name: '模板物质', formula: 'X' }],
    rawMaterials: [{ name: '模板材料', percentage: 1 }],
  });
  assert.deepEqual(JSON.parse(records[0].hazardous_substances), [{ name: '模板物质', formula: 'X' }]);
  assert.deepEqual(JSON.parse(records[0].raw_materials), [{ name: '模板材料', percentage: 1 }]);
  assert.deepEqual(JSON.parse(records[1].hazardous_substances), [{ name: '铅', formula: 'Pb', result: '含有' }]);
  assert.deepEqual(JSON.parse(records[1].raw_materials), [{ name: '锂', percentage: 2 }]);
});

test('整行留空会跳过，产品名称和型号必须由 Excel 逐行提供', () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('产品信息');
  sheet.addRow(['产品名称*', '型号*']);
  sheet.addRow(['', '']);
  sheet.addRow(['缺型号产品', '']);
  assert.throws(
    () => parseProductWorkbook(workbook, { productName: '模板名', model: 'TPL-001' }),
    (error) => error.details?.some((item) => item.includes('第 3 行：产品名称和型号为必填项')),
  );
});

test('按中文表头定位列，列顺序变化不影响字段归属', () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('产品信息');
  sheet.addRow(['型号*', '产品名称*', '标准充电电流(C)']);
  sheet.addRow(['REORDER-01', '乱序产品', '0.2']);
  const [record] = parseProductWorkbook(workbook);
  assert.equal(record.model, 'REORDER-01');
  assert.equal(record.product_name, '乱序产品');
  assert.equal(record.charge_current, '0.2C');
});

test('空模板不导入，非本模板格式直接提示重新下载', () => {
  assert.throws(() => parseProductWorkbook(createProductTemplate()), /没有可导入的产品数据/);
  const outdated = new ExcelJS.Workbook();
  outdated.addWorksheet('zh').addRow(['记录类型', '产品名称*', '型号*']);
  assert.throws(() => parseProductWorkbook(outdated), /重新下载最新的导入模板/);
});
