import test from 'node:test';
import assert from 'node:assert/strict';
import QRCode from 'qrcode';
import { qrDxf, qrSvg } from '../src/services/qrVector.js';

const URL = 'https://example.com/trace/ABC123';

test('SVG 是矢量：含 svg 根元素与 path/rect，不是 PNG base64', async () => {
  const svg = await qrSvg(URL);
  assert.match(svg, /^<svg[\s>]/);
  assert.match(svg, /<(path|rect)\b/);
  assert.doesNotMatch(svg, /data:image\/png|base64/);
  assert.match(svg, /viewBox=/);
});

test('DXF 是合法的 R2000 文本，单位为毫米', () => {
  const dxf = qrDxf(URL);
  assert.match(dxf, /^0\nSECTION\n/);
  assert.match(dxf, /\$ACADVER\n1\nAC1015/);
  assert.match(dxf, /\$INSUNITS\n70\n4/);
  assert.ok(dxf.endsWith('0\nENDSEC\n0\nEOF\n'));
});

test('DXF 的黑色方块数与二维码矩阵一致，坐标落在留白内', () => {
  const dxf = qrDxf(URL);
  const { modules } = QRCode.create(URL, { errorCorrectionLevel: 'M' });
  const dark = Array.from(modules.data).filter(Boolean).length;
  const polylines = dxf.split('\n').filter((line) => line === 'LWPOLYLINE').length;
  assert.equal(polylines, dark);

  const total = modules.size + 8;
  const coords = [...dxf.matchAll(/^10\n([\d.]+)\n20\n([\d.]+)$/gm)].map((m) => [Number(m[1]), Number(m[2])]);
  assert.ok(coords.length === dark * 4);
  for (const [x, y] of coords) {
    assert.ok(x >= 4 && x <= total - 4);
    assert.ok(y >= 4 && y <= total - 4);
  }
});

test('同一链接输出稳定，幂等', async () => {
  assert.equal(await qrSvg(URL), await qrSvg(URL));
  assert.equal(qrDxf(URL), qrDxf(URL));
});
