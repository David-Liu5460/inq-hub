// 电子章去背景的像素处理：纯计算，不依赖浏览器，便于单元测试（图片的读取、缩放、裁剪见 DocStampPanel.jsx）。
/** 透明像素（alpha 低于此值）至少要占这么大的比例，才算透明底的图片：圆形印章四角透明，约占 21% */
export const MIN_TRANSPARENT_RATIO = 0.1;
export const TRANSPARENT_ALPHA = 24;
// 去背景时的颜色判断（与底色的色差）：不超过 BACKGROUND_SOLID 的视为底色，变成全透明；
// 超过 BACKGROUND_EDGE 的视为印章内容；两者之间是印章边缘的抗锯齿过渡，按比例变半透明
const BACKGROUND_SOLID = 45;
const BACKGROUND_EDGE = 170;
/** 四条边上至少这么大比例的像素颜色接近（或已经透明），才认为图片是白底 / 纯色底（或透明底），可以自动去背景 */
const MIN_PLAIN_BORDER_RATIO = 0.8;
// 被印章围起来的留白（如红色圆环内部）：连成一块、面积占全部像素的这么大比例以上，才当作背景去掉；
// 文字笔画之间的留白很小，保留
const MIN_HOLE_RATIO = 0.01;
const MIN_HOLE_PIXELS = 300;
/** 外部已经透明的图片（透明底 PNG）：内部留白按各通道都不低于这个值的像素（接近白色）估计 */
const NEAR_WHITE = 200;

/** 透明像素（alpha 低于 TRANSPARENT_ALPHA）占全部像素的比例。 */
export const transparentRatioOf = (frame) => {
  let transparent = 0;
  for (let i = 3; i < frame.data.length; i += 4) if (frame.data[i] < TRANSPARENT_ALPHA) transparent += 1;
  return transparent / (frame.width * frame.height);
};

/**
 * 把与底色接近的像素变透明：seeds 是出发点，从它们出发向四周「漫延」。
 * 与底色差别不超过 BACKGROUND_SOLID 的全透明，超过 BACKGROUND_EDGE 的（印章内容）不再向里走，
 * 两者之间是印章边缘的抗锯齿过渡，按比例变半透明。visited 记录已经处理过的像素。
 */
function eraseFrom(frame, background, visited, seeds) {
  const { width, height, data } = frame;
  const queue = [];
  for (const pixel of seeds) {
    if (visited[pixel]) continue;
    visited[pixel] = 1;
    queue.push(pixel);
  }
  for (let head = 0; head < queue.length; head += 1) {
    const pixel = queue[head];
    const distanceToBackground = Math.hypot(data[pixel * 4] - background[0], data[pixel * 4 + 1] - background[1], data[pixel * 4 + 2] - background[2]);
    // 颜色与底色差别很大：是印章内容，不再向里漫延
    if (distanceToBackground >= BACKGROUND_EDGE) continue;
    const alpha = distanceToBackground <= BACKGROUND_SOLID ? 0 : Math.round(255 * (distanceToBackground - BACKGROUND_SOLID) / (BACKGROUND_EDGE - BACKGROUND_SOLID));
    // 原本就透明的像素不要被重新填成半透明
    data[pixel * 4 + 3] = Math.min(data[pixel * 4 + 3], alpha);
    const x = pixel % width;
    const y = Math.floor(pixel / width);
    // 上下左右四个相邻像素继续处理
    for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const next = ny * width + nx;
      if (visited[next]) continue;
      visited[next] = 1;
      queue.push(next);
    }
  }
}

/**
 * 自动去掉白底 / 纯色底，直接改 frame 里的像素。
 * 1. 图片四条边是不透明的纯色（白底 JPG、盖章扫描件）：以边上的颜色为底色，从四周向内漫延去掉背景；
 * 2. 图片四条边已经透明（透明底 PNG）：不处理外部，只处理内部。
 * 两种情况都会把被印章围起来的大块留白（如红色圆环内部）一并去掉：电子章要盖在签名上面，
 * 这块留白不透明就会挡住签名。文字笔画之间的小块留白面积很小，保留不动。
 * 背景不是纯色（渐变、照片、印章贴边占了大部分边缘）时不处理，返回 false。
 */
