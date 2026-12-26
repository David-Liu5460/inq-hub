/**
 * 动态数据层（使用后档案）：SoH、循环次数、维修、梯次利用、回收去向等随时间变化的记录。
 *
 * 与「发布快照」模型的差异：动态记录不进入 published_payload，不随产品发布冻结；
 * 它按发生时间追加，更正通过「作废 + 新记录」实现，不物理删除，保证审计链完整。
 * 每条记录必须能定位到单节（serial_no）或至少一个批次（batch_no），否则无法与实物对应。
 */

export const RECORD_TYPES = Object.freeze([
  { value: 'soh', label: '健康状态 SoH', unit: '%' },
  { value: 'cycle_count', label: '循环次数', unit: '次' },
  { value: 'repair', label: '维修记录', unit: '' },
  { value: 'second_life', label: '梯次利用', unit: '' },
  { value: 'recycling', label: '回收去向', unit: '' },
  { value: 'other', label: '其他', unit: '' },
]);

export const RECORD_SOURCES = Object.freeze(['manual', 'api', 'import']);

export const RECORD_STATUS = Object.freeze({ ACTIVE: 'active', VOID: 'void' });

const TYPE_UNITS = new Map(RECORD_TYPES.map((item) => [item.value, item.unit]));
const NUMERIC_TYPES = new Set(['soh', 'cycle_count']);

export function recordTypeLabel(value) {
  return RECORD_TYPES.find((item) => item.value === value)?.label || value;
}

export function recordUnit(value) {
  return TYPE_UNITS.get(value) || '';
}

/** 校验 YYYY-MM-DD 或 YYYY-MM-DD HH:mm[:ss] 两种形式。 */
export function isDateTime(value) {
  if (typeof value !== 'string') return false;
  const m = /^(\d{4}-\d{2}-\d{2})(?: ([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?)?$/.exec(value.trim());
  if (!m) return false;
  const time = Date.parse(`${m[1]}T${m[2] || '00'}:${m[3] || '00'}:${m[4] || '00'}Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === m[1];
}

/**
 * 清洗单条动态记录。返回 { ok, values } 或 { ok:false, error }。
 * value：SoH 为 0 至 100 的百分比，循环次数为非负整数；其他类型 value 可空，以 content 描述。
 */
export function normalizeDynamicRecord(input = {}) {
  const productId = Number(input.productId);
  if (!Number.isSafeInteger(productId) || productId < 1) return { ok: false, error: '请选择产品' };
  const type = String(input.type ?? '').trim();
  if (!TYPE_UNITS.has(type)) return { ok: false, error: '请选择记录类型' };
  const serialNo = String(input.serialNo ?? '').trim().slice(0, 80) || null;
  const batchNo = String(input.batchNo ?? '').trim().slice(0, 120) || null;
  if (!serialNo && !batchNo) return { ok: false, error: '序列号与批次号至少填写一项' };
  const occurredAt = String(input.occurredAt ?? '').trim();
  if (!isDateTime(occurredAt)) return { ok: false, error: '发生时间格式须为 YYYY-MM-DD 或 YYYY-MM-DD HH:mm' };
  const content = String(input.content ?? '').trim().slice(0, 2000) || null;

  let value = null;
  const rawValue = String(input.value ?? '').trim();
  if (rawValue) {
    const num = Number(rawValue);
    if (!Number.isFinite(num)) return { ok: false, error: '数值须为数字' };
    if (type === 'soh') {
      if (num < 0 || num > 100) return { ok: false, error: 'SoH 须为 0 至 100 之间的百分比' };
      value = Math.round(num * 100) / 100;
    } else if (type === 'cycle_count') {
      if (num < 0 || !Number.isInteger(num)) return { ok: false, error: '循环次数须为非负整数' };
      value = num;
    } else {
      value = rawValue.slice(0, 120);
    }
  } else if (NUMERIC_TYPES.has(type)) {
    return { ok: false, error: `${recordTypeLabel(type)}必须填写数值` };
  }
  const source = RECORD_SOURCES.includes(input.source) ? input.source : 'manual';
  return {
    ok: true,
    values: { productId, type, serialNo, batchNo, value, content, occurredAt: occurredAt.slice(0, 19), source },
  };
}

/** 批量清洗：任意一条失败则整批失败，返回带序号的错误信息，避免部分写入。 */
export function normalizeDynamicRecords(list) {
  if (!Array.isArray(list) || !list.length) return { ok: false, error: '没有可导入的记录' };
  if (list.length > 500) return { ok: false, error: '单次最多导入 500 条记录' };
  const values = [];
  for (let index = 0; index < list.length; index += 1) {
    const result = normalizeDynamicRecord(list[index]);
    if (!result.ok) return { ok: false, error: `第 ${index + 1} 条：${result.error}` };
    values.push(result.values);
  }
  return { ok: true, values };
}

/**
 * 汇总有效记录：按类型计数，并给出最新的 SoH 与累计循环次数。
 * 循环次数按「各序列号最新值之和」估算，仅用于看板提示，不作为合规结论。
 */
export function summarizeDynamicRecords(records) {
  const active = (records || []).filter((item) => item.status !== RECORD_STATUS.VOID);
  const byType = {};
  for (const item of active) byType[item.type] = (byType[item.type] || 0) + 1;
  const latestBySerial = new Map();
  for (const item of active) {
    if (!item.serial_no) continue;
    const key = `${item.type}|${item.serial_no}`;
    const current = latestBySerial.get(key);
    if (!current || String(item.occurred_at) > String(current.occurred_at)) latestBySerial.set(key, item);
  }
  const latest = [...latestBySerial.values()];
  const sohItems = latest.filter((item) => item.type === 'soh' && item.value != null);
  const cycleItems = latest.filter((item) => item.type === 'cycle_count' && item.value != null);
  return {
    total: active.length,
    byType,
    serialCount: new Set(active.map((item) => item.serial_no).filter(Boolean)).size,
    latestSohAverage: sohItems.length
      ? Math.round((sohItems.reduce((sum, item) => sum + Number(item.value), 0) / sohItems.length) * 100) / 100
      : null,
    cycleCountSum: cycleItems.length ? cycleItems.reduce((sum, item) => sum + Number(item.value), 0) : null,
  };
}
