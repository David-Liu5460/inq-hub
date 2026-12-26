import { query } from '../db.js';

/** 将数据库逐日访问记录补齐为连续日期序列。 */
export function buildVisitSeries(rows, days, today) {
  const end = new Date(`${String(today).slice(0, 10)}T00:00:00.000Z`);
  if (Number.isNaN(end.getTime())) throw new TypeError('统计截止日期无效');
  const viewsByDate = new Map();
  for (const row of rows) {
    const date = String(row.date).slice(0, 10);
    viewsByDate.set(date, (viewsByDate.get(date) || 0) + Number(row.views) || 0);
  }
  return Array.from({ length: days }, (_, index) => {
    const date = new Date(end);
    date.setUTCDate(end.getUTCDate() - (days - index - 1));
    const key = date.toISOString().slice(0, 10);
    return { date: key, views: viewsByDate.get(key) || 0 };
  });
}

/* ------------------------------------------------------------------ *
 * 访问统计缓存
 *
 * 统计查询（尤其地区分布的 GROUP BY）会随扫码明细行数线性变慢，
 * 而同一时间窗内重复查看的结果完全一致，因此统一走进程内缓存：
 * - 默认 5 分钟 TTL，命中直接返回，不回源数据库；
 * - 同一 key 的并发请求合并为一次查询（inflight 去重）；
 * - 每天 0 点与 12 点由定时任务强制刷新一次（预热），见 visitStatsJob.js；
 * - 前端「刷新」按钮传 refresh=1 强制回源并更新缓存。
 * ------------------------------------------------------------------ */

const CACHE_TTL = 5 * 60 * 1000;
const CACHE_MAX = 200;
const cache = new Map();
const inflight = new Map();

function readCache(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > CACHE_TTL) {
    cache.delete(key);
    return null;
  }
  return hit;
}

function writeCache(key, value) {
  if (cache.size >= CACHE_MAX) {
    const entries = [...cache.entries()].sort((a, b) => a[1].at - b[1].at);
    for (const [expired] of entries.slice(0, Math.floor(CACHE_MAX / 2))) cache.delete(expired);
  }
  cache.set(key, { at: Date.now(), value });
}

/**
 * 带缓存与并发去重的统计读取。
 * @param {string} key 缓存键
 * @param {() => Promise<object>} loader 回源逻辑
 * @param {{ force?: boolean }} options force=true 时忽略缓存强制回源（手动刷新 / 定时预热）
 */
export async function cachedVisitStats(key, loader, { force = false } = {}) {
  const hit = readCache(key);
  if (!force && hit) return { ...hit.value, cached: true, cachedAt: hit.at };
  const running = inflight.get(key);
  if (running) return running;
  const task = (async () => {
    try {
      const value = await loader();
      writeCache(key, value);
      return { ...value, cached: false, cachedAt: Date.now() };
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, task);
  return task;
}

/** 生成访问统计缓存键。 */
export function visitStatsKey(kind, companyId, { days = '', productId = '', traceId = '', limit = '' } = {}) {
  return [kind, companyId, days, productId, traceId, limit].join(':');
}

/** 组装统计筛选条件（企业 + 可选产品 / 二维码）。 */
function buildFilters(companyId, { productId, traceId }) {
  const conditions = ['t.company_id=?'];
  const params = [companyId];
  for (const [value, column] of [[productId, 't.product_id'], [traceId, 't.id']]) {
    if (value == null || value === '') continue;
    conditions.push(`${column}=?`);
    params.push(value);
  }
  return { where: conditions.join(' AND '), params };
}

/** 逐日访问趋势（PV）。 */
export async function loadVisitSeries(companyId, { days = 30, productId, traceId } = {}) {
  const { where, params } = buildFilters(companyId, { productId, traceId });
  const [rows, todayRows] = await Promise.all([
    query(`SELECT DATE_FORMAT(v.visit_date,'%Y-%m-%d') AS date,SUM(v.views) AS views
      FROM trace_visit_daily v JOIN traces t ON t.id=v.trace_id
      WHERE ${where} AND v.visit_date>=DATE_SUB(CURDATE(),INTERVAL ${days - 1} DAY)
      GROUP BY v.visit_date ORDER BY v.visit_date`, params),
    query('SELECT CURDATE() AS today'),
  ]);
  const items = buildVisitSeries(rows, days, todayRows[0].today);
  const totalViews = items.reduce((sum, item) => sum + item.views, 0);
  return {
    days,
    items,
    totalViews,
    averageViews: Math.round(totalViews / days * 10) / 10,
    activeDays: items.filter((item) => item.views > 0).length,
  };
}

/** 访问来源地区分布与最近访问明细。 */
export async function loadRegionStats(companyId, { productId, traceId, limit = 10 } = {}) {
  const { where, params } = buildFilters(companyId, { productId, traceId });
  const [regionRows, logRows, totalRows] = await Promise.all([
    query(`SELECT COALESCE(NULLIF(l.country,''),'未知') AS country,
        COALESCE(NULLIF(l.region,''),'') AS region,
        COALESCE(NULLIF(l.city,''),'') AS city,
        COUNT(*) AS visits
      FROM trace_visit_logs l JOIN traces t ON t.id=l.trace_id
      WHERE ${where}
      GROUP BY country,region,city
      ORDER BY visits DESC, country ASC
      LIMIT ?`, [...params, limit]),
    query(`SELECT l.id,l.ip_address,l.country,l.region,l.city,l.visited_at
      FROM trace_visit_logs l JOIN traces t ON t.id=l.trace_id
      WHERE ${where}
      ORDER BY l.visited_at DESC, l.id DESC
      LIMIT 20`, params),
    query(`SELECT COUNT(*) AS total FROM trace_visit_logs l JOIN traces t ON t.id=l.trace_id WHERE ${where}`, params),
  ]);
  return {
    regions: regionRows.map((row) => ({
      country: row.country,
      region: row.region || null,
      city: row.city || null,
      visits: Number(row.visits || 0),
    })),
    logs: logRows.map((row) => ({
      id: row.id,
      ip: row.ip_address,
      country: row.country || null,
      region: row.region || null,
      city: row.city || null,
      visitedAt: row.visited_at,
    })),
    total: Number(totalRows[0]?.total || 0),
  };
}
