/**
 * 批次流水号号段的纯逻辑：区间重叠校验、流水号归属判定、状态机。
 *
 * 号段模型：一个生产批次可登记多个流水号区间 [start_no, end_no]（含端点），
 * 同一产品的号段不得相互重叠，否则同一个流水号会命中两个批次，验真无法定论。
 * 作废号段不物理删除，仅把状态改为 void，保证历史验真结论可追溯。
 */

export const RANGE_STATUS = {
  ACTIVE: 'active',
  VOID: 'void',
};

export const RANGE_STATUSES = Object.values(RANGE_STATUS);

/** 合法状态判定；非法值一律按不可用处理，不能因为脏数据放行验真。 */
export function isRangeStatus(value) {
  return RANGE_STATUSES.includes(value);
}

/**
 * 区间重叠判定（报告 4.1 公式）。
 * 闭区间 [a1,a2] 与 [b1,b2] 重叠 <=> a1 <= b2 && b1 <= a2。
 * 端点相等（如 1-10 与 10-20）视为重叠，因为流水号 10 会同时命中两段。
 */
export function rangesOverlap(a, b) {
  if (!a || !b) return false;
  const a1 = Number(a.startNo);
  const a2 = Number(a.endNo);
  const b1 = Number(b.startNo);
  const b2 = Number(b.endNo);
  if (![a1, a2, b1, b2].every((n) => Number.isSafeInteger(n))) return false;
  return a1 <= b2 && b1 <= a2;
}

/** 新号段与已有号段列表中任一有效号段重叠时返回冲突项，否则返回 null。 */
export function findOverlappingRange(candidate, existing) {
  if (!candidate || !isRangeStatus(candidate.status ?? RANGE_STATUS.ACTIVE)) return null;
  const status = candidate.status ?? RANGE_STATUS.ACTIVE;
  if (status !== RANGE_STATUS.ACTIVE) return null;
  const list = Array.isArray(existing) ? existing : [];
  return list.find((item) => isRangeStatus(item.status) && item.status === RANGE_STATUS.ACTIVE
    && String(item.batchNo ?? '') === String(candidate.batchNo ?? '')
    && rangesOverlap(item, candidate)) || null;
}

/**
 * 号段区间自身的合法性：起止均为非负安全整数，且 start <= end，长度不超过上限。
 * 上限防止一次性登记超大区间被用作枚举。
 */
export const MAX_RANGE_SIZE = 1000000;

export function validateRangeBounds(startNo, endNo) {
  const start = Number(startNo);
  const end = Number(endNo);
  if (!/^\d+$/.test(String(startNo ?? '')) || !/^\d+$/.test(String(endNo ?? ''))) {
    return { ok: false, error: '流水号起止必须为非负整数' };
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) {
    return { ok: false, error: '流水号超出可表示范围' };
  }
  if (start > end) return { ok: false, error: '起始流水号不能大于结束流水号' };
  if (end - start + 1 > MAX_RANGE_SIZE) {
    return { ok: false, error: `单个号段最多 ${MAX_RANGE_SIZE} 个流水号，请拆分登记` };
  }
  return { ok: true, start, end };
}

/**
 * 流水号号段归属判定。
 * 只有状态为 active、批次一致、prefix 一致且数值落在 [start,end] 内才算命中。
 * serialNo 需为纯数字，否则返回命中失败（由上层转成「编码格式不支持验真」）。
 */
export function findRangeForSerial({ batchNo, prefix = '', serialNumber }, ranges) {
  const list = Array.isArray(ranges) ? ranges : [];
  if (!Number.isSafeInteger(serialNumber) || serialNumber < 0) return null;
  const normalizedPrefix = String(prefix ?? '').trim().toUpperCase();
  return list.find((range) => {
    if (!range || range.status !== RANGE_STATUS.ACTIVE) return false;
    if (String(range.batchNo ?? '').toUpperCase() !== String(batchNo ?? '').toUpperCase()) return false;
    if (String(range.prefix ?? '').trim().toUpperCase() !== normalizedPrefix) return false;
    const start = Number(range.startNo);
    const end = Number(range.endNo);
    return Number.isSafeInteger(start) && Number.isSafeInteger(end)
      && serialNumber >= start && serialNumber <= end;
  }) || null;
}
