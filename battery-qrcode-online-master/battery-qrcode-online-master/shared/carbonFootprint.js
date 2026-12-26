/**
 * 碳足迹声明与再生料比例（欧盟电池法规 (EU) 2023/1542 第 8 条、第 7 条相关数据点）。
 *
 * 设计原则：
 * 1. 阈值（再生料目标）集中配置、可被调用方覆盖，便于法规口径调整后只改一处；
 * 2. 本模块只做「数值校验 + 与阈值比对」，比对结果是提示而非合规结论，
 *    最终口径需按法规现行文本、电池类别与投放市场日期核对；
 * 3. 再生料比例字段区分于现有 recycledContent（企业自定义材料列表），
 *    这里只记录法规点名的四种金属：钴 Co、锂 Li、镍 Ni、铅 Pb，单位统一为质量百分比。
 */

export const CARBON_METHODOLOGIES = Object.freeze([
  { value: 'pefcr', label: 'PEFCR 电池产品环境足迹类别规则' },
  { value: 'iso14067', label: 'ISO 14067 产品碳足迹' },
  { value: 'ghg_protocol', label: 'GHG Protocol 产品标准' },
  { value: 'iso14040_44', label: 'ISO 14040/14044 生命周期评价' },
  { value: 'other', label: '其他（在核算说明中注明）' },
]);

export const CARBON_METHODOLOGY_CODES = Object.freeze(CARBON_METHODOLOGIES.map((item) => item.value));

export const RECYCLED_METALS = Object.freeze([
  { key: 'cobalt', label: '钴', symbol: 'Co' },
  { key: 'lithium', label: '锂', symbol: 'Li' },
  { key: 'nickel', label: '镍', symbol: 'Ni' },
  { key: 'lead', label: '铅', symbol: 'Pb' },
]);

export const RECYCLED_METAL_KEYS = Object.freeze(RECYCLED_METALS.map((item) => item.key));

/**
 * 再生料最低目标（质量百分比），键为法规生效日（投放市场日期起算）。
 * 来源：(EU) 2023/1542 第 8 条第 2 款。调用方可传入自定义 targets 覆盖。
 */
export const RECYCLED_TARGETS = Object.freeze({
  '2031-08-18': Object.freeze({ cobalt: 16, lead: 85, lithium: 6, nickel: 6 }),
  '2036-08-18': Object.freeze({ cobalt: 26, lead: 85, lithium: 12, nickel: 15 }),
});

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value) {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

/** 百分比合法区间：0 至 100，最多两位小数；空值表示未申报。 */
export function normalizePercentage(value, label) {
  if (value === '' || value === null || value === undefined) return { ok: true, value: null };
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0 || num > 100) return { ok: false, error: `${label}比例须为 0 至 100 之间的数字` };
  if (Math.round(num * 100) / 100 !== num) return { ok: false, error: `${label}比例最多保留两位小数` };
  return { ok: true, value: num };
}

/**
 * 清洗碳足迹声明：方法学必须是配置项之一，版本与日期为可选项但格式受约束。
 * 返回 { ok, values } 或 { ok:false, error }；values 中空值统一为 null 便于写库。
 */
export function normalizeCarbonDeclaration(input = {}) {
  const methodology = String(input.carbonFootprintMethodology ?? '').trim();
  if (methodology && !CARBON_METHODOLOGY_CODES.includes(methodology)) {
    return { ok: false, error: '碳足迹核算方法学不在支持列表内' };
  }
  const version = String(input.carbonFootprintDeclarationVersion ?? '').trim().slice(0, 60) || null;
  const date = String(input.carbonFootprintDeclarationDate ?? '').trim() || null;
  if (date && !isIsoDate(date)) return { ok: false, error: '碳足迹声明日期格式须为 YYYY-MM-DD' };
  return {
    ok: true,
    values: {
      carbonFootprintMethodology: methodology || null,
      carbonFootprintDeclarationVersion: version,
      carbonFootprintDeclarationDate: date,
    },
  };
}

/**
 * 清洗四种金属的再生料比例。输入可以是对象或 JSON 字符串；
 * 只保留法规点名的四种金属，未知键忽略，全部为空时返回 null（表示未申报）。
 */
export function normalizeRecycledMetals(input) {
  let parsed = input;
  if (typeof parsed === 'string') {
    if (!parsed.trim()) return { ok: true, value: null };
    try { parsed = JSON.parse(parsed); } catch { return { ok: false, error: '再生料比例格式无效' }; }
  }
  if (parsed === null || parsed === undefined || parsed === '') return { ok: true, value: null };
  if (typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false, error: '再生料比例须为对象' };
  const values = {};
  let any = false;
  for (const metal of RECYCLED_METALS) {
    const result = normalizePercentage(parsed[metal.key], metal.label);
    if (!result.ok) return { ok: false, error: result.error };
    if (result.value !== null) { values[metal.key] = result.value; any = true; }
  }
  return { ok: true, value: any ? values : null };
}

/** 给定投放市场/评估日期，返回应适用的目标阶段键；早于首个阶段返回 null。 */
export function targetStageFor(date, targets = RECYCLED_TARGETS) {
  if (!isIsoDate(date)) return null;
  const stages = Object.keys(targets).sort();
  return stages.filter((stage) => stage <= date).pop() || null;
}

/**
 * 与阈值逐项比对。返回每种金属的 value / target / met（布尔）/ missing（未申报）。
 * 未申报的金属不计入达标判断，但会在 missing 中标出，避免「未填即达标」的误判。
 */
export function evaluateRecycledTargets(recycledMetals, date, targets = RECYCLED_TARGETS) {
  const stage = targetStageFor(date, targets);
  const threshold = stage ? targets[stage] : null;
  const items = RECYCLED_METALS.map((metal) => {
    const value = recycledMetals?.[metal.key];
    const target = threshold ? threshold[metal.key] : null;
    return {
      ...metal,
      value: value === undefined || value === null ? null : value,
      target,
      missing: value === undefined || value === null,
      met: target != null && value != null && value >= target,
    };
  });
  const declared = items.filter((item) => !item.missing);
  return {
    stage,
    applicable: Boolean(threshold),
    allDeclared: items.every((item) => !item.missing),
    met: Boolean(threshold) && declared.length > 0 && declared.every((item) => item.met),
    items,
  };
}
