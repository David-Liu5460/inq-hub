import assert from 'node:assert/strict';
import test from 'node:test';
import { cutOutSignature } from '../../shared/signatureCutout.js';

const WIDTH = 96;
const HEIGHT = 32;

/** 生成一张图：每个像素的颜色由 background(x, y) 决定，再用 strokes 覆盖笔迹。 */
const paint = (background, strokes = []) => {
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let y = 0; y < HEIGHT; y += 1) {
    for (let x = 0; x < WIDTH; x += 1) {
      const [r, g, b] = background(x, y);
      const index = (y * WIDTH + x) * 4;
      data[index] = r; data[index + 1] = g; data[index + 2] = b; data[index + 3] = 255;
    }
  }
  for (const [x0, y0, x1, y1, color] of strokes) {
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) data.set([...color, 255], (y * WIDTH + x) * 4);
    }
  }
  return { data, width: WIDTH, height: HEIGHT };
};
const alphaAt = (frame, x, y) => frame.data[(y * WIDTH + x) * 4 + 3];
const colorAt = (frame, x, y) => [...frame.data.slice((y * WIDTH + x) * 4, (y * WIDTH + x) * 4 + 3)];
const SIGNATURE = [[20, 8, 60, 10, [30, 30, 30]], [40, 12, 42, 22, [30, 30, 30]]];

test('纯白底：纸面全透明，笔迹实心，外接矩形贴着笔迹', () => {
  const frame = paint(() => [255, 255, 255], SIGNATURE);
  const box = cutOutSignature(frame);
  assert.deepEqual(box, { left: 20, top: 8, width: 41, height: 15 });
  assert.equal(alphaAt(frame, 5, 5), 0);
  assert.equal(alphaAt(frame, 30, 9), 255);
  assert.equal(alphaAt(frame, 41, 18), 255);
});

test('手机照片：纸面偏灰、四角有阴影渐变，照样只留下笔迹', () => {
  const frame = paint((x, y) => {
    const shade = Math.round(60 * (x / WIDTH) * (y / HEIGHT));
    return [200 - shade, 202 - shade, 198 - shade];
  }, SIGNATURE);
  const box = cutOutSignature(frame);
  assert.deepEqual(box, { left: 20, top: 8, width: 41, height: 15 });
  assert.equal(alphaAt(frame, 0, 0), 0, '最暗的角落是纸面');
  assert.equal(alphaAt(frame, 95, 31), 0);
  assert.equal(alphaAt(frame, 60, 9), 255);
});

test('蓝色圆珠笔：还原成蓝色笔迹，而不是黑色或发灰', () => {
  const frame = paint(() => [250, 249, 247], [[10, 10, 80, 14, [40, 60, 170]]]);
  cutOutSignature(frame);
  const [r, g, b] = colorAt(frame, 40, 12);
  assert.ok(b > r + 60 && b > g + 40, `笔迹颜色 (${r}, ${g}, ${b}) 应保持蓝色`);
});

test('笔迹边缘（照片里发灰的抗锯齿边）还原成笔迹本来的颜色，半透明', () => {
  // 笔迹 40，纸面 200；边缘像素是两者的各一半
  const frame = paint(() => [200, 200, 200], [[10, 10, 80, 14, [40, 40, 40]]]);
  frame.data.set([120, 120, 120, 255], (12 * WIDTH + 81) * 4);
  cutOutSignature(frame);
  const [r] = colorAt(frame, 40, 12);
  assert.ok(r < 50, `笔迹核心保持深色，实际 R=${r}`);
  const [edge] = colorAt(frame, 81, 12);
  const alpha = alphaAt(frame, 81, 12);
  assert.ok(edge < 80, `边缘像素颜色应接近笔迹色，实际 R=${edge}`);
  assert.ok(alpha > 0 && alpha < 255, `边缘像素应半透明，实际 alpha=${alpha}`);
});

test('远处的灰尘、噪点被去掉，不参与外接矩形；签名上的点保留', () => {
  const frame = paint(() => [255, 255, 255], [
    ...SIGNATURE,
    [4, 4, 5, 5, [40, 40, 40]],       // 2×2 的噪点
    [90, 26, 91, 27, [40, 40, 40]],
    [55, 20, 57, 22, [30, 30, 30]],   // 3×3 的「点」
  ]);
  const box = cutOutSignature(frame);
  assert.deepEqual(box, { left: 20, top: 8, width: 41, height: 15 });
  assert.equal(alphaAt(frame, 4, 4), 0);
  assert.equal(alphaAt(frame, 91, 27), 0);
  assert.equal(alphaAt(frame, 56, 21), 255);
});

test('空白纸面没有笔迹时返回 null', () => {
  assert.equal(cutOutSignature(paint(() => [255, 255, 255])), null);
  assert.equal(cutOutSignature(paint(() => [120, 122, 119])), null);
});

test('图片比画布窄、两侧留透明空白：透明像素不算笔迹，外接矩形仍贴着签名', () => {
  const frame = paint(() => [228, 228, 226], SIGNATURE);
  for (let y = 0; y < HEIGHT; y += 1) {
    for (let x = 0; x < 10; x += 1) frame.data.set([0, 0, 0, 0], (y * WIDTH + x) * 4);
  }
  const box = cutOutSignature(frame);
  assert.deepEqual(box, { left: 20, top: 8, width: 41, height: 15 });
  assert.equal(colorAt(frame, 30, 9)[0], 30, '笔迹保持原来的颜色');
});
