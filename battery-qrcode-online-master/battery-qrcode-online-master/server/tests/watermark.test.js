import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWatermarkSvg, defaultWatermarkText, watermarkStyle } from '../../shared/watermark.js';

test('水印默认内容取企业中英文名称', () => {
  assert.equal(defaultWatermarkText('硬蚂', 'HOTWAY'), '硬蚂 HOTWAY');
  assert.equal(defaultWatermarkText('硬蚂', null), '硬蚂');
  assert.equal(defaultWatermarkText('', 'HOTWAY'), 'HOTWAY');
  assert.equal(defaultWatermarkText(null, null), '');
});

test('水印 SVG 转义特殊字符且未开启时不返回样式', () => {
  const svg = decodeURIComponent(buildWatermarkSvg('A & B <C>'));
  assert.ok(svg.includes('A &amp; B &lt;C&gt;'));
  assert.ok(!svg.includes('alert'));
  assert.equal(watermarkStyle({ enabled: false, text: 'HOTWAY' }), null);
  assert.equal(watermarkStyle({ enabled: true, text: '  ' }), null);
});

test('开启水印时返回平铺背景样式', () => {
  const style = watermarkStyle({ enabled: true, text: 'HOTWAY' });
  assert.ok(style.backgroundImage.startsWith('url("data:image/svg+xml;utf8,'));
  assert.ok(decodeURIComponent(style.backgroundImage).includes('HOTWAY'));
});
