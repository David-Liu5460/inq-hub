import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { createProductExportWorkbook, parseExportIds, pickPrimaryTrace } from '../src/services/productExport.js';

test('批量导出 ID 解析去重、过滤非法值并限制单次数量', () => {
  assert.deepEqual(parseExportIds(' 3,1,3,abc,-2,0,,5 '), [3, 1, 5]);
  assert.throws(() => parseExportIds(''), /勾选/);
  const many = Array.from({ length: 250 }, (_, index) => index + 1).join(',');
  assert.equal(parseExportIds(many).length, 200);
});

test('产品主二维码优先型号码，无二维码时返回 null', () => {
  const traces = [{ id: 1, type: 'batch' }, { id: 2, type: 'model' }, { id: 3, type: 'order' }];
  assert.equal(pickPrimaryTrace(traces).id, 2);
  assert.equal(pickPrimaryTrace([]), null);
});

test('导出表包含可点击公开链接与嵌入的二维码图片', async () => {
  const products = [
    { id: 1, product_name: '聚合物锂电池', model: '1260110', batch_no: 'B1', customer_order_no: 'PO1', status: 'published' },
    { id: 2, product_name: '无码产品', model: 'X1', status: 'draft' },
  ];
  const traces = [
    { id: 11, product_id: 1, company_id: 1, type: 'batch', trace_value: 'B1', token: 'tokA', short_link_enabled: 1 },
    { id: 12, product_id: 1, company_id: 1, type: 'model', trace_value: '1260110', token: 'tokB', short_link_enabled: 0 },
  ];
  const workbook = await createProductExportWorkbook({ products, traces, appUrl: 'https://example.com/' });
  const summary = workbook.getWorksheet('产品清单');
  const detail = workbook.getWorksheet('二维码明细');

  const origin = process.env.SHORT_LINK_ORIGIN || process.env.APP_URL || 'http://localhost:5173';
  // 开启短链接的二维码：短链接可点击，并带一张短链二维码图片；未开启的显示提示文字
  assert.equal(detail.getCell('F2').value.hyperlink, `${origin}/t/1/1/11`);
  assert.equal(detail.getCell('F3').value, '未开启短链接');
  assert.equal(detail.getCell('F3').hyperlink, undefined);
  assert.equal(detail.getImages().filter((image) => image.range.tl.col === 6).length, 1);
  assert.equal(summary.getCell('H2').value.hyperlink, 'https://example.com/trace/tokB');
  assert.equal(summary.getCell('G2').value, 2);
  assert.equal(summary.getCell('H3').value, '未生成二维码');
  assert.equal(summary.getCell('F2').value, '已发布');
  assert.equal(summary.getImages().length, 1);
  assert.equal(detail.getCell('D2').value.hyperlink, 'https://example.com/trace/tokA');
  assert.equal(detail.getCell('B2').value, '生产批次号');
  assert.equal(detail.getImages().length, 3);

  // 写回后再读回，确认 xlsx 结构与内嵌图片有效
  const buffer = await workbook.xlsx.writeBuffer();
  const reloaded = new ExcelJS.Workbook();
  await reloaded.xlsx.load(buffer);
  assert.equal(reloaded.getWorksheet('产品清单').getImages().length, 1);
  assert.equal(reloaded.getWorksheet('二维码明细').getImages().length, 3);
});
