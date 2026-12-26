/**
 * 企业自愿公开目录（榜单的降级方案）。
 *
 * 红线：不打分、不排名、不使用「推荐/优选/领先」等评价性用语；只列出主动选择公开的企业，
 * 并提供一键退出。排序仅按公开时间或名称，不表达任何优劣。
 */

// 允许进入目录的企业字段（DB 列 -> 输出键）。比企业编码查询更窄：不含电话与详细地址。
export const DIRECTORY_COMPANY_FIELDS = Object.freeze({
  name: 'name',
  name_en: 'nameEn',
  brand: 'brand',
  address: 'address',
  postal_code: 'postalCode',
  website: 'website',
  logo_url: 'logoUrl',
});

export const DIRECTORY_SORTS = Object.freeze(['listedAt', 'name']);

/**
 * 企业是否可出现在目录：自愿公开开关 + 企业状态正常 + 订阅有效。
 * row 为 companies 行；subscriptionActive 由调用方按 SUBSCRIPTION_EXPIRED_SQL 判定后传入。
 */
export function isDirectoryListed(row, subscriptionActive = true) {
  return Boolean(row?.directory_listed) && row?.status === 'active' && subscriptionActive;
}

/** 按白名单投影并附加上市时间与已发布产品数；空值字段不下发。 */
export function projectDirectoryCompany(row, productCount = 0) {
  if (!row) return null;
  const result = {};
  for (const [column, outputKey] of Object.entries(DIRECTORY_COMPANY_FIELDS)) {
    const value = row[column];
    if (value !== null && value !== undefined && value !== '') result[outputKey] = value;
  }
  result.productCount = Number(productCount) || 0;
  result.listedAt = row.directory_listed_at ? String(row.directory_listed_at).slice(0, 10) : null;
  return result;
}

/**
 * 目录排序：listedAt —— 公开时间倒序（新加入在前，同级按 id 升序）；name —— 中文名升序。
 * 两种排序都与任何质量/规模指标无关。
 */
export function sortDirectoryCompanies(list, sort = 'listedAt') {
  const items = [...(list || [])];
  if (sort === 'name') {
    return items.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'zh-Hans-CN') || a.id - b.id);
  }
  return items.sort((a, b) => String(b.directory_listed_at || '').localeCompare(String(a.directory_listed_at || '')) || a.id - b.id);
}
