import { COMPLIANCE_FIELD_LABELS } from './companyCompliance.js';
import { CARBON_METHODOLOGIES, RECYCLED_METALS } from './carbonFootprint.js';
import { ATTACHMENT_TYPE_LABELS, BRAND_MODES, PRODUCT_FIELD_LABELS, STANDARD_CERTIFICATES } from './productOptions.js';

/** 字段展示名：优先用产品字段字典，缺失时给中文名，避免把英文 key 直接露给用户。 */
const EXTRA_LABELS = {
  internalName: '对内命名', customerName: '客户名称', templateId: '套用模板', docEnabled: '在线符合性声明',
  docSignatureId: '声明签名', docStampEnabled: '声明文件盖章', labelTemplateId: '信息总览标签',
  images: '产品图片', sectionIcons: '板块图标', inheritedFields: '安全与合规引用方式',
  brandMode: '品牌显示', brandCustom: '自定义品牌', attachments: '检测报告 / 证书',
  recycledMetals: '钴锂镍铅再生料比例', carbonFootprintMethodology: '碳足迹核算方法学',
  carbonFootprintDeclarationVersion: '碳足迹声明版本', carbonFootprintDeclarationDate: '碳足迹声明日期',
  productNameEn: '产品名称（英文）', docResponsibility: 'DoC 声明责任', docRegulations: 'DoC 适用法规',
  docStandards: 'DoC 引用标准', docNotifiedBody: 'DoC 公告机构',
};
/** 对象内部子字段的中文名（表单 ObjectList 的列），兜底避免露出 name / percentage 等英文 key。 */
const SUB_FIELD_LABELS = {
  name: '名称', formula: '化学式', result: '检测结果', percentage: '占比', value: '值',
  label: '名称', text: '内容', title: '标题', reportType: '报告类型', type: '类型',
  url: '链接', fileName: '文件名', displayNameEn: '英文名', key: '图标', icon: '图标',
  html: '正文', items: '条目', texts: '文案', images: '图片', layout: '排版', mediaFirst: '图片优先',
  cobalt: '钴', lithium: '锂', nickel: '镍', lead: '铅', shareEnabled: '单独分享', sharePath: '分享链接',
};
/** 枚举字段的取值中文名，避免显示 company / hidden / methodA 这类英文码。 */
const BRAND_MODE_LABELS = Object.fromEntries(BRAND_MODES.map((item) => [item.value, item.label]));
const CARBON_METHOD_LABELS = Object.fromEntries(CARBON_METHODOLOGIES.map((item) => [item.value, item.label]));
const RECYCLED_METAL_LABELS = Object.fromEntries(RECYCLED_METALS.map((item) => [item.key, `${item.label} ${item.symbol}`]));
const fieldLabel = (field) => EXTRA_LABELS[field] || PRODUCT_FIELD_LABELS[field] || SUB_FIELD_LABELS[field] || field;

/**
 * ObjectList 数组的列定义，与 ProductFields.jsx 的表单列保持一致：
 * key 为字段名，label 为带值展示的中文标签，bracket 为括号紧凑展示，sep 为列间分隔符，suffix 为单位后缀。
 */
const ARRAY_COLUMNS = {
  rawMaterials: [{ key: 'name' }, { key: 'percentage', label: '占比', bracket: true, suffix: '%' }],
  recycledContent: [{ key: 'name' }, { key: 'percentage', label: '再生含量', bracket: true, suffix: '%' }],
  hazardousSubstances: [{ key: 'name' }, { key: 'formula', bracket: true }, { key: 'result', sep: ' · ' }],
  otherHazardousSubstances: [{ key: 'name' }, { key: 'formula', bracket: true }, { key: 'result', sep: ' · ' }],
  customSpecifications: [{ key: 'name' }, { key: 'value', sep: '：' }],
};

