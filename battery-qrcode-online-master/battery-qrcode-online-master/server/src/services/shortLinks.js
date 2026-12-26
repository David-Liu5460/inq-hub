/**
 * 短链接：每张二维码可以单独开启，开启后多一张「短链二维码」。
 * 地址固定为 /t/{企业id}/{产品id}/{二维码id}：同一产品下按批次 / 客户单号 / 型号生成的多张二维码各有自己的短链接。
 * 域名取 SHORT_LINK_ORIGIN（如 https://b.inmark-tech.com），它需要和主域名一样把请求转发到本服务。
 * 短链接只是入口，本身不存内容：公开页按它对应的那张普通二维码渲染，访问统计、标签都沿用那张码，
 * 产品重新发布后无需重新生成。二维码 id 不会变，追溯值修改后已印制的短链二维码仍然有效。
 */
import { config } from '../config.js';

const positiveId = (value) => {
  // 只接受整数或纯数字字符串（路由参数）：'1e3'、'1.0' 这类写法不算编号
  if (typeof value !== 'number' && !(typeof value === 'string' && /^\d+$/.test(value))) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};

/**
 * 短链接的站点地址：默认取 SHORT_LINK_ORIGIN（未配置时为主域名）；
 * 企业设置了已验证的企业域名时改用企业域名（origin 由 customDomains.shortLinkOriginOf 给出）。
 */
const shortLinkBase = () => config.shortLinkOrigin || config.appUrl;

export function shortLinkPath(companyId, productId, traceId) {
  return `/t/${Number(companyId)}/${Number(productId)}/${Number(traceId)}`;
}

export function shortLinkUrl(companyId, productId, traceId, origin = null) {
  return `${origin || shortLinkBase()}${shortLinkPath(companyId, productId, traceId)}`;
}

/** 二维码列表里每张码的短链接信息：未开启时只有开关状态，开启后带地址。 */
export function serializeShortLink(row, companyId, origin = null) {
  const enabled = Number(row.short_link_enabled) === 1;
  return {
    shortLinkEnabled: enabled,
    shortUrl: enabled ? shortLinkUrl(companyId, row.product_id, row.trace_id ?? row.id, origin) : null,
  };
}

/**
 * 解析短链接指向的二维码；企业、产品、二维码任一对不上，或该二维码没有开启短链接时返回 null。
 */
export async function resolveShortLinkTrace(runQuery, companyId, productId, traceId) {
  const ids = [companyId, productId, traceId].map(positiveId);
  if (ids.some((id) => !id)) return null;
  const rows = await runQuery(
    `SELECT t.id,t.token,t.product_id FROM traces t
     JOIN products p ON p.id=t.product_id AND p.company_id=t.company_id AND p.deleted_at IS NULL
     WHERE t.id=? AND p.id=? AND t.company_id=? AND t.deleted_at IS NULL AND t.short_link_enabled=1
     LIMIT 1`,
    [ids[2], ids[1], ids[0]]);
  return rows[0] || null;
}
