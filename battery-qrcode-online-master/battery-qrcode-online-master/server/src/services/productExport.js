import ExcelJS from 'exceljs';
import QRCode from 'qrcode';
import { DIMENSION_LABEL } from './traceDimension.js';
import { DEFAULT_PARENT_INTERNAL_NAME } from './products.js';
import { shortLinkUrl } from './shortLinks.js';
import { HttpError } from '../utils.js';

const MAX_PRODUCTS = 200;
/**
 * 单次导出的二维码图片上限。明细行不裁剪（每个产品的二维码全部导出），
 * 图片总数超过上限时整单拒绝并提示分批，避免生成一个打不开的 Excel，也避免悄悄丢图。
 */
export const MAX_EXPORT_IMAGES = 5000;
const QR_SIZE = 96;
const QR_OPTIONS = { type: 'png', width: 240, margin: 1, errorCorrectionLevel: 'M', color: { dark: '#14251D', light: '#FFFFFF' } };
const STATUS_LABEL = { draft: '草稿', pending: '待发布', published: '已发布' };

/** 解析批量导出的产品 ID：去重、过滤非法值、限制单次数量，避免 URL 过长与二维码生成过多。 */
export function parseExportIds(raw, limit = MAX_PRODUCTS) {
  const ids = [...new Set(String(raw || '').split(',')
    .map((item) => Number(item.trim()))
    .filter((id) => Number.isSafeInteger(id) && id > 0))].slice(0, limit);
  if (!ids.length) throw new HttpError(400, '请先勾选要导出的产品');
  return ids;
}

/** 产品主二维码：型号码优先，否则取最早生成的一张。 */
export function pickPrimaryTrace(traces) {
  return traces.find((item) => item.type === 'model') || traces[0] || null;
}

function publicUrl(appUrl, token) {
  return `${String(appUrl || '').replace(/\/+$/, '')}/trace/${token}`;
}

/** 这张二维码的短链接地址；没有开启短链接时返回空字符串。域名随企业（已验证企业域名优先）。 */
function shortUrlOf(trace, shortLinkOrigin) {
  if (Number(trace.short_link_enabled) !== 1) return '';
  return shortLinkUrl(Number(trace.company_id), Number(trace.product_id), Number(trace.id), shortLinkOrigin);
}

function sheetHeader(sheet, columns) {
  sheet.columns = columns;
  sheet.getRow(1).height = 26;
  sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF17634A' } };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
}

function setLink(row, column, url) {
  const cell = row.getCell(column);
  cell.value = { text: url, hyperlink: url };
  cell.font = { color: { argb: 'FF17634A' }, underline: true };
}

/** 一次性生成并锚定所有二维码图片，避免逐行 await 拖慢导出。 */
async function addQrImages(workbook, targets) {
  if (!targets.length) return;
  const buffers = await Promise.all(targets.map((item) => QRCode.toBuffer(item.url, QR_OPTIONS)));
  buffers.forEach((buffer, index) => {
    const imageId = workbook.addImage({ buffer, extension: 'png' });
    const { sheet, row, column } = targets[index];
    sheet.addImage(imageId, {
      tl: { col: column - 1, row: row - 1 },
      ext: { width: QR_SIZE, height: QR_SIZE },
    });
  });
}

/**
 * 产品批量导出：主表一行一个产品（可点击公开链接 + 主二维码图片），
 * 明细表一行一张二维码，每个产品的二维码全部导出；开启了短链接的二维码同时导出短链接和短链二维码。
 * 勾选主产品时连同它的子产品一起导出（调用方已把子产品并入 products），所以主表有「产品层级 / 所属主产品」两列；
 * 父产品与子产品型号往往相同，另加「对内命名」一列用于区分。新增列都放在原列之后，不改变原有列的位置。
 */
