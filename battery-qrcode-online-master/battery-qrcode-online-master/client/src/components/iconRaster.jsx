import React from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import IconGlyph from './IconGlyph';
import { findIcon } from './iconLibrary';
import { systemIconUrl } from '../../../shared/iconAssets.js';
import { FORBIDDEN_COLOR, FORBIDDEN_SIGN } from './forbiddenSign';

// 内置图标插入富文本 / 标签设计器前，先转成 PNG：合规符号直接取七牛上的原图（512×512，透明底），
// 自绘矢量图标离屏渲染成 256×256 PNG；这样公开页与标签画布只需要渲染普通 <img>，无需在 HTML 里保留 SVG/React 依赖。
const SIZE = 256;
const COLOR = '#1f3a2a';
const XML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&apos;', '"': '&quot;' };
const escapeXml = (text) => String(text).replace(/[&<>"']/g, (char) => XML_ESCAPES[char]);

function buildSvg(item) {
  const host = document.createElement('div');
  host.setAttribute('style', `position:fixed;left:-10000px;top:0;font-size:${SIZE}px;color:${COLOR}`);
  document.body.appendChild(host);
  const root = createRoot(host);
  flushSync(() => root.render(<IconGlyph item={item} size={SIZE} />));
  const svg = host.querySelector('svg');
  const text = (host.textContent || '').trim();
  let body = '';
  if (svg) {
    const inner = svg.innerHTML.replace(/currentColor/g, COLOR);
    // 与预览保持同一几何：按预览 svg 的 viewBox 把图形等比铺满 64×64 导出画布（留白由各图形的 viewBox / INSET 控制），
    // 不能整体再缩 6%——否则红圈与斜杠（按 64 坐标绘制）会和图形错位
    const [boxX, boxY, boxW, boxH] = (svg.getAttribute('viewBox') || '0 0 64 64').split(/\s+/).map(Number);
    const fit = 64 / Math.max(boxW, boxH);
    const offsetX = (64 - boxW * fit) / 2 - boxX * fit;
    const offsetY = (64 - boxH * fit) / 2 - boxY * fit;
    body = `<g transform="scale(${SIZE / 64}) translate(${offsetX} ${offsetY}) scale(${fit})">${inner}</g>`;
  } else if (text) {
    const fontSize = text.length <= 2 ? SIZE * 0.52 : text.length <= 4 ? SIZE * 0.34 : SIZE * 0.24;
    body = `<text x="${SIZE / 2}" y="${SIZE / 2}" font-family="Arial,Helvetica,sans-serif" font-weight="700" font-size="${fontSize}" fill="${COLOR}" text-anchor="middle" dominant-baseline="central">${escapeXml(text)}</text>`;
  }
  root.unmount();
  host.remove();
  if (!body) return null;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">${body}</svg>`;
}

const toPngFile = (canvas, name) => new Promise((resolve, reject) => {
  canvas.toBlob((blob) => (blob ? resolve(new File([blob], name, { type: 'image/png' })) : reject(new Error('图标生成失败'))), 'image/png');
});

/**
 * 加载七牛上的合规符号原图并画到 canvas。用 <img crossorigin> 而不是 fetch：页面的 CSP 只允许
 * 向同源发请求（connect-src 'self'），fetch 跨域会被浏览器拦截；图片加载走 img-src，CDN 已在白名单里，
 * 且 CDN 返回 Access-Control-Allow-Origin: *，带 crossorigin 后 canvas 不会被污染，可以导出。
 */
function loadImage(url) {
  return new Promise((resolve, reject) => {
    const picture = new Image();
    picture.crossOrigin = 'anonymous';
    picture.onload = () => resolve(picture);
    picture.onerror = () => reject(new Error('图标下载失败'));
    picture.src = url;
  });
}

/** 内置图标 → 可上传的 PNG 文件。 */
export async function iconToPngFile(item) {
  const image = item?.type === 'builtin' ? systemIconUrl(item.key) : '';
  if (image) {
    // 合规符号：七牛上的原图是 512×512、透明底 PNG，原尺寸重绘后导出，不缩放
    const picture = await loadImage(image);
    const canvas = document.createElement('canvas');
    canvas.width = picture.naturalWidth || SIZE;
    canvas.height = picture.naturalHeight || SIZE;
    canvas.getContext('2d').drawImage(picture, 0, 0);
    return toPngFile(canvas, `${item.key || 'icon'}.png`);
  }
  const markup = buildSvg(item);
  if (!markup) throw new Error('图标渲染失败');
  const picture = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`);
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const context = canvas.getContext('2d');
  context.drawImage(picture, 0, 0, SIZE, SIZE);
  if (findIcon(item.key)?.forbidden) {
    // 标准禁令标识：红圈 + 斜杠，与预览共用同一几何参数（forbiddenSign.js）
    const unit = SIZE / 64;
    const { cx, cy, r, strokeWidth, x1, y1, x2, y2 } = FORBIDDEN_SIGN;
    context.strokeStyle = FORBIDDEN_COLOR;
    context.lineWidth = strokeWidth * unit;
    context.lineCap = 'round';
    context.beginPath();
    context.arc(cx * unit, cy * unit, r * unit, 0, Math.PI * 2);
    context.stroke();
    context.beginPath();
    context.moveTo(x1 * unit, y1 * unit);
    context.lineTo(x2 * unit, y2 * unit);
    context.stroke();
  }
  return toPngFile(canvas, `${item.key || 'icon'}.png`);
}
