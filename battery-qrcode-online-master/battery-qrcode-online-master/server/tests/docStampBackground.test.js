import assert from 'node:assert/strict';
import test from 'node:test';

import { MIN_TRANSPARENT_RATIO, removeBackground, transparentRatioOf } from '../../client/src/components/docStampBackground.js';

const WHITE = [255, 255, 255];
const RED = [200, 20, 20];
const OPAQUE = 255;
const CLEAR = 0;

/** 生成一张 width × height 的图片数据，paint(x, y) 返回 [r, g, b, a]。 */
const frameOf = (width, height, paint) => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [r, g, b, a] = paint(x, y);
      data.set([r, g, b, a], (y * width + x) * 4);
    }
  }
  return { width, height, data };
};
const pixelOf = (frame, x, y) => [...frame.data.slice((y * frame.width + x) * 4, (y * frame.width + x) * 4 + 4)];

/** 200 × 200 的红色圆章：外圈是粗红线，正中一颗红五角星大小的实心圆，其余是白色。 */
const stamp = (x, y, exteriorAlpha) => {
  const dx = x - 100;
  const dy = y - 100;
  const radius = Math.hypot(dx, dy);
  // 外圈红线（半径 80~88）和中心的实心圆（半径 18）；两者之间是印章内部的留白
  const ink = (radius >= 80 && radius <= 88) || radius <= 18;
  return ink ? [...RED, OPAQUE] : [...WHITE, radius > 88 ? exteriorAlpha : OPAQUE];
};

test('白底的圆章：外部和圆章内部的留白都变透明，红线保持不透明', () => {
  const frame = frameOf(200, 200, (x, y) => stamp(x, y, OPAQUE));
  assert.ok(transparentRatioOf(frame) < MIN_TRANSPARENT_RATIO, '处理前是白底图片');
  assert.equal(removeBackground(frame), true);
  // 圆章外部的白底
  assert.equal(pixelOf(frame, 5, 5)[3], CLEAR);
  // 圆章内部（外圈与中心实心圆之间）：电子章盖在签名上时，这里要透出签名
  assert.equal(pixelOf(frame, 140, 100)[3], CLEAR, '圆章内部的留白应透明');
  assert.equal(pixelOf(frame, 100, 140)[3], CLEAR, '圆章内部的留白应透明');
  // 印章内容
  assert.equal(pixelOf(frame, 100 + 84, 100)[3], OPAQUE, '外圈红线保持不透明');
  assert.equal(pixelOf(frame, 100, 100)[3], OPAQUE, '中心图案保持不透明');
  assert.ok(transparentRatioOf(frame) > 0.8);
});

test('文字笔画之间的小块留白面积很小，不当作背景去掉', () => {
  // 100 × 100 的图片：白色外部，中间一个 60 × 60 的红色方块，方块里有一个 6 × 6 的白点（笔画间的留白）
  const frame = frameOf(100, 100, (x, y) => {
    const inside = x >= 20 && x < 80 && y >= 20 && y < 80;
    const dot = x >= 47 && x < 53 && y >= 47 && y < 53;
    return inside && !dot ? [...RED, OPAQUE] : [...WHITE, OPAQUE];
  });
  assert.equal(removeBackground(frame), true);
  assert.equal(pixelOf(frame, 2, 2)[3], CLEAR, '外部白底透明');
  assert.equal(pixelOf(frame, 50, 50)[3], OPAQUE, '小块留白保留');
  assert.equal(pixelOf(frame, 30, 30)[3], OPAQUE, '红色内容保留');
});

test('同一个方块里的留白足够大时去掉', () => {
  // 红色方框（边宽 6）围出 48 × 48 的留白，占全部像素的 23%
  const frame = frameOf(100, 100, (x, y) => {
    const inside = x >= 20 && x < 80 && y >= 20 && y < 80;
    const inner = x >= 26 && x < 74 && y >= 26 && y < 74;
    return inside && !inner ? [...RED, OPAQUE] : [...WHITE, OPAQUE];
  });
  assert.equal(removeBackground(frame), true);
  assert.equal(pixelOf(frame, 50, 50)[3], CLEAR, '方框内部的留白透明');
  assert.equal(pixelOf(frame, 23, 50)[3], OPAQUE, '方框保留');
});

test('外部已经透明的 PNG：只去掉圆章内部的留白，不动外部与印章内容', () => {
  const frame = frameOf(200, 200, (x, y) => stamp(x, y, CLEAR));
  assert.ok(transparentRatioOf(frame) > MIN_TRANSPARENT_RATIO);
  assert.equal(removeBackground(frame), true);
  assert.equal(pixelOf(frame, 140, 100)[3], CLEAR, '圆章内部的留白透明');
  assert.equal(pixelOf(frame, 100 + 84, 100)[3], OPAQUE, '外圈红线保持不透明');
  assert.equal(pixelOf(frame, 100, 100)[3], OPAQUE, '中心图案保持不透明');
});

test('背景不是纯色（渐变）时不处理', () => {
  const frame = frameOf(100, 100, (x) => [x * 2, x * 2, x * 2, OPAQUE]);
  const before = [...frame.data];
  assert.equal(removeBackground(frame), false);
  assert.deepEqual([...frame.data], before);
});
