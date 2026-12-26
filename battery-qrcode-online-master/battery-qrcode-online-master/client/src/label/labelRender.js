// 按已保存的标签排版渲染：管理列表缩略图、二维码列表「打印标签」弹窗预览、列表页直接打印 / 导出 PDF。
// 排版页画布里正在编辑的元素不走这里（见 useLabelStudio）。
import api from '../api';
import { LABEL_LANGUAGES, TRACE_TYPES, labelLanguageOf, labelValues, sampleValues, traceIdsByType } from '../../../shared/labelModel.js';
import { LANGUAGE_OPTIONS } from '../../../shared/languages.js';
import { renderLabelPng } from './labelCanvas.js';
import { downloadLabelPdf, printLabels, safeFileName } from './labelExport.js';

const SILENT = { silent: true };

export { safeFileName };

/** 标签语言下拉的选项：产品信息里可翻译的字段、企业名称与地址按所选语言填入标签。 */
export const LABEL_LANGUAGE_OPTIONS = LABEL_LANGUAGES
  .map((code) => LANGUAGE_OPTIONS.find((item) => item.code === code))
  .filter(Boolean)
  .map((item) => ({ value: item.code, label: `${item.flag} ${item.label}` }));

/** 排版页产品下拉的展示名：子产品与主产品型号相同，用对内命名区分。 */
export const productOptionLabel = (product) => (product?.parentProductId
  ? `${product.model || '未填写型号'} · ${product.internalName || product.productName || '子产品'}`
  : `${product.model || '未填写型号'} · ${product.productName || ''}`);

/**
 * 追溯码 → 全部追溯链接映射 + 各维度（型号 / 批次 / 客户单号）分别该编码哪一个。
 * locked：锁定某一张二维码时（从二维码列表进入），无论二维码元素选了哪个维度，都编码这一张二维码的链接。
 */
export function traceContextOf(traces, { locked = false } = {}) {
  const list = Array.isArray(traces) ? traces : [];
  const only = locked ? list[0] : null;
  return {
    traceUrlById: Object.fromEntries(list.map((trace) => [trace.id, trace.url])),
    traceIdByType: only
      ? Object.fromEntries(TRACE_TYPES.map((item) => [item.value, only.id]))
      : traceIdsByType(list),
  };
}

/** 取某产品「产品追溯链接」二维码要用的追溯链接；没有产品或请求失败时为空（该二维码不画）。 */
export async function loadTraceContext(productId) {
  if (!productId) return traceContextOf([]);
  try {
    return traceContextOf(await api.get(`/labels/products/${productId}/traces`, SILENT));
  } catch {
    return traceContextOf([]);
  }
}

/**
 * 按产品信息渲染标签图片；没有产品时用示例值。
 * @param template 已保存的排版（需含 elements / widthMm / heightMm）
 * @param product  取占位符的产品档案；不传用示例值
 * @param traces   锁定某一张二维码时传 [该二维码]：「产品追溯链接」固定编码它的链接，不再按维度取该产品的其它二维码
 * @param company  当前企业的公开资料（GET /labels/company）：企业信息、联系方式类占位符的取值来源；不传时用示例值
 * @param serials  流水号列表：每个流水号一张；为空时只渲染一张
 * @param dpi      输出分辨率，打印用 300，缩略图可调低
 * @param language 标签的语言，只有中文（默认）和英文：product 需带有该语言的译文（接口 GET /labels/products?language=），没有英文译文的字段回退中文
 */
export async function renderTemplateImages(template, { product = null, company = null, traces = null, serials = [], dpi = 300, onProgress, language = 'zh' } = {}) {
  const usesTrace = template.elements.some((element) => element.type === 'qrcode' && element.qrMode === 'trace');
  const traceContext = traces
    ? traceContextOf(traces, { locked: true })
    : (product && usesTrace ? await loadTraceContext(product.id) : traceContextOf([]));
  const base = product ? labelValues(product, '', company, language) : sampleValues('', company, language);
  const rows = serials.length ? serials.map((sn) => ({ ...base, '{SN}': sn })) : [base];
  const page = { widthMm: template.widthMm, heightMm: template.heightMm };
  const images = [];
  for (let index = 0; index < rows.length; index += 1) {
    images.push(await renderLabelPng(template.elements, { ...page, values: rows[index], ...traceContext, dpi }));
    onProgress?.(index + 1, rows.length);
  }
  return images;
}

/**
 * 用已保存的排版生成一张标签并打印或导出 PDF。
 * @param traces 锁定某一张二维码时传 [该二维码]：「产品追溯链接」固定编码它的链接，不传则按维度取该产品的二维码
 */
export async function exportTemplate(template, { product = null, company = null, traces = null, mode = 'pdf', language = 'zh' } = {}) {
  const images = await renderTemplateImages(template, { product, company, traces, language });
  const page = { widthMm: template.widthMm, heightMm: template.heightMm };
  if (mode === 'print') printLabels(images, page);
  else await downloadLabelPdf(images, { ...page, filename: `${safeFileName(template.name)}.pdf` });
}

/** 取排版的完整内容（列表接口不带画布元素）。 */
export async function loadTemplateDetail(id) {
  return api.get(`/labels/${id}`, SILENT);
}
