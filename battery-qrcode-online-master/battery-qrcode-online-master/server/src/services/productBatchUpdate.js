import { HttpError } from '../utils.js';
import { assertDocSignature } from './docDeclarations.js';
import { resolveLabelTemplateId } from './labelTemplates.js';
import { cleanValue, productFields } from './products.js';
import { COMPLIANCE_FIELDS } from '../../../shared/companyCompliance.js';
import { TRANSLATABLE_FIELDS } from '../../../shared/languages.js';

/**
 * 产品信息批量修改（仅超级管理员）：识别与制造 / 规格与合规 / 展示与声明里适合统一修改的字段白名单。
 * 每个操作是「不改 / 清空 / 统一设为」三态之一，route 只提交后两种。
 * kind：text（字符串）/ json（数组、对象类 JSON 字段）/ number / bool / id / special（自定义校验）。
 */
export const BATCH_EDITABLE_FIELDS = [
  // 识别与制造
  { key: 'productName', label: '产品名称', kind: 'text', translatable: true, allowClear: false },
  { key: 'productType', label: '产品类型', kind: 'text', translatable: true },
  { key: 'category', label: '电池类别', kind: 'text', translatable: true },
  { key: 'batchNo', label: '生产批次', kind: 'text' },
  { key: 'customerOrderNo', label: '订单号', kind: 'text' },
  { key: 'customerName', label: '客户名称', kind: 'text', allowClear: true },
  { key: 'serialNo', label: '序列号', kind: 'text' },
  { key: 'version', label: '法规信息版本', kind: 'text' },
  { key: 'manufacturingDate', label: '制造日期', kind: 'text' },
  { key: 'manufacturePlace', label: '制造地点', kind: 'text', translatable: true },
  // 规格与运行
  { key: 'chemistry', label: '化学体系', kind: 'text' },
  { key: 'dimensions', label: '尺寸', kind: 'text' },
  { key: 'weightG', label: '重量', kind: 'text' },
  { key: 'nominalVoltage', label: '标称电压', kind: 'text' },
  { key: 'capacityMah', label: '额定容量', kind: 'text' },
  { key: 'energyWh', label: '额定能量', kind: 'text' },
  { key: 'cycleLife', label: '循环寿命', kind: 'text', translatable: true },
  { key: 'chargeCurrent', label: '标准充电电流', kind: 'text' },
  { key: 'dischargeCurrent', label: '标准放电电流', kind: 'text' },
  { key: 'maxChargeCurrent', label: '最大充电电流', kind: 'text' },
  { key: 'maxDischargeCurrent', label: '最大放电电流', kind: 'text' },
  { key: 'chargeCutoffVoltage', label: '充电截止电压', kind: 'text' },
  { key: 'dischargeCutoffVoltage', label: '放电截止电压', kind: 'text' },
  { key: 'chargeTemp', label: '充电温度范围', kind: 'text' },
  { key: 'dischargeTemp', label: '放电温度范围', kind: 'text' },
  { key: 'storageTemp', label: '储存温度范围', kind: 'text' },
  { key: 'thicknessExpansion', label: '厚度膨胀', kind: 'text' },
  { key: 'inpNo', label: 'INP 编号', kind: 'text' },
  { key: 'reportNo', label: '主报告编号', kind: 'text' },
  // 安全与合规
  { key: 'extinguishingAgents', label: '适用灭火剂', kind: 'json', translatable: true },
  { key: 'certifications', label: '合规认证', kind: 'json' },
  { key: 'hazardousSubstances', label: '有害物质', kind: 'json', clearOnly: true, translatable: true },
  { key: 'otherHazardousSubstances', label: '有害物质（除铅镉汞以外）', kind: 'json', clearOnly: true, translatable: true },
  { key: 'rawMaterials', label: '原材料', kind: 'json', clearOnly: true, translatable: true },
  { key: 'recycledContent', label: '再生材料', kind: 'json', clearOnly: true, translatable: true },
  { key: 'recycledMetals', label: '再生料比例', kind: 'json', clearOnly: true },
  { key: 'carbonFootprintKgCo2e', label: '碳足迹', kind: 'number' },
  { key: 'carbonFootprintMethodology', label: '碳足迹核算方法学', kind: 'text' },
  { key: 'carbonFootprintDeclarationVersion', label: '碳足迹声明版本', kind: 'text' },
  { key: 'carbonFootprintDeclarationDate', label: '碳足迹声明日期', kind: 'text' },
  { key: 'overview', label: '信息总览', kind: 'json', clearOnly: true },
  // 展示与声明
  { key: 'brandMode', label: '品牌显示方式', kind: 'text', allowClear: false },
  { key: 'brandCustom', label: '自定义品牌', kind: 'text' },
  { key: 'docEnabled', label: '在线生成 DoC 声明文件', kind: 'bool', allowClear: false },
  { key: 'docStampEnabled', label: '声明文件盖章', kind: 'bool', allowClear: false },
  { key: 'docSignatureId', label: '声明文件签名', kind: 'id' },
  { key: 'labelTemplateId', label: '信息总览展示的标签版式', kind: 'id' },
  { key: 'inheritedFields', label: '合规板块引用企业统一配置', kind: 'special', allowClear: false },
  { key: 'notes', label: '内部备注', kind: 'text' },
];

