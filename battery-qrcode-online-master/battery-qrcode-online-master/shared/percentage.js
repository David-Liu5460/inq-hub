/** 质量占比：兼容单值（2.5）与范围（1-5、1～5、1%~5%），统一输出可展示文本与进度条上限。 */
export function parsePercentage(value) {
  if (value == null || value === '') return null;
  const text = String(value).trim();
  if (!text) return null;
  const normalized = text.replace(/[%％]/g, '').trim();
  const range = normalized.match(/^(\d+(?:\.\d+)?)\s*[-~～]\s*(\d+(?:\.\d+)?)$/);
  if (range) {
    const min = Number(range[1]);
    const max = Number(range[2]);
    if (Number.isFinite(min) && Number.isFinite(max)) return { min, max, display: `${range[1]}%～${range[2]}%` };
  }
  const single = Number(normalized);
  if (Number.isFinite(single)) return { min: single, max: single, display: `${normalized}%` };
  return null;
}

/** 表单输入时去掉自带 %，避免展示成 2.5%%；范围写法原样保留。 */
export function normalizePercentageInput(value) {
  return String(value ?? '').trim().replace(/[%％]+$/, '').trim();
}

/** 公开页展示：无效值保留原文并补 %，有效范围按 x%～y%。 */
export function formatPercentage(value) {
  if (value == null || value === '') return '';
  const parsed = parsePercentage(value);
  if (parsed) return parsed.display;
  const text = String(value).trim();
  return /[%％]$/.test(text) ? text : `${text}%`;
}
