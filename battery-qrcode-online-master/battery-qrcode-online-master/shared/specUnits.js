// 规格字段的固定单位：录入时单位由系统自动附加，用户只填数值。
// 前端输入组件与 Excel 导入共用这里的解析/格式化规则，避免两边单位口径不一致。
export const SPEC_UNIT_FIELDS = {
  chargeCurrent: { unit: 'C', kind: 'single' },
  dischargeCurrent: { unit: 'C', kind: 'single' },
  maxChargeCurrent: { unit: 'C', kind: 'single' },
  maxDischargeCurrent: { unit: 'C', kind: 'single' },
  chargeCutoffVoltage: { unit: 'V', kind: 'single' },
  dischargeCutoffVoltage: { unit: 'V', kind: 'single' },
  thicknessExpansion: { unit: '%', kind: 'single', prefix: '≤' },
  chargeTemp: { unit: '℃', kind: 'range' },
  dischargeTemp: { unit: '℃', kind: 'range' },
  storageTemp: { unit: '℃', kind: 'range' },
};

const firstNumber = (text) => {
  const matched = String(text ?? '').replace(/[,\s]/g, '').match(/-?\d+(?:\.\d+)?/);
  return matched ? Number(matched[0]) : null;
};

/**
 * 解析规格文本为数值区间。
 * 支持：0.2C、0.2、≤8%、8%、0℃～45℃、0~45、0-45、20±5℃（公差展开为 15～25）。
 */
export function parseSpecValue(field, value) {
  const spec = SPEC_UNIT_FIELDS[field];
  if (!spec) return null;
  const text = String(value ?? '').trim();
  if (!text) return { min: null, max: null };
  // 先去掉单位符号，单位可能夹在数字之间（如 0℃～45℃）
  const cleaned = text.replace(/[℃°%]/g, ' ').replace(/C/gi, ' ').trim();
  if (spec.kind === 'single') return { min: firstNumber(cleaned), max: null };
  const tolerance = cleaned.match(/(-?\d+(?:\.\d+)?)\s*±\s*(\d+(?:\.\d+)?)/);
  if (tolerance) {
    const base = Number(tolerance[1]);
    const delta = Number(tolerance[2]);
    return { min: base - delta, max: base + delta };
  }
  const separated = cleaned.match(/(-?\d+(?:\.\d+)?)\s*[～~至]\s*(-?\d+(?:\.\d+)?)/);
  if (separated) return { min: Number(separated[1]), max: Number(separated[2]) };
  // 短横线分隔：左端可带负号，右端为正数（-10-60 → -10 至 60）
  const dashed = cleaned.match(/^(-?\d+(?:\.\d+)?)\s*[-–—]\s*(\d+(?:\.\d+)?)$/);
  if (dashed) return { min: Number(dashed[1]), max: Number(dashed[2]) };
  const single = firstNumber(cleaned);
  return { min: single, max: null };
}

/** 按字段单位格式化数值区间为存储文本。 */
export function formatSpecValue(field, min, max) {
  const spec = SPEC_UNIT_FIELDS[field];
  if (!spec) return '';
  const hasMin = min !== null && min !== undefined && min !== '';
  const hasMax = max !== null && max !== undefined && max !== '';
  if (!hasMin && !hasMax) return '';
  if (spec.kind === 'single') return `${spec.prefix || ''}${min}${spec.unit}`;
  if (!hasMax) return `${min}${spec.unit}`;
  return `${min}${spec.unit}～${max}${spec.unit}`;
}

/** 把外部文本（Excel 单元格、旧数据）规范化为带单位的存储文本。 */
export function normalizeSpecValue(field, value) {
  if (!SPEC_UNIT_FIELDS[field]) return value;
  const text = String(value ?? '').trim();
  if (!text) return '';
  const parsed = parseSpecValue(field, text);
  return formatSpecValue(field, parsed.min, parsed.max);
}

/**
 * 额定能量（Wh）= 标称电压（V）× 额定容量（mAh）÷ 1000，保留两位小数。
 * 只有两栏都是不带公差的纯数字（可带 V / mV / mAh 单位）时才计算；带公差（3.7±0.2）、范围或文字说明的返回 null，由用户自己填。
 */
export function computeRatedEnergy(voltage, capacity) {
  const plainNumber = (text) => {
    const cleaned = String(text ?? '').trim().replace(/[,，\s]/g, '').replace(/(mv|mah|v)$/i, '').toLowerCase();
    return /^\d+(?:\.\d+)?$/.test(cleaned) ? Number(cleaned) : null;
  };
  const volts = plainNumber(voltage);
  const milliampHours = plainNumber(capacity);
  if (!volts || !milliampHours) return null;
  return Math.round(volts * milliampHours / 1000 * 100) / 100;
}