export function removeBackground(frame) {
  const { width, height, data } = frame;
  const total = width * height;
  // 四条边上的像素序号（像素序号 = y × 宽 + x）
  const border = [];
  for (let x = 0; x < width; x += 1) border.push(x, (height - 1) * width + x);
  for (let y = 1; y < height - 1; y += 1) border.push(y * width, y * width + width - 1);
  const average = (pixels) => {
    const sum = [0, 0, 0];
    for (const pixel of pixels) {
      const i = pixel * 4;
      sum[0] += data[i];
      sum[1] += data[i + 1];
      sum[2] += data[i + 2];
    }
    return sum.map((value) => value / pixels.length);
  };
  const distance = (pixel, color) => Math.hypot(data[pixel * 4] - color[0], data[pixel * 4 + 1] - color[1], data[pixel * 4 + 2] - color[2]);
  const isOpaque = (pixel) => data[pixel * 4 + 3] >= TRANSPARENT_ALPHA;
  const transparentBorder = border.filter((pixel) => !isOpaque(pixel)).length >= border.length * MIN_PLAIN_BORDER_RATIO;
  let background;
  if (!transparentBorder) {
    // 先用全部边缘像素估一个底色，再看有多大比例的边缘像素接近它：比例太小说明背景不是纯色
    const guessed = average(border);
    const plainBorder = border.filter((pixel) => distance(pixel, guessed) < BACKGROUND_SOLID);
    if (plainBorder.length < border.length * MIN_PLAIN_BORDER_RATIO) return false;
    background = average(plainBorder);
  } else {
    // 外部已经透明，边上的颜色说明不了内部留白的颜色：内部留白按接近白色的不透明像素里最常见的那种估计
    const bins = new Map();
    for (let pixel = 0; pixel < total; pixel += 1) {
      const i = pixel * 4;
      if (!isOpaque(pixel) || data[i] < NEAR_WHITE || data[i + 1] < NEAR_WHITE || data[i + 2] < NEAR_WHITE) continue;
      const key = (data[i] >> 5) << 6 | (data[i + 1] >> 5) << 3 | (data[i + 2] >> 5);
      const bin = bins.get(key) || { count: 0, sum: [0, 0, 0] };
      bin.count += 1;
      bin.sum[0] += data[i];
      bin.sum[1] += data[i + 1];
      bin.sum[2] += data[i + 2];
      bins.set(key, bin);
    }
    // 内部没有接近白色的留白：没有可去掉的背景
    if (!bins.size) return true;
    const common = [...bins.values()].reduce((best, bin) => (bin.count > best.count ? bin : best));
    background = common.sum.map((value) => value / common.count);
  }
  const visited = new Uint8Array(total);
  if (!transparentBorder) eraseFrom(frame, background, visited, border);
  // 被印章围起来、上面没能处理到的留白：连成一块且面积足够大的，当作背景去掉
  const minHole = Math.max(MIN_HOLE_PIXELS, Math.round(total * MIN_HOLE_RATIO));
  const isPlain = (pixel) => isOpaque(pixel) && distance(pixel, background) <= BACKGROUND_SOLID;
  const seen = new Uint8Array(total);
  const component = [];
  const stack = [];
  for (let start = 0; start < total; start += 1) {
    if (seen[start] || visited[start] || !isPlain(start)) continue;
    seen[start] = 1;
    stack.length = 0;
    stack.push(start);
    component.length = 0;
    while (stack.length) {
      const pixel = stack.pop();
      component.push(pixel);
      const x = pixel % width;
      const y = Math.floor(pixel / width);
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const next = ny * width + nx;
        if (seen[next] || visited[next] || !isPlain(next)) continue;
        seen[next] = 1;
        stack.push(next);
      }
    }
    if (component.length >= minHole) eraseFrom(frame, background, visited, component);
  }
  return true;
}
