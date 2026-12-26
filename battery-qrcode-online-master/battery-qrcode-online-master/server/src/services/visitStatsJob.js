import cron from 'node-cron';
import { query } from '../db.js';
import { cachedVisitStats, loadRegionStats, loadVisitSeries, visitStatsKey } from './visitStats.js';

const DEFAULT_DAYS = 30;
const DEFAULT_LIMIT = 10;

/**
 * 刷新所有在用企业的访问统计缓存（预热）。
 *
 * 统计结果本身是实时写入的（每次扫码即写 trace_visit_daily / trace_visit_logs），
 * 这里刷的是「统计查询结果缓存」，作用是让 0 点与 12 点之后的首次访问直接命中缓存，
 * 避免高频页面一打开就触发明细表聚合。
 */
export async function refreshVisitStatsCache() {
  const companies = await query("SELECT id FROM companies WHERE status='active'");
  const tasks = [];
  for (const company of companies) {
    const companyId = company.id;
    tasks.push(cachedVisitStats(
      visitStatsKey('stats', companyId, { days: DEFAULT_DAYS }),
      () => loadVisitSeries(companyId, { days: DEFAULT_DAYS }),
      { force: true },
    ));
    tasks.push(cachedVisitStats(
      visitStatsKey('regions', companyId, { limit: DEFAULT_LIMIT }),
      () => loadRegionStats(companyId, { limit: DEFAULT_LIMIT }),
      { force: true },
    ));
  }
  const results = await Promise.allSettled(tasks);
  const ok = results.filter((item) => item.status === 'fulfilled').length;
  console.log(`访问统计缓存已刷新：${ok}/${results.length}（企业 ${companies.length} 家）`);
  return { total: results.length, ok, companies: companies.length };
}

/** 每天 0 点与 12 点自动刷新一次访问统计缓存。 */
export function startVisitStatsJob() {
  const run = () => {
    refreshVisitStatsCache().catch((error) => console.error('访问统计缓存刷新失败', error));
  };
  cron.schedule('0 0 * * *', run, { timezone: 'Asia/Shanghai' });
  cron.schedule('0 12 * * *', run, { timezone: 'Asia/Shanghai' });
}
