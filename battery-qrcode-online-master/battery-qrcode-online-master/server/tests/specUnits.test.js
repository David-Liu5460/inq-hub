import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { computeRatedEnergy, formatSpecValue, normalizeSpecValue, parseSpecValue } from '../../shared/specUnits.js';
import { formatPercentage, normalizePercentageInput, parsePercentage } from '../../shared/percentage.js';
import { createProductTemplate, parseProductWorkbook } from '../src/services/excel.js';

test('规格数值解析兼容已有带单位文本与公差写法', () => {
  assert.deepEqual(parseSpecValue('chargeCurrent', '0.2C'), { min: 0.2, max: null });
  assert.deepEqual(parseSpecValue('chargeCutoffVoltage', '4.2V'), { min: 4.2, max: null });
  assert.deepEqual(parseSpecValue('chargeCurrent', '0.2'), { min: 0.2, max: null });
  assert.deepEqual(parseSpecValue('thicknessExpansion', '≤8%'), { min: 8, max: null });
  assert.deepEqual(parseSpecValue('chargeTemp', '0℃～45℃'), { min: 0, max: 45 });
  assert.deepEqual(parseSpecValue('dischargeTemp', '-10℃～60℃'), { min: -10, max: 60 });
  assert.deepEqual(parseSpecValue('dischargeTemp', '-10-60'), { min: -10, max: 60 });
  // 公差写法展开为区间
  assert.deepEqual(parseSpecValue('storageTemp', '20±5℃'), { min: 15, max: 25 });
});

test('规格数值按字段固定单位格式化', () => {
  assert.equal(formatSpecValue('chargeCurrent', 0.2, null), '0.2C');
  assert.equal(formatSpecValue('chargeCutoffVoltage', 4.2, null), '4.2V');
  assert.equal(formatSpecValue('thicknessExpansion', 8, null), '≤8%');
  assert.equal(formatSpecValue('chargeTemp', 0, 45), '0℃～45℃');
  assert.equal(formatSpecValue('chargeTemp', 0, null), '0℃');
  assert.equal(formatSpecValue('chargeTemp', null, null), '');
});

test('导入文本统一补齐单位', () => {
  assert.equal(normalizeSpecValue('chargeCurrent', '0.2'), '0.2C');
  assert.equal(normalizeSpecValue('chargeCutoffVoltage', '4.2'), '4.2V');
  assert.equal(normalizeSpecValue('chargeCurrent', '0.2C'), '0.2C');
  assert.equal(normalizeSpecValue('chargeTemp', '0-45'), '0℃～45℃');
  assert.equal(normalizeSpecValue('storageTemp', '20±5'), '15℃～25℃');
  assert.equal(normalizeSpecValue('thicknessExpansion', '8'), '≤8%');
  assert.equal(normalizeSpecValue('chargeCurrent', ''), '');
});

test('质量占比支持单值与范围写法', () => {
  assert.deepEqual(parsePercentage('2.5'), { min: 2.5, max: 2.5, display: '2.5%' });
  assert.deepEqual(parsePercentage('1-5%'), { min: 1, max: 5, display: '1%～5%' });
  assert.deepEqual(parsePercentage('1～5'), { min: 1, max: 5, display: '1%～5%' });
  assert.equal(parsePercentage('含有'), null);
  assert.equal(normalizePercentageInput('2.5%%'), '2.5');
  assert.equal(formatPercentage('1~5'), '1%～5%');
  assert.equal(formatPercentage('2.5'), '2.5%');
});

test('Excel 模板表头带单位，缺单位的单元格导入时自动补齐', async () => {
  const workbook = createProductTemplate();
  const sheet = workbook.getWorksheet('产品信息');
  const headers = sheet.getRow(1).values.slice(1);
  assert.ok(headers.includes('标准充电电流(C)'));
  assert.ok(headers.includes('充电截止电压(V)'));
  assert.ok(headers.includes('放电截止电压(V)'));
  assert.ok(headers.includes('充电温度范围(℃)'));
  assert.ok(headers.includes('厚度膨胀(%)'));
  assert.ok(!headers.includes('记录类型'));

  const columnOf = (name) => headers.indexOf(name) + 1;
  const row = sheet.getRow(2);
  row.getCell(columnOf('产品名称*')).value = '单位示例产品';
  row.getCell(columnOf('型号*')).value = 'UNIT-001';
  row.getCell(columnOf('标准充电电流(C)')).value = '0.2';
  row.getCell(columnOf('充电温度范围(℃)')).value = '0-45';
  row.getCell(columnOf('厚度膨胀(%)')).value = '8';
  row.getCell(columnOf('关键原材料（名称|占比%）')).value = '锂|1-5%';
  const buffer = await workbook.xlsx.writeBuffer();
  const loaded = new ExcelJS.Workbook();
  await loaded.xlsx.load(buffer);
  const [record] = parseProductWorkbook(loaded);
  assert.deepEqual(JSON.parse(record.raw_materials), [{ name: '锂', percentage: '1-5' }]);
  assert.equal(record.charge_current, '0.2C');
  assert.equal(record.charge_temp, '0℃～45℃');
  assert.equal(record.thickness_expansion, '≤8%');
});

test('额定能量自动计算：标称电压 × 额定容量 ÷ 1000，保留两位小数', () => {
  assert.equal(computeRatedEnergy('3.7', '2600'), 9.62);
  assert.equal(computeRatedEnergy('3.2', '5000'), 16);
  assert.equal(computeRatedEnergy('3.85V', '3000mAh'), 11.55);
  assert.equal(computeRatedEnergy('7.4', '5,000'), 37);
  // 带公差、范围或文字说明的不计算，交给用户自己填
  assert.equal(computeRatedEnergy('3.7±0.2', '2600'), null);
  assert.equal(computeRatedEnergy('3.7', '4000（+5/-10）'), null);
  assert.equal(computeRatedEnergy('', '2600'), null);
  assert.equal(computeRatedEnergy('3.7', null), null);
});
