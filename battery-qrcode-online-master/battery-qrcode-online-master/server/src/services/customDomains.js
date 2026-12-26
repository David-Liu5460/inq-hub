/**
 * 企业域名：企业创建人设置一个自有域名（如 trace.example.com），并在自己的服务器上配置反向代理，
 * 把该域名的整站请求转发到本平台。平台验证「该域名的请求确实到达本平台」后，
 * 该企业新生成的追溯二维码、短链接与标签二维码统一改用 https://{企业域名}/... 地址。
 *
 * - 平台域名下的同一地址始终可用：二维码只记录码本身，与入口域名无关，两个域名访问的是同一份公开档案。
 * - 证书由企业自己管理：平台没有企业域名的证书，所以不做 CNAME 直指，而是由企业侧反向代理转发。
 * - 修改域名后必须重新验证，避免域名写错或代理未配置时，新印制的二维码扫出来打不开。
 */
import dns from 'node:dns/promises';
import net from 'node:net';
import { config } from '../config.js';
import { HttpError } from '../utils.js';

const PING_PATH = '/api/public/custom-domain-ping';
const CACHE_TTL_MS = 30 * 1000;
const VERIFY_TIMEOUT_MS = 8000;

/** 域名每个标签 1～63 个字符、字母数字与连字符、首尾为字母数字；一级域名至少 2 个字符且不能是纯数字。 */
const LABEL = '(?=.{1,63}$)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?';
const HOSTNAME_PATTERN = new RegExp(`^(?=.{1,253}$)(?:${LABEL}\\.)+[a-z][a-z0-9-]*[a-z0-9]$`);
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

/**
 * 规范企业域名为纯小写主机名（不带协议、端口与路径）。允许直接粘贴 https://trace.example.com/ 这类完整地址。
 * 空值返回 null（表示清除）；格式非法时抛 400。
 */
export function normalizeCustomDomain(input, ErrorClass = HttpError) {
  const raw = String(input ?? '').trim().toLowerCase();
  if (!raw) return null;
  let host = raw;
  if (raw.includes('://') || raw.includes('/') || raw.includes('?') || raw.includes('#')) {
    try {
      const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
      if (url.protocol !== 'https:') throw new Error('protocol');
      host = url.hostname;
    } catch {
      throw new ErrorClass(400, '企业域名无效：请填写域名（如 trace.example.com）或 https:// 开头的地址');
    }
  }
  if (host.length > 190 || host.endsWith('.')) host = host.replace(/\.+$/, '');
  if (host.length > 190 || !HOSTNAME_PATTERN.test(host)) {
    throw new ErrorClass(400, '企业域名无效：请填写类似 trace.example.com 的域名，不需要 http:// 或路径');
  }
  if (net.isIP(host) || isPlatformHost(host)) {
    throw new ErrorClass(400, '该域名不能用作企业域名，请使用企业自己的域名');
  }
  return host;
}

/** 平台自己的域名（主域名、短链域名及其上级域名）不能被企业占用。 */
export function isPlatformHost(host) {
  const hosts = [config.appUrl, config.shortLinkOrigin].filter(Boolean).map((origin) => {
    try { return new URL(origin).hostname.toLowerCase(); } catch { return ''; }
  }).filter(Boolean);
  const blocked = new Set(hosts);
  // 上级域名：inmark-tech.com 下的任何子域名都归平台，不能让企业把 www 这类站点名占为己有
  for (const item of hosts) blocked.add(item.split('.').slice(-2).join('.'));
  return [...blocked].some((item) => host === item || host.endsWith(`.${item}`));
}

/** 是否为内网、回环、链路本地、保留地址：企业域名的验证请求不能发往这些地址。 */
export function isPrivateAddress(address) {
  const ip = String(address || '').toLowerCase().replace(/^::ffff:/, '');
  if (net.isIPv6(ip)) {
    if (ip === '::' || ip === '::1') return true;
    if (/^f[cd][0-9a-f]{2}:/.test(ip) || /^fe[89ab][0-9a-f]:/.test(ip)) return true; // fc00::/7（私网）、fe80::/10（链路本地）
    if (/^64:ff9b::/.test(ip)) return isPrivateAddress(ip.slice('64:ff9b::'.length)); // NAT64 内嵌 IPv4
    if (/^2002:/.test(ip)) { // 6to4：前两组十六进制就是内嵌 IPv4 的前两段
      const [a, b] = ip.slice(5).split(':');
      return isPrivateAddress(`${parseInt(a, 16)}.${parseInt(b, 16)}.0.0`);
    }
    return false;
  }
  if (!net.isIPv4(ip)) return true;
  const [x, y] = ip.split('.').map(Number);
  if (x === 0 || x === 10 || x === 127) return true;
  if (x === 100 && y >= 64 && y <= 127) return true; // 运营商级 NAT
  if (x === 169 && y === 254) return true; // 链路本地 / 云主机元数据地址
  if (x === 172 && y >= 16 && y <= 31) return true;
  if (x === 192 && y === 168) return true;
  if (x >= 224) return true; // 组播与保留地址
  return false;
}