/** 检测报告 / 证书（附件）字段的中文展示名与取值格式化。 */
const ATTACHMENT_FIELDS = {
  displayName: '展示名称', displayNameEn: '英文展示名称', reportType: '附件类型',
  standardType: '清单项', reportNo: '报告/证书编号', validUntil: '有效期至', downloadable: '允许下载',
  shareEnabled: '单独分享链接',
};
const STANDARD_CERT_NAMES = Object.fromEntries(STANDARD_CERTIFICATES.map((item) => [item.value, item.name]));
const formatAttachmentField = (key, value) => {
  if (key === 'reportType') return ATTACHMENT_TYPE_LABELS[value] || value || '检测报告';
  if (key === 'standardType') return STANDARD_CERT_NAMES[value] || (value ? String(value) : '清单外');
  if (key === 'downloadable') return value === 0 || value === false ? '仅在线预览' : '可下载';
  if (key === 'shareEnabled') return value ? '已开启' : '未开启';
  if (key === 'validUntil') return value ? String(value).slice(0, 10) : '长期有效';
  return value == null || value === '' ? '（空）' : stripHtml(String(value));
};
/** 把一份附件渲染成与附件区一致的行文本，不露英文 key。 */
const formatAttachment = (item) => {
  if (!item || typeof item !== 'object') return '（空）';
  const name = item.displayName || item.originalName || `附件 #${item.id}`;
  const type = formatAttachmentField('reportType', item.reportType);
  const extra = [
    item.reportNo ? `编号 ${item.reportNo}` : '',
    `有效期 ${formatAttachmentField('validUntil', item.validUntil)}`,
    formatAttachmentField('downloadable', item.downloadable),
    (item.shareEnabled || item.sharePath) ? '已开启单独分享' : '',
  ].filter(Boolean).join('，');
  return clip(`${name}（${type} · ${extra}）`, 140);
};

/** 把枚举 / 结构化字段的原始值转成用户能看懂的中文，避免露出 company / pefcr / builtin 等英文码。 */
const formatScalarValue = (field, value) => {
  if (value == null || value === '') return '（空）';
  if (field === 'brandMode') return BRAND_MODE_LABELS[value] || String(value);
  if (field === 'carbonFootprintMethodology') return CARBON_METHOD_LABELS[value] || String(value);
  return null;
};

