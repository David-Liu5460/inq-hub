// 内置合规符号生成脚本：从合规标志截图裁剪单个图标，输出 512px 透明底 PNG，并同步导出 SVG 源文件。
// 产物目录 shared/system-icons/：PNG 上传七牛后由 shared/iconAssets.js 引用；SVG 是可再编辑的矢量源。
//
// 两类来源：
//   黑白符号（--cm / --ref）：裁剪 → 二值化 → potrace 矢量化 → SVG → 512px PNG（黑色图案、透明底）；
//   彩色认证标志（--extra）：裁剪 → 白底转透明 → 保留原色放大到 512px（无 SVG）。
//
// 依赖（一次性，不进 package.json）：Node 20+、ImageMagick（magick）；黑白符号还需要 potrace
// （在任意临时目录 `npm i potrace` 后，用 NODE_PATH 指向该目录的 node_modules 运行）。
// 用法：NODE_PATH=/path/to/node_modules node scripts/system-icons/build.mjs --cm <CM 截图> --ref <规范标识参考图> --extra <彩色认证标志截图>
// 三个参数都可选，只传需要重新生成的来源。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const args = Object.fromEntries(process.argv.slice(2).map((arg, index, all) => (arg.startsWith('--') ? [arg.slice(2), all[index + 1]] : null)).filter(Boolean));
const CM = args.cm; // 1080×608：CM Batteries 合规标志（10 个，清晰度高）
const REF = args.ref; // 344×350：16 格规范标识参考图（CE / RoHS / CB / UKCA 用上面高清版本）
const EXTRA = args.extra; // 914×754：彩色认证标志（CNAS、MA、ISO、FCC、CCC 等 + CE / CB / UL / UN38.3 / REACH / RoHS / WEEE 彩色版）
if (!CM && !REF && !EXTRA) { console.error('用法：node scripts/system-icons/build.mjs [--cm <截图>] [--ref <参考图>] [--extra <彩色认证标志>]'); process.exit(1); }

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT_SVG = path.join(root, 'shared/system-icons/svg');
const OUT_PNG = path.join(root, 'shared/system-icons/png');
const TMP = fs.mkdtempSync('/tmp/system-icons-');

const col = (index) => [12, 96, 180, 262][index];
const row = (index) => [14, 98, 184, 262][index];
const tile = (c, r) => [col(c), row(r), 68, 70];
// key → [来源图, 裁剪区域 x,y,w,h, 放大倍数]
const ICONS = {
  // --- CM Batteries 截图（高清） ---
  un383: [CM, 40, 165, 180, 150, 4], iec62133: [CM, 248, 168, 150, 152, 4], cb: [CM, 450, 172, 235, 152, 4],
  kc: [CM, 712, 168, 108, 156, 4], pse: [CM, 888, 172, 150, 152, 4], ce: [CM, 18, 382, 205, 142, 4],
  reach: [CM, 248, 376, 190, 152, 4], rohs: [CM, 478, 382, 152, 142, 4], ukca: [CM, 700, 376, 142, 164, 4], ul: [CM, 884, 382, 160, 152, 4],
  // --- 参考图（16 格；CE / RoHS / CB / UKCA 取上面高清版本，警告文字一格不是图标，跳过） ---
  weee: [REF, ...tile(2, 0), 8], 'contains-lead': [REF, ...tile(3, 0), 8],
  'keep-out-of-reach': [REF, ...tile(0, 1), 8], 'separate-collection': [REF, ...tile(1, 1), 8], 'no-fire': [REF, ...tile(2, 1), 8], recycle: [REF, ...tile(3, 1), 8],
  warning: [REF, ...tile(3, 2), 8],
  caution: [REF, ...tile(0, 3), 8], 'separate-collection-bar': [REF, ...tile(1, 3), 8], extinguisher: [REF, ...tile(2, 3), 8], 'battery-collection': [REF, ...tile(3, 3), 8],
};
// 彩色认证标志（4 行 × 4~5 列）：key → [裁剪区域 x,y,w,h]
const COLOR_ICONS = {
  'ilac-mra': [0, 5, 165, 165], cnas: [215, 25, 150, 130], ma: [440, 30, 210, 130], iso: [680, 20, 195, 160],
  'reach-color': [0, 195, 160, 160], fcc: [185, 215, 145, 120], ccc: [335, 205, 165, 135], 'ce-color': [530, 220, 175, 120], 'cb-color': [715, 225, 190, 120],
  saa: [0, 395, 172, 120], sgs: [174, 405, 180, 85], 'ul-color': [360, 365, 155, 155], 'weee-color': [545, 380, 135, 135], 'un383-color': [715, 395, 165, 85],
  cpc: [10, 580, 150, 112], bluetooth: [185, 595, 175, 65], gs: [395, 590, 130, 100], en71: [555, 585, 130, 130], 'rohs-color': [715, 565, 199, 185],
};

const VIEW = 64; // 与页面其它矢量图标一致的 viewBox
const PAD = 0.1; // 四周留白占边长比例
const PNG_SIZE = 512; // 标签按 10mm 宽插入时约 1300dpi，印刷足够清晰
const WHITE_FUZZ = '12%'; // 彩色标志白底转透明时的容差（吸收 JPEG 压缩噪点）
const sh = (cmd, options) => execFileSync(cmd, options, { encoding: 'utf8' });