const fieldByKey = new Map(BATCH_EDITABLE_FIELDS.map((field) => [field.key, field]));

/** 清洗一次批量修改的操作列表，返回 { ops: [{ key, label, action, column, cleaned }], translatableKeys }。 */
export function normalizeBatchOperations(operations) {
  if (!Array.isArray(operations) || !operations.length) throw new HttpError(400, '请选择需要统一修改的字段');
  const seen = new Set();
  const ops = [];
  for (const operation of operations) {
    const key = String(operation?.field || '').trim();
    const field = fieldByKey.get(key);
    if (!field) throw new HttpError(400, `不支持统一修改的字段：${key || '（空）'}`);
    if (seen.has(key)) throw new HttpError(400, `字段「${field.label}」重复，请只保留一条`);
    seen.add(key);
    const action = operation?.action === 'clear' ? 'clear' : 'set';
    if (action === 'clear' && field.allowClear === false) throw new HttpError(400, `「${field.label}」不支持清空`);
    if (action === 'set' && field.clearOnly) throw new HttpError(400, `「${field.label}」只能批量清空，请在单个产品里编辑内容`);
    let cleaned = null;
    if (action === 'set') {
      if (key === 'inheritedFields') {
        cleaned = operation.value === 'company' ? JSON.stringify([...COMPLIANCE_FIELDS]) : JSON.stringify([]);
      } else if (field.kind === 'bool') {
        cleaned = cleanValue(key, operation.value === true || operation.value === 1 || operation.value === '1');
      } else if (field.kind === 'id') {
        cleaned = cleanValue(key, operation.value);
        if (cleaned == null) throw new HttpError(400, `请为「${field.label}」选择内容`);
      } else {
        cleaned = cleanValue(key, operation.value);
        if (cleaned == null && key === 'productName') throw new HttpError(400, '「产品名称」统一设为空是不允许的');
        if (cleaned == null && key === 'brandMode') throw new HttpError(400, '请选择品牌显示方式');
      }
    }
    ops.push({ key, label: field.label, action, column: productFields[key], cleaned, translatable: Boolean(field.translatable) });
  }
  // 品牌显示为「自定义」时必须同时统一设置自定义品牌名称
  const brandMode = ops.find((op) => op.key === 'brandMode');
  const brandCustom = ops.find((op) => op.key === 'brandCustom');
  if (brandMode?.cleaned === 'custom' && !brandCustom?.cleaned) {
    throw new HttpError(400, '品牌显示方式改为「自定义」时，需要同时统一设置自定义品牌名称');
  }
  return ops;
}

/** 签名、标签版式等需要按企业校验的引用，落库前逐个验证。 */
export async function assertBatchOperationRefs(query, companyId, ops) {
  for (const op of ops) {
    if (op.key === 'docSignatureId' && op.action === 'set') await assertDocSignature(companyId, op.cleaned);
    if (op.key === 'labelTemplateId' && op.action === 'set') op.cleaned = await resolveLabelTemplateId(query, companyId, op.cleaned);
  }
}

/**
 * 从产品的 translations（{语言: {字段: 译文}}）里移除被统一修改的多语言字段：
 * 统一修改的是中文主内容，旧译文不再对应，避免公开页按语言显示过期译文。
 */
export function stripTranslationsForFields(translationsJson, fields) {
  if (!fields.length) return null;
  // mysql2 会把 JSON 列解析成对象：既接受字符串也接受对象
  let translations = translationsJson;
  if (typeof translations === 'string') {
    try { translations = JSON.parse(translationsJson || '{}'); } catch { translations = {}; }
  }
  if (!translations || typeof translations !== 'object') return JSON.stringify({});
  const removed = new Set(fields);
  const result = {};
  for (const [lang, langFields] of Object.entries(translations)) {
    // zh 是中文主内容，不算译文，不动
    if (lang === 'zh') { result[lang] = langFields; continue; }
    if (!langFields || typeof langFields !== 'object' || Array.isArray(langFields)) continue;
    const kept = {};
    for (const [fieldKey, value] of Object.entries(langFields)) {
      if (!removed.has(fieldKey)) kept[fieldKey] = value;
    }
    result[lang] = kept;
  }
  return JSON.stringify(result);
}

/** 本次操作里涉及的多语言字段（决定要不要清译文、重算翻译基线）。 */
export const translatableKeysOf = (ops) => ops.filter((op) => op.translatable).map((op) => op.key);

/** 白名单字段对应的中文标签：用于日志与结果汇总。 */
export const BATCH_FIELD_LABELS = Object.fromEntries(BATCH_EDITABLE_FIELDS.map((field) => [field.key, field.label]));