/** 企业已验证的企业域名对应的站点地址；未设置或未验证时返回 null。 */
export function activeCustomDomain(row) {
  return row?.custom_domain && row?.custom_domain_verified_at ? String(row.custom_domain).toLowerCase() : null;
}

/** 追溯链接的站点地址：已验证企业域名优先，否则为平台主域名（平台域名地址始终可用）。 */
export function traceOriginOf(row) {
  const domain = activeCustomDomain(row);
  return domain ? `https://${domain}` : config.appUrl;
}

/** 短链接的站点地址：已验证企业域名优先，否则为平台短链域名（未配置时为主域名）。 */
export function shortLinkOriginOf(row) {
  const domain = activeCustomDomain(row);
  return domain ? `https://${domain}` : (config.shortLinkOrigin || config.appUrl);
}

const originCache = new Map();

/** 企业域名变更、验证通过后清掉缓存，让后续生成的链接立即使用新域名。 */
export function invalidateDomainCache(companyId) {
  if (companyId == null) originCache.clear();
  else originCache.delete(Number(companyId));
}

/** 按企业编号取「已验证的企业域名 + 两种站点地址」，结果短暂缓存，避免批量生成链接时逐条查库。 */
export async function domainSettingsByCompanyId(executor, companyId) {
  const id = Number(companyId);
  const hit = originCache.get(id);
  if (hit && hit.expires > Date.now()) return hit.value;
  const rows = await executor('SELECT custom_domain,custom_domain_verified_at FROM companies WHERE id=?', [id]);
  const row = rows[0] || {};
  const value = {
    customDomain: activeCustomDomain(row),
    traceOrigin: traceOriginOf(row),
    shortLinkOrigin: shortLinkOriginOf(row),
  };
  originCache.set(id, { value, expires: Date.now() + CACHE_TTL_MS });
  return value;
}

/**
 * 验证企业域名的请求是否已转发到本平台：平台主动访问 https://{域名}/api/public/custom-domain-ping，
 * 该请求经企业侧反向代理回到本平台，平台原样返回验证令牌即说明转发已打通。
 * 请求只发往公网地址，不跟随跳转，避免被用来探测内网。
 */
export async function verifyCustomDomainForwarding(domain, token, {
  fetchImpl = globalThis.fetch, lookup = (host) => dns.lookup(host, { all: true }), timeoutMs = VERIFY_TIMEOUT_MS,
} = {}) {
  let addresses;
  try {
    addresses = await lookup(domain);
  } catch {
    return { ok: false, reason: '域名解析失败，请先为该域名添加 DNS 解析记录' };
  }
  if (!Array.isArray(addresses) || !addresses.length) return { ok: false, reason: '域名解析失败，请先为该域名添加 DNS 解析记录' };
  if (addresses.some((item) => isPrivateAddress(typeof item === 'string' ? item : item.address))) {
    return { ok: false, reason: '域名解析到了内网或保留地址，不能用作企业域名' };
  }
  try {
    const response = await fetchImpl(`https://${domain}${PING_PATH}?token=${encodeURIComponent(token)}`, {
      redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
    });
    const body = await response.json().catch(() => null);
    if (response.ok && body?.service === 'battery-qrcode-online' && body?.token === token) return { ok: true };
    return { ok: false, reason: '该域名当前返回的不是本平台的内容，请确认反向代理已把请求转发到本平台' };
  } catch (error) {
    const name = error?.cause?.code || error?.cause?.errors?.[0]?.code || error?.name || '';
    if (name === 'TimeoutError' || name === 'UND_ERR_CONNECT_TIMEOUT' || name === 'UND_ERR_HEADERS_TIMEOUT') {
      return { ok: false, reason: '连接超时，请确认该域名已解析到可访问的服务器，且防火墙已开放 443 端口' };
    }
    if (/CERT|SSL|TLS|ERR_TLS/i.test(String(name)) || /certificate|证书/i.test(String(error?.message || ''))) {
      return { ok: false, reason: 'HTTPS 证书校验失败，请为该域名配置有效的证书后再验证' };
    }
    return { ok: false, reason: '无法通过该域名访问本平台，请确认 DNS 解析与反向代理配置均已生效' };
  }
}

export { TOKEN_PATTERN as CUSTOM_DOMAIN_TOKEN_PATTERN };