export async function createProductExportWorkbook({ products, traces, appUrl, shortLinkOrigin = null }) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = '硬蚂电池追溯查询服务';
  const byProduct = new Map();
  for (const trace of traces) {
    const key = Number(trace.product_id ?? trace.productId);
    if (!byProduct.has(key)) byProduct.set(key, []);
    byProduct.get(key).push(trace);
  }

  const summary = workbook.addWorksheet('产品清单');
  sheetHeader(summary, [
    { header: '序号', key: 'index', width: 8 },
    { header: '产品名称', key: 'productName', width: 28 },
    { header: '型号', key: 'model', width: 22 },
    { header: '批次号', key: 'batchNo', width: 20 },
    { header: '客户单号', key: 'customerOrderNo', width: 20 },
    { header: '状态', key: 'status', width: 12 },
    { header: '二维码数量', key: 'traceCount', width: 14 },
    { header: '公开链接', key: 'url', width: 48 },
    { header: '二维码', key: 'qrcode', width: 16 },
    { header: '对内命名', key: 'internalName', width: 18 },
    { header: '产品层级', key: 'level', width: 10 },
    { header: '所属主产品', key: 'owner', width: 40 },
    { header: '客户名称', key: 'customerName', width: 18 },
  ]);

  const detail = workbook.addWorksheet('二维码明细');
  sheetHeader(detail, [
    { header: '产品型号', key: 'model', width: 22 },
    { header: '二维码类型', key: 'type', width: 16 },
    { header: '追溯值', key: 'value', width: 26 },
    { header: '公开链接', key: 'url', width: 48 },
    { header: '二维码', key: 'qrcode', width: 16 },
    { header: '短链接', key: 'shortUrl', width: 40 },
    { header: '短链二维码', key: 'shortQrcode', width: 16 },
    { header: '对内命名', key: 'internalName', width: 18 },
    { header: '产品层级', key: 'level', width: 10 },
    { header: '所属主产品', key: 'owner', width: 40 },
    { header: '客户名称', key: 'customerName', width: 18 },
  ]);

  const productNameOf = new Map(products.map((item) => [Number(item.id), item.product_name ?? item.productName ?? '']));
  const modelOf = new Map(products.map((item) => [Number(item.id), item.model || '']));
  const internalNameOf = new Map(products.map((item) => [Number(item.id), item.internal_name ?? item.internalName ?? '']));
  /** 「主产品」或「子产品」：按是否有所属主产品判断。 */
  const levelOf = (product) => (product.parent_product_id ?? product.parentProductId) ? '子产品' : '主产品';
  /**
   * 子产品所属的主产品：「对内命名 · 型号 · 名称」，主产品自身留空。
   * 主产品没改过对内命名时（仍是默认的「主产品」）不显示这一段，避免写成「主产品 · 型号 · 名称」。
   */
  const ownerLabelOf = (product) => {
    const parentId = Number(product.parent_product_id ?? product.parentProductId) || null;
    if (!parentId) return '';
    const internal = internalNameOf.get(parentId) || '';
    const prefix = internal && internal !== DEFAULT_PARENT_INTERNAL_NAME ? `${internal} · ` : '';
    return `${prefix}${modelOf.get(parentId) || ''} · ${productNameOf.get(parentId) || ''}`.replace(/^ · | · $/g, '') || String(parentId);
  };

  const imageTargets = [];
  for (const [index, product] of products.entries()) {
    const list = byProduct.get(Number(product.id)) || [];
    const primary = pickPrimaryTrace(list);
    const url = primary ? publicUrl(appUrl, primary.token) : '';
    const row = summary.addRow({
      index: index + 1,
      productName: product.product_name ?? product.productName ?? '',
      model: product.model || '',
      batchNo: product.batch_no ?? product.batchNo ?? '',
      customerOrderNo: product.customer_order_no ?? product.customerOrderNo ?? '',
      status: STATUS_LABEL[product.status] || product.status || '',
      traceCount: list.length,
      url: url || '未生成二维码',
      qrcode: '',
      internalName: product.internal_name ?? product.internalName ?? '',
      level: levelOf(product),
      owner: ownerLabelOf(product),
      customerName: product.customer_name ?? product.customerName ?? '',
    });
    row.height = 76;
    row.getCell(9).alignment = { vertical: 'middle', horizontal: 'center' };
    if (url) {
      setLink(row, 8, url);
      imageTargets.push({ sheet: summary, row: row.number, column: 9, url });
    }

    // 明细不裁剪：这个产品的二维码全部导出，图片总数超限时在下方整单提示
    for (const trace of list) {
      const traceUrl = publicUrl(appUrl, trace.token);
      const shortUrl = shortUrlOf(trace, shortLinkOrigin);
      const detailRow = detail.addRow({
        model: product.model || '',
        type: DIMENSION_LABEL[trace.type] || trace.type || '',
        value: trace.trace_value ?? trace.traceValue ?? '',
        url: traceUrl,
        qrcode: '',
        shortUrl: shortUrl || '未开启短链接',
        shortQrcode: '',
        internalName: product.internal_name ?? product.internalName ?? '',
        level: levelOf(product),
        owner: ownerLabelOf(product),
        customerName: product.customer_name ?? product.customerName ?? '',
      });
      detailRow.height = 76;
      detailRow.getCell(5).alignment = { vertical: 'middle', horizontal: 'center' };
      setLink(detailRow, 4, traceUrl);
      imageTargets.push({ sheet: detail, row: detailRow.number, column: 5, url: traceUrl });
      if (shortUrl) {
        detailRow.getCell(7).alignment = { vertical: 'middle', horizontal: 'center' };
        setLink(detailRow, 6, shortUrl);
        imageTargets.push({ sheet: detail, row: detailRow.number, column: 7, url: shortUrl });
      }
    }
  }

  // 一张图对应一个二维码地址（主码、明细码、短链码各算一张）。超限时整单拒绝：只导出一部分会让人以为产品没有那么多码
  if (imageTargets.length > MAX_EXPORT_IMAGES) {
    throw new HttpError(400, `本次共需生成 ${imageTargets.length} 张二维码图片，超过单次导出上限 ${MAX_EXPORT_IMAGES} 张，请减少勾选的产品后分批导出`);
  }
  await addQrImages(workbook, imageTargets);
  return workbook;
}
