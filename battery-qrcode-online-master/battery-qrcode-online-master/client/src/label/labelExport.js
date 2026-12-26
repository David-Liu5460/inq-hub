// 标签导出：逐张渲染为 300dpi 图片后，下载为真实尺寸（mm）的 PDF，或调用浏览器打印。
// 大批量按 LIMITS.pdfPagesPerFile 分段：PDF 每段一个文件，打印每段一个窗口。
import { LIMITS } from '../../../shared/labelModel.js';
import { renderLabelPng } from './labelCanvas.js';

const EXPORT_DPI = 300;

export const safeFileName = (text) => String(text || 'label').replace(/[\\/:*?"<>|\s]+/g, '-').slice(0, 60) || 'label';

/** 把序列切成每段不超过 LIMITS.pdfPagesPerFile 的若干段。 */
export function chunkList(list, size = LIMITS.pdfPagesPerFile) {
  const chunks = [];
  for (let index = 0; index < list.length; index += size) chunks.push(list.slice(index, index + size));
  return chunks;
}

/** 批量导出的文件名：带首尾流水号，便于核对有没有漏印；分多段时再带段序号。 */
export function batchFileName(name, first, last, part = null) {
  const range = first === last ? safeFileName(first) : `${safeFileName(first)}-${safeFileName(last)}`;
  return `${safeFileName(name)}_${range}${part ? `_第${part}部分` : ''}.pdf`;
}

/** 批量渲染标签；rows 为每张标签的占位符取值（含流水号）。 */
export async function renderLabels({ elements, widthMm, heightMm, rows, traceUrlById, traceIdByType, onProgress }) {
  const images = [];
  // 逐张渲染，避免大批量时同时占用过多画布内存
  for (let index = 0; index < rows.length; index += 1) {
    images.push(await renderLabelPng(elements, { widthMm, heightMm, values: rows[index], traceUrlById, traceIdByType }));
    onProgress?.(index + 1, rows.length);
  }
  return images;
}

/** 下载 PDF：每页一张标签，页面尺寸即标签真实尺寸。 */
export async function downloadLabelPdf(images, { widthMm, heightMm, filename }) {
  const { jsPDF } = await import('jspdf');
  const orientation = widthMm >= heightMm ? 'landscape' : 'portrait';
  const pdf = new jsPDF({ unit: 'mm', format: [widthMm, heightMm], orientation, compress: true });
  images.forEach((image, index) => {
    if (index > 0) pdf.addPage([widthMm, heightMm], orientation);
    pdf.addImage(image, 'PNG', 0, 0, widthMm, heightMm);
  });
  pdf.save(filename);
}

/** 写入一个打印窗口：每页一张标签，页面尺寸与标签一致。 */
function fillPrintWindow(target, images, { widthMm, heightMm }) {
  const doc = target.document;
  doc.open();
  doc.write('<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>打印标签</title></head><body></body></html>');
  doc.close();
  const style = doc.createElement('style');
  const rule = (template) => template.replace('%width%', widthMm).replace('%height%', heightMm);
  style.textContent = [
    '@page { size: %width%mm %height%mm; margin: 0; }',
    'html, body { margin: 0; padding: 0; background: #fff; }',
    'img { display: block; width: %width%mm; height: %height%mm; break-after: page; page-break-after: always; }',
    'img:last-child { break-after: auto; page-break-after: auto; }',
  ].map(rule).join('\n');
  doc.head.appendChild(style);
  images.forEach((src) => {
    const image = doc.createElement('img');
    image.src = src;
    doc.body.appendChild(image);
  });
  // 等全部图片解码完成再调起打印，避免打出空白页
  Promise.all([...doc.images].map((image) => (image.complete ? null : new Promise((resolve) => {
    image.onload = resolve;
    image.onerror = resolve;
  })))).then(() => {
    target.focus();
    setTimeout(() => target.print(), 150);
  });
}

/**
 * 打开打印窗口。必须在点击事件里同步调用：图片是异步生成的，等生成完再开窗口会被浏览器拦截。
 * @returns {Window[]} 与段数一致的窗口，稍后用 fillPrintWindow 填充
 */
export function openPrintWindows(count, { widthMm, heightMm }) {
  const targets = [];
  for (let index = 0; index < count; index += 1) {
    const target = window.open('', '_blank');
    if (!target) {
      targets.forEach((item) => item.close());
      throw new Error('浏览器拦截了打印窗口，请允许本站弹出窗口后重试');
    }
    targets.push(target);
  }
  return targets;
}

/** 调用浏览器打印（单段）。 */
export function printLabels(images, page) {
  const [target] = openPrintWindows(1, page);
  if (target) fillPrintWindow(target, images, page);
}

export { fillPrintWindow };
