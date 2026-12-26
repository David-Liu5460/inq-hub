// 上传签名图片的抠图：按「笔迹周围的纸面颜色」把笔迹从照片里分离出来，背景变透明。
// 纯像素计算，不依赖 canvas。手机拍照的纸面往往不是纯白（偏灰、有阴影、四角偏暗），
// 所以背景色不是固定取白色，而是把图分成小格、逐格估计，再平滑地过渡。

/** 与纸面颜色的深浅差小于这个值视为纸面（过滤照片噪点和纸纹）。 */
const NOISE_FLOOR = 24;
/** 背景色采样网格：横 16 格、纵 6 格。 */
const GRID_COLUMNS = 16;
const GRID_ROWS = 6;
/** 网格每格取这个分位的像素颜色当纸面：笔迹比纸面深，取偏亮的一侧不受密集笔迹影响。 */
const PAPER_QUANTILE = 0.85;
/** 某格估出的纸面色与周围格差这么多以上，视为被密集笔迹带偏，改用周围格的中位数。 */
const POLLUTED_CELL = 30;
/** 「笔迹」像素占到这个比例说明纸面估计不干净（纹理重、偏色），提高阈值只留最深的部分。 */
const DENSE_INK_RATIO = 0.4;
/** 小于这个面积的孤立色块当作灰尘、噪点去掉（点、撇等笔画在这个尺寸下远大于它）。 */
const SPECK_RATIO = 0.000025;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/** 一组数组的分位值（数组需已排序）。 */
const quantileOf = (sorted, quantile) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * quantile))] || 0;

/** 逐格估计纸面颜色并平滑，返回每个像素的背景色（RGB 交错存储）。 */
function estimateBackground(data, solid, width, height) {
  const columns = Math.min(GRID_COLUMNS, width);
  const rows = Math.min(GRID_ROWS, height);
  const cells = Array.from({ length: columns * rows }, () => []);
  for (let pixel = 0; pixel < width * height; pixel += 1) {
    if (!solid[pixel]) continue;
    const index = pixel * 4;
    const luminance = 0.299 * data[index] + 0.587 * data[index + 1] + 0.114 * data[index + 2];
    const x = pixel % width;
    const y = Math.floor(pixel / width);
    cells[Math.min(rows - 1, Math.floor(y / height * rows)) * columns + Math.min(columns - 1, Math.floor(x / width * columns))]
      .push([luminance, pixel]);
  }
  const grid = cells.map((list) => {
    if (!list.length) return null;
    list.sort((a, b) => a[0] - b[0]);
    const index = list[Math.floor(list.length * PAPER_QUANTILE)][1] * 4;
    return [data[index], data[index + 1], data[index + 2]];
  });
  // 个别格被密集笔迹带偏（与周围格明显不同）时，用周围格的中位数代替；正常的格保留自己的值
  const smooth = grid.map((color, cell) => {
    if (!color) return [255, 255, 255];
    const values = [[], [], []];
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        const x = (cell % columns) + dx;
        const y = Math.floor(cell / columns) + dy;
        const neighbor = x >= 0 && x < columns && y >= 0 && y < rows ? grid[y * columns + x] : null;
        if (neighbor) for (let channel = 0; channel < 3; channel += 1) values[channel].push(neighbor[channel]);
      }
    }
    const median = values.map((list) => { list.sort((a, b) => a - b); return list[Math.floor(list.length / 2)]; });
    const deviation = Math.sqrt(color.reduce((sum, value, channel) => sum + (value - median[channel]) ** 2, 0)) / Math.sqrt(3);
    return deviation > POLLUTED_CELL ? median : color;
  });
  // 像素落在两格之间按比例插值；图像边缘之外没有格，按最近的两个格线性外推（阴影渐变在边缘也不会留下一条边）
  const locate = (position, size, count) => {
    const grid = (position + 0.5) / size * count - 0.5;
    if (count < 2) return [0, 0];
    if (grid < 0) return [0, grid];
    if (grid > count - 2) return [count - 2, grid - (count - 2)];
    const index = Math.floor(grid);
    return [index, grid - index];
  };
  const background = new Float32Array(width * height * 3);
  const rowsAt = []; const columnsAt = [];
  for (let y = 0; y < height; y += 1) rowsAt[y] = locate(y, height, rows);
  for (let x = 0; x < width; x += 1) columnsAt[x] = locate(x, width, columns);
  for (let y = 0; y < height; y += 1) {
    const [y0, ty] = rowsAt[y];
    const y1 = y0 + 1;
    for (let x = 0; x < width; x += 1) {
      const [x0, tx] = columnsAt[x];
      const x1 = x0 + 1;
      for (let channel = 0; channel < 3; channel += 1) {
        const top = smooth[y0 * columns + x0][channel] * (1 - tx) + smooth[y0 * columns + x1][channel] * tx;
        const bottom = smooth[y1 * columns + x0][channel] * (1 - tx) + smooth[y1 * columns + x1][channel] * tx;
        background[(y * width + x) * 3 + channel] = top * (1 - ty) + bottom * ty;
      }
    }
  }
  return background;
}

