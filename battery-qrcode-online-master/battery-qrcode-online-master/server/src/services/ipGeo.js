/**
 * IP → 地理地区解析（用于二维码访问记录）。
 *
 * 策略：
 * - 内网 / 回环地址直接标记为「内网」，不走外部请求；
 * - 公网地址调用 ipwho.is（lang=zh-CN，返回中文国家/省份/城市）；
 * - 结果带内存缓存（TTL 24 小时、上限 2 万条），同一 IP 只解析一次；
 * - 任何失败都不抛错，最差返回空地区，访问记录照常写入。
 */

const CACHE_TTL = 24 * 60 * 60 * 1000;
const CACHE_MAX = 20000;
const REQUEST_TIMEOUT = 2500;

const cache = new Map();

const PRIVATE_PATTERNS = [
  /^10\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^127\./,
  /^169\.254\./,
  /^::1$/,
  /^fc00:/i,
  /^fe80:/i,
];

/** 判断是否内网/回环地址。 */
export function isPrivateIp(ip) {
  const value = String(ip || '').trim();
  if (!value) return true;
  if (value === '::ffff:127.0.0.1') return true;
  return PRIVATE_PATTERNS.some((pattern) => pattern.test(value));
}

function normalizeIp(ip) {
  // IPv6 映射的 IPv4：::ffff:1.2.3.4 → 1.2.3.4
  const value = String(ip || '').trim();
  const mapped = value.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i);
  return mapped ? mapped[1] : value;
}

function readCache(ip) {
  const hit = cache.get(ip);
  if (!hit) return null;
  if (Date.now() - hit.at > CACHE_TTL) { cache.delete(ip); return null; }
  return hit.geo;
}

function writeCache(ip, geo) {
  if (cache.size >= CACHE_MAX) {
    const entries = [...cache.entries()].sort((a, b) => a[1].at - b[1].at);
    for (const [key] of entries.slice(0, Math.floor(CACHE_MAX / 2))) cache.delete(key);
  }
  cache.set(ip, { at: Date.now(), geo });
}

async function fetchJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
  try {
    const response = await fetch(url, { signal: controller.signal, headers: { accept: 'application/json' } });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function queryIpWhoIs(ip) {
  const data = await fetchJson(`https://ipwho.is/${encodeURIComponent(ip)}?lang=zh-CN`);
  if (!data || data.success === false) return null;
  const country = String(data.country || '').trim();
  const region = String(data.region || '').trim();
  const city = String(data.city || '').trim();
  if (!country && !region && !city) return null;
  return { country: country || null, region: region || null, city: city || null };
}

/**
 * 解析 IP 所属地区。
 * @returns {Promise<{country:string|null,region:string|null,city:string|null}>}
 */
export async function resolveIpGeo(ip) {
  const value = normalizeIp(ip);
  if (!value) return { country: null, region: null, city: null };
  if (isPrivateIp(value)) return { country: '内网', region: null, city: null };

  const cached = readCache(value);
  if (cached) return cached;

  const geo = await queryIpWhoIs(value);
  const result = { country: geo?.country || null, region: geo?.region || null, city: geo?.city || null };
  writeCache(value, result);
  return result;
}
