/**
 * 一池一码（3C 认证编码）解析与生成。
 *
 * 明码结构：电池类型 + 企业号（国家溯源平台编码）+ 批次号 + 流水号，段间用短横线连接，
 * 例：LI-NATIONAL12345-BATCH2401-000017。明码结构化、可预测，只用于溯源与号段归属验真；
 * 单靠明码不构成防伪，防伪暗码另行派生（本期暂缓）。
 *
 * 码段定义集中在此，禁止在业务代码里硬编码位数/分隔符，便于按国家平台规则调整。
 */

export const CODE_SEPARATOR = '-';

// 电池类型码白名单：企业录入时可选，编码解析时用于校验首段。
export const BATTERY_TYPE_CODES = [
  'LI', 'LFP', 'NCM', 'LMO', 'LTO', 'NA', 'LEAD', 'NI', 'FLOW',
];

// 各段长度上限：防滥用与超长输入，不做固定位数假设（不同企业号长度不同）
export const CODE_LIMITS = {
  batteryType: 8,
  enterpriseCode: 48,
  batchNo: 80,
  serialNo: 40,
};

const SEGMENT_KEYS = ['batteryType', 'enterpriseCode', 'batchNo', 'serialNo'];

/**
 * 规范化明码：去首尾空白、大写化、合并连续短横线，便于用户手工输入时容错。
 * 不做任何位数补齐，避免改变编码语义。
 */
export function normalizeBatteryCode(input) {
  return String(input ?? '').trim().toUpperCase().replace(/-+/g, CODE_SEPARATOR).replace(/^-|-$/g, '');
}

/**
 * 结构化明码生成。任一段非法返回 null，调用方据此给出明确错误。
 * 流水号保持调用方传入的原样（如 000017 前面的 0 有意义），不做数值化。
 */
export function formatBatteryCode({ batteryType, enterpriseCode, batchNo, serialNo }) {
  const parts = {
    batteryType: String(batteryType ?? '').trim().toUpperCase(),
    enterpriseCode: String(enterpriseCode ?? '').trim().toUpperCase(),
    batchNo: String(batchNo ?? '').trim().toUpperCase(),
    serialNo: String(serialNo ?? '').trim().toUpperCase(),
  };
  for (const key of SEGMENT_KEYS) {
    const value = parts[key];
    if (!value || value.length > CODE_LIMITS[key] || value.includes(CODE_SEPARATOR)) return null;
  }
  if (!BATTERY_TYPE_CODES.includes(parts.batteryType)) return null;
  return SEGMENT_KEYS.map((key) => parts[key]).join(CODE_SEPARATOR);
}

/**
 * 解析明码为结构化对象。段数、类型码、长度任一不合法返回 null。
 * 批次号与流水号不允许含短横线，因此按短横线切分必须恰好 4 段。
 */
export function parseBatteryCode(input) {
  const code = normalizeBatteryCode(input);
  if (!code) return null;
  const parts = code.split(CODE_SEPARATOR);
  if (parts.length !== SEGMENT_KEYS.length) return null;
  const result = {};
  for (let i = 0; i < SEGMENT_KEYS.length; i += 1) {
    const key = SEGMENT_KEYS[i];
    const value = parts[i];
    if (!value || value.length > CODE_LIMITS[key]) return null;
    result[key] = value;
  }
  if (!BATTERY_TYPE_CODES.includes(result.batteryType)) return null;
  return result;
}

/**
 * 流水号数值化：仅接受纯十进制数字串，去掉前导 0 后比较，用于号段归属判定。
 * 非数字（如字母流水号）返回 null，由调用方按「号段模式不支持该编码」处理。
 */
export function serialNoToNumber(serialNo) {
  const value = String(serialNo ?? '').trim();
  if (!/^\d+$/.test(value)) return null;
  const num = Number(value);
  return Number.isSafeInteger(num) ? num : null;
}