/** 去掉面积太小的孤立色块（灰尘、纸张噪点）。 */
function removeSpeckles(data, width, height) {
  const total = width * height;
  const minArea = Math.max(6, Math.round(total * SPECK_RATIO));
  const labels = new Int32Array(total);
  const areas = [0];
  const stack = new Int32Array(total);
  let label = 0;
  for (let start = 0; start < total; start += 1) {
    if (!data[start * 4 + 3] || labels[start]) continue;
    label += 1;
    let top = 0;
    stack[top++] = start;
    labels[start] = label;
    let area = 0;
    while (top > 0) {
      const pixel = stack[--top];
      area += 1;
      const x = pixel % width;
      const neighbors = [pixel - width, pixel + width];
      if (x > 0) neighbors.push(pixel - 1);
      if (x < width - 1) neighbors.push(pixel + 1);
      for (const next of neighbors) {
        if (next < 0 || next >= total || labels[next] || !data[next * 4 + 3]) continue;
        labels[next] = label;
        stack[top++] = next;
      }
    }
    areas.push(area);
  }
  for (let pixel = 0; pixel < total; pixel += 1) {
    if (labels[pixel] && areas[labels[pixel]] < minArea) data[pixel * 4 + 3] = 0;
  }
}

/**
 * 就地处理一张图片的 RGBA 像素：纸面变全透明，笔迹保留原来的颜色（深色变实、边缘平滑）。
 * @param frame `{ data, width, height }`（canvas getImageData 的返回值）
 * @returns 笔迹的外接矩形 `{ left, top, width, height }`；没有识别到笔迹时返回 null
 */
export function cutOutSignature(frame, { noiseFloor = NOISE_FLOOR } = {}) {
  const { data, width, height } = frame;
  const total = width * height;
  if (!total) return null;
  // 原图里透明的像素（图片按比例缩进画布后两侧留空、或本身是透明底 PNG）不是纸面也不是笔迹，不参与估计
  const solid = new Uint8Array(total);
  for (let pixel = 0; pixel < total; pixel += 1) solid[pixel] = data[pixel * 4 + 3] >= 128 ? 1 : 0;
  const background = estimateBackground(data, solid, width, height);

  // 深浅度：与纸面颜色的差距（灰度差多少就是多少，彩色按三通道综合）
  const depthMap = new Float32Array(total);
  let inkCount = 0;
  for (let pixel = 0; pixel < total; pixel += 1) {
    const index = pixel * 4;
    if (!solid[pixel]) { data[index + 3] = 0; continue; }
    const dr = data[index] - background[pixel * 3];
    const dg = data[index + 1] - background[pixel * 3 + 1];
    const db = data[index + 2] - background[pixel * 3 + 2];
    depthMap[pixel] = Math.sqrt(dr * dr + dg * dg + db * db) / Math.sqrt(3);
    if (depthMap[pixel] >= noiseFloor) inkCount += 1;
  }
  if (!inkCount) return null;
  if (inkCount >= total * DENSE_INK_RATIO) {
    noiseFloor = Math.max(noiseFloor, quantileOf(Float32Array.from(depthMap).sort(), 1 - DENSE_INK_RATIO));
    inkCount = 0;
    for (let pixel = 0; pixel < total; pixel += 1) if (depthMap[pixel] >= noiseFloor) inkCount += 1;
    if (!inkCount) return null;
  }

  // 笔迹深度：笔迹像素深浅度的 70 分位，作为「实心笔迹」的参照；笔迹很淡时也留出最小落差
  const depths = new Float32Array(inkCount);
  let cursor = 0;
  for (let pixel = 0; pixel < total; pixel += 1) if (depthMap[pixel] >= noiseFloor) depths[cursor++] = depthMap[pixel];
  depths.sort();
  const inkDepth = clamp(quantileOf(depths, 0.7), noiseFloor + 40, 255);
  // 深度达到笔迹的六成就算完全实心，淡色笔迹也不会看起来发虚
  const fullOpacity = noiseFloor + (inkDepth - noiseFloor) * 0.6;

  let left = width; let top = height; let right = -1; let bottom = -1;
  for (let pixel = 0; pixel < total; pixel += 1) {
    const index = pixel * 4;
    const depth = depthMap[pixel];
    if (depth < noiseFloor) { data[index + 3] = 0; continue; }
    const alpha = Math.min(1, (depth - noiseFloor) / (fullOpacity - noiseFloor));
    // 按真实覆盖率把纸面颜色从像素里减掉，还原笔迹本来的颜色（照片里笔迹偏灰也能还原成深色）
    const coverage = Math.max(0.15, Math.min(1, depth / inkDepth));
    for (let channel = 0; channel < 3; channel += 1) {
      data[index + channel] = Math.round(clamp((data[index + channel] - background[pixel * 3 + channel] * (1 - coverage)) / coverage, 0, 255));
    }
    data[index + 3] = Math.round(alpha * 255);
    const x = pixel % width;
    const y = Math.floor(pixel / width);
    if (x < left) left = x;
    if (x > right) right = x;
    if (y < top) top = y;
    if (y > bottom) bottom = y;
  }
  // 外接矩形在去噪点之后重算，远处的灰尘点不会把签名框得偏小
  removeSpeckles(data, width, height);
  left = width; top = height; right = -1; bottom = -1;
  for (let pixel = 0; pixel < total; pixel += 1) {
    if (!data[pixel * 4 + 3]) continue;
    const x = pixel % width;
    const y = Math.floor(pixel / width);
    if (x < left) left = x;
    if (x > right) right = x;
    if (y < top) top = y;
    if (y > bottom) bottom = y;
  }
  if (right < 0) return null;
  return { left, top, width: right - left + 1, height: bottom - top + 1 };
}