fs.mkdirSync(OUT_PNG, { recursive: true });

// ---------- 黑白符号 ----------
const mono = Object.entries(ICONS).filter(([, [src]]) => src);
if (mono.length) {
  fs.mkdirSync(OUT_SVG, { recursive: true });
  let potrace;
  try { potrace = createRequire(import.meta.url)('potrace'); } catch {
    console.error('缺少 potrace：请先在临时目录执行 `npm i potrace`，再用 NODE_PATH=<该目录>/node_modules 运行本脚本');
    process.exit(1);
  }
  const trace = (file, options) => new Promise((resolve, reject) => potrace.trace(file, options, (error, svg) => (error ? reject(error) : resolve(svg))));
  for (const [key, [src, x, y, w, h, zoom]] of mono) {
    const trimmed = path.join(TMP, `${key}.png`);
    // 放大后再二值化，边缘锯齿更细；输出普通 RGB PNG（potrace 的图片库不认 ImageMagick 的灰度格式）
    sh('magick', [src, '-crop', `${w}x${h}+${x}+${y}`, '+repage', '-filter', 'Lanczos', '-resize', `${zoom * 100}%`, '-colorspace', 'Gray',
      '-threshold', '55%', '-trim', '+repage', '-type', 'TrueColor', '-alpha', 'off', '-depth', '8', '-define', 'png:color-type=2', '-strip', trimmed]);
    const [tw, th] = sh('magick', ['identify', '-format', '%w %h', trimmed]).split(' ').map(Number);
    const svg = await trace(trimmed, { color: '#000', background: 'transparent', turdSize: 25, optTolerance: zoom >= 8 ? 1.2 : 0.4, threshold: 128 });
    const paths = (svg.match(/<path [^>]*\/>/g) || []).join('');
    // 图形等比缩放到 (1 - 2*PAD) * VIEW，居中
    const scale = ((1 - 2 * PAD) * VIEW) / Math.max(tw, th);
    const dx = (VIEW - tw * scale) / 2;
    const dy = (VIEW - th * scale) / 2;
    const out = `<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 ${VIEW} ${VIEW}"><g transform="translate(${dx.toFixed(3)} ${dy.toFixed(3)}) scale(${scale.toFixed(5)})">${paths}</g></svg>`;
    const svgFile = path.join(OUT_SVG, `${key}.svg`);
    fs.writeFileSync(svgFile, out);
    const pngFile = path.join(OUT_PNG, `${key}.png`);
    sh('magick', ['-background', 'none', svgFile, '-resize', `${PNG_SIZE}x${PNG_SIZE}`, '-gravity', 'center', '-extent', `${PNG_SIZE}x${PNG_SIZE}`,
      '-define', 'png:color-type=6', '-depth', '8', pngFile]);
    console.log(key.padEnd(24), `svg ${(out.length / 1024).toFixed(1)}KB`.padEnd(12), `png ${(fs.statSync(pngFile).size / 1024).toFixed(1)}KB`);
  }
}

// ---------- 彩色认证标志 ----------
for (const [key, [x, y, w, h]] of Object.entries(COLOR_ICONS)) {
  if (!EXTRA) break;
  const pngFile = path.join(OUT_PNG, `${key}.png`);
  // 白底转透明：从四角洪水填充，只去掉与外界连通的背景，标志内部的白色（文字、圆内底色）保留
  const flood = ['-alpha', 'set', '-fuzz', WHITE_FUZZ, '-fill', 'none',
    '-draw', 'alpha 0,0 floodfill', '-draw', `alpha ${w - 1},0 floodfill`, '-draw', `alpha 0,${h - 1} floodfill`, '-draw', `alpha ${w - 1},${h - 1} floodfill`];
  const cropped = path.join(TMP, `${key}.png`);
  sh('magick', [EXTRA, '-crop', `${w}x${h}+${x}+${y}`, '+repage', ...flood, '-trim', '+repage', cropped]);
  const [tw, th] = sh('magick', ['identify', '-format', '%w %h', cropped]).split(' ').map(Number);
  const side = Math.max(tw, th);
  // 先补成正方形再等比放大到 (1 - 2*PAD) * PNG_SIZE，四周留白，最后居中到 PNG_SIZE
  const inner = Math.round(PNG_SIZE * (1 - 2 * PAD));
  sh('magick', [cropped, '-background', 'none', '-gravity', 'center', '-extent', `${side}x${side}`, '-filter', 'Lanczos', '-resize', `${inner}x${inner}`,
    '-unsharp', '0x0.6+0.3+0', '-background', 'none', '-gravity', 'center', '-extent', `${PNG_SIZE}x${PNG_SIZE}`, '-define', 'png:color-type=6', '-depth', '8', pngFile]);
  console.log(key.padEnd(24), 'color'.padEnd(12), `png ${(fs.statSync(pngFile).size / 1024).toFixed(1)}KB`);
}

fs.rmSync(TMP, { recursive: true, force: true });
console.log(`完成：黑白符号 ${mono.length} 个，彩色认证标志 ${EXTRA ? Object.keys(COLOR_ICONS).length : 0} 个 → shared/system-icons/`);