/** 板块双模式负载（{mode,html}|{mode,items}）与任意复杂值的可读摘要。 */
const stripHtml = (s) => String(s || '').replace(/<[^>]*>/g, ' ').replace(/&(?:nbsp|#160);/gi, ' ').replace(/\s+/g, ' ').trim();
const clip = (s, max = 140) => (s.length > max ? `${s.slice(0, max)}…` : s);

export function summarizeValue(value, max = 140) {
  if (value == null || value === '') return '（空）';
  if (typeof value === 'string') return clip(stripHtml(value) || '（空）', max);
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) {
    if (!value.length) return '（空列表）';
    const parts = value.map((item) => {
      if (!item || typeof item !== 'object') return stripHtml(String(item ?? ''));
      const entries = Object.entries(item).filter(([, v]) => v != null && v !== '');
      if (entries.length === 1) return summarizeValue(entries[0][1], 50);
      return entries.map(([k, v]) => `${SUB_FIELD_LABELS[k] || fieldLabel(k)} ${summarizeValue(v, 50)}`).join('，');
    }).filter(Boolean);
    return clip(`${value.length} 项：${parts.join('；')}`, max);
  }
  if (typeof value === 'object') {
    if (value.mode === 'html') return clip(stripHtml(value.html) || '（空）', max);
    if (value.mode === 'list' && Array.isArray(value.items)) return summarizeValue(value.items, max);
    if (value.mode === 'carousel') {
      const parts = [
        Array.isArray(value.images) ? `${value.images.length} 张图片` : '',
        Array.isArray(value.texts) ? `文案：${value.texts.map((t) => stripHtml(String(t))).filter(Boolean).join('；')}` : '',
        value.layout === 'split' ? '左右分栏' : value.layout === 'stacked' ? '上下堆叠' : '',
        value.mediaFirst ? '图片优先' : '',
      ].filter(Boolean);
      return clip(parts.join('，') || '轮播图（空）', max);
    }
    const entries = Object.entries(value).filter(([, v]) => v != null && v !== '');
    if (!entries.length) return '（空）';
    return clip(entries.map(([k, v]) => `${SUB_FIELD_LABELS[k] || fieldLabel(k)}：${summarizeValue(v, 60)}`).join('；'), max);
  }
  return clip(String(value), max);
}

const stable = (value) => {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stable(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value === undefined ? null : value);
};
const same = (a, b) => stable(a) === stable(b);

/** 把一条数组项渲染成与表单一致的行文本，不出现英文 key。 */
const formatArrayRow = (item, field) => {
  if (item == null || item === '') return '（空）';
  if (typeof item !== 'object') return stripHtml(String(item));
  const cols = ARRAY_COLUMNS[field];
  if (cols) {
    let text = '';
    for (const col of cols) {
      const raw = item[col.key];
      if (raw == null || raw === '') continue;
      const val = `${stripHtml(String(raw))}${col.suffix || ''}`;
      if (col.bracket) text += `（${col.label ? `${col.label} ` : ''}${val}）`;
      else if (col.sep) text += `${col.sep}${val}`;
      else if (col.label) text += `${col.label} ${val}`;
      else text += (text ? ' · ' : '') + val;
    }
    return clip(text || '（空）', 120);
  }
  const entries = Object.entries(item).filter(([, v]) => v != null && v !== '');
  if (!entries.length) return '（空）';
  return clip(entries.map(([k, v]) => `${SUB_FIELD_LABELS[k] || fieldLabel(k)} ${summarizeValue(v, 50)}`).join('，'), 120);
};

/** 数组项的语义标识：优先 name，其次文本内容；同名多条按出现序号区分。 */
const rowKey = (item) => (item && typeof item === 'object'
  ? String(item.name || item.label || item.text || item.title || '').trim()
  : stripHtml(String(item ?? '')));

/**
 * 对象/字符串数组逐项比对，按名称对齐识别新增、删除、内容修改；纯顺序变化不算改动。
 * 返回 { before, after } 两份与表单一致的行文本列表，供弹窗「改前 → 改后」两栏展示。
 */
function diffArrayRows(before, after, field) {
  const group = (list) => {
    const map = new Map();
    const counters = new Map();
    for (const item of list) {
      const base = rowKey(item) || formatArrayRow(item, field);
      const n = counters.get(base) || 0;
      counters.set(base, n + 1);
      const key = `${base}#${n}`;
      const arr = map.get(base) || [];
      arr.push({ key, item, text: formatArrayRow(item, field) });
      map.set(base, arr);
    }
    return map;
  };
  const bMap = group(before), aMap = group(after);
  const beforeLines = [], afterLines = [];
  for (const [name, aItems] of aMap) {
    const bItems = bMap.get(name) || [];
    const pairs = Math.min(aItems.length, bItems.length);
    for (let index = 0; index < pairs; index += 1) {
      if (aItems[index].text !== bItems[index].text) {
        beforeLines.push(bItems[index].text);
        afterLines.push(aItems[index].text);
      }
    }
    for (let index = pairs; index < aItems.length; index += 1) afterLines.push(aItems[index].text);
  }
  for (const [name, bItems] of bMap) {
    const aCount = aMap.get(name)?.length || 0;
    for (let index = aCount; index < bItems.length; index += 1) beforeLines.push(bItems[index].text);
  }
  return { before: beforeLines, after: afterLines };
}

/**
 * 比对检测报告 / 证书列表（按 id 对齐，新增的待上传附件用临时标识），
 * 产出与表单一致的「改前 / 改后」两栏文本，列出新增、删除及信息变更。
 */
function diffAttachments(before, after) {
  const keyOf = (item) => (Number(item?.id) > 0 ? `id:${item.id}` : `tmp:${stable(item)}`);
  const bMap = new Map((before || []).map((item) => [keyOf(item), item]));
  const aMap = new Map((after || []).map((item) => [keyOf(item), item]));
  const beforeLines = [], afterLines = [];
  for (const [key, item] of aMap) {
    const old = bMap.get(key);
    if (!old) { afterLines.push(`+ ${formatAttachment(item)}`); continue; }
    const changed = Object.keys(ATTACHMENT_FIELDS).filter((f) => !same(old[f], item[f]));
    if (!changed.length) continue;
    const describe = (one) => {
      const name = one.displayName || one.originalName || `附件 #${one.id}`;
      return `${name}：${changed.map((f) => `${ATTACHMENT_FIELDS[f]} ${formatAttachmentField(f, one[f])}`).join('，')}`;
    };
    beforeLines.push(`- ${clip(describe(old), 160)}`);
    afterLines.push(`+ ${clip(describe(item), 160)}`);
  }
  for (const [key, item] of bMap) if (!aMap.has(key)) beforeLines.push(`- ${formatAttachment(item)}`);
  return { before: beforeLines, after: afterLines };
}

const formatSectionIcon = (icon) => {
  if (!icon || typeof icon !== 'object') return '（无）';
  if (icon.type === 'upload') return `上传图标${icon.name ? `（${stripHtml(icon.name)}）` : ''}`;
  return `内置图标${icon.key ? `（${icon.key}）` : ''}`;
};

/** 把结构化 / 枚举字段转成用户能看懂的中文文本；返回 null 表示不是特殊字段，走通用摘要。 */
const formatStructuredValue = (field, value) => {
  if (value == null || value === '') return '（空）';
  const scalar = formatScalarValue(field, value);
  if (scalar !== null) return scalar;
  if (field === 'recycledMetals' && typeof value === 'object' && !Array.isArray(value)) {
    return Object.entries(value).filter(([, v]) => v != null && v !== '')
      .map(([k, v]) => `${RECYCLED_METAL_LABELS[k] || SUB_FIELD_LABELS[k] || k} ${v}%`).join('；') || '（空）';
  }
  if (field === 'sectionIcons' && typeof value === 'object' && !Array.isArray(value)) {
    return Object.entries(value).filter(([, v]) => v != null && v !== '')
      .map(([k, v]) => `${EXTRA_LABELS[k] || PRODUCT_FIELD_LABELS[k] || COMPLIANCE_FIELD_LABELS[k] || k}：${formatSectionIcon(v)}`).join('；') || '（无图标）';
  }
  return null;
};

/** 对比单个字段的改前 / 改后可读文本；无实质改动时返回 null。 */
function diffFieldValue(field, oldVal, newVal, max) {
  if (field === 'attachments' && (Array.isArray(oldVal) || Array.isArray(newVal))) {
    const d = diffAttachments(oldVal, newVal);
    return d.before.length || d.after.length
      ? { before: clip(d.before.join('；'), max), after: clip(d.after.join('；'), max) }
      : null;
  }
  if (field === 'images') {
    const count = (v) => (Array.isArray(v) ? v.length : 0);
    if (same(oldVal, newVal)) return null;
    return count(oldVal) === count(newVal)
      ? { before: `${count(oldVal)} 张图片`, after: `${count(oldVal)} 张图片（图片已更换）` }
      : { before: `${count(oldVal)} 张图片`, after: `${count(newVal)} 张图片` };
  }
  const oldStructured = formatStructuredValue(field, oldVal);
  const newStructured = formatStructuredValue(field, newVal);
  if (oldStructured !== null && newStructured !== null) {
    return oldStructured === newStructured ? null : { before: clip(oldStructured, max), after: clip(newStructured, max) };
  }
  if (Array.isArray(oldVal) && Array.isArray(newVal)) {
    const translate = (list) => (field === 'inheritedFields' ? list.map((item) => COMPLIANCE_FIELD_LABELS[item] || item) : list);
    const d = diffArrayRows(translate(oldVal), translate(newVal), field);
    return d.before.length || d.after.length
      ? { before: clip(d.before.join('；'), max), after: clip(d.after.join('；'), max) }
      : null;
  }
  return { before: summarizeValue(oldVal, max), after: summarizeValue(newVal, max) };
}

/**
 * 对比两份产品表单快照，产出字段级变更条目 [{ field, label, before, after }]。
 * - 只比对中文主数据（顶层字段）与检测报告 / 证书（attachments），跳过 translations 外文译文；
 *   中文主数据存于顶层字段，外文译文由后台自动翻译补全，不进入用户确认弹窗；
 * - 数组按名称对齐逐项比对，展示与表单一致的行文本，忽略纯顺序变化；
 * - 不限制改动条目数，确保所有改动都显示出来；
 * - 忽略 templateId 这类纯辅助字段与键序/空值差异。
 */
export function diffProductValues(before, after, { maxItems = Infinity } = {}) {
  const a = before && typeof before === 'object' ? before : {};
  const b = after && typeof after === 'object' ? after : {};
  const changes = [];
  const pushChange = (field, valueField, label, oldVal, newVal, max) => {
    if (same(oldVal, newVal)) return;
    const diff = diffFieldValue(valueField, oldVal, newVal, max);
    if (diff) changes.push({ field, label, before: diff.before, after: diff.after });
  };
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const field of keys) {
    if (field === 'templateId' || field === 'translations') continue;
    pushChange(field, field, fieldLabel(field), a[field], b[field], 260);
    if (changes.length >= maxItems) return changes;
  }
  return changes;
}
