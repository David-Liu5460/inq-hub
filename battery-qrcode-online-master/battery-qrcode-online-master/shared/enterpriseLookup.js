/**
 * 电池企业编码查询的字段白名单与查询口径。
 *
 * 企业数据隔离是本平台的承诺：本查询只返回企业「已经公开」的主体信息，
 * 任何内部字段（邮箱、联系人、创建人、套餐、订阅状态）一律不进入白名单。
 * 查询键为国家溯源平台企业编码或统一社会信用代码，均为企业对外标识。
 */

// 允许对外返回的企业字段（DB 列 -> 输出键）。这是唯一白名单，禁止在路由里另加字段。
export const PUBLIC_COMPANY_FIELDS = Object.freeze({
  name: 'name',
  name_en: 'nameEn',
  brand: 'brand',
  address: 'address',
  address_en: 'addressEn',
  postal_code: 'postalCode',
  website: 'website',
  logo_url: 'logoUrl',
  phone: 'phone',
});

// 查询键类型：national=国家溯源平台企业编码，credit=统一社会信用代码
export const LOOKUP_KEY_TYPES = Object.freeze(['national', 'credit']);

/** 规范化查询输入：去空白、大写（编码类均为大写字母数字）。 */
export function normalizeLookupValue(input) {
  return String(input ?? '').trim().toUpperCase();
}

/**
 * 从数据库行按白名单投影出公开企业信息，并过滤空值。
 * row 为 companies 查询行；只读取白名单中声明的列，其余列即使存在也不会被输出。
 */
export function projectPublicCompany(row) {
  if (!row) return null;
  const result = {};
  for (const [column, outputKey] of Object.entries(PUBLIC_COMPANY_FIELDS)) {
    const value = row[column];
    if (value !== null && value !== undefined && value !== '') result[outputKey] = value;
  }
  return result;
}
