import ExcelJS from 'exceljs';
import { BACKGROUND_TRANSLATE_TARGETS } from '../../../shared/autoTranslate.js';
import { CATEGORY_OPTIONS, MAX_REPORT_ATTACHMENTS, CHEMISTRY_PRESETS, CHEMICAL_FORMULA_PRESETS } from '../../../shared/productOptions.js';
import { SPEC_UNIT_FIELDS, normalizeSpecValue } from '../../../shared/specUnits.js';
import { normalizePercentageInput, parsePercentage } from '../../../shared/percentage.js';
import { productPayload } from './products.js';
import { HttpError } from '../utils.js';

const DATA_SHEET = '产品信息';
const GUIDE_SHEET = '填写说明';
const OPTION_SHEET = '选项';
const MAX_IMPORT_ROWS = 500;
const REQUIRED_FIELDS = ['productName', 'model'];

/**
 * Excel 只承载每个产品独有的「识别与规格」信息，以及两类逐产品不同的多项明细。
 * 其余 JSON 类字段（自定义规格、再生材料、认证、灭火剂、产品图片、板块图标）、
 * 内容板块（信息总览、碳足迹说明、安全警告、废旧电池管理、环境与健康影响、符合性声明）
 * 以及内部备注，全部由导入时选择的产品模板承载。
 */
const EXCEL_FIELDS = [
  'productName', 'model', 'internalName', 'customerName', 'batchNo', 'customerOrderNo',
  'category', 'productType', 'chemistry', 'manufacturingDate', 'manufacturePlace',
  'serialNo', 'version', 'weightG', 'nominalVoltage', 'capacityMah', 'energyWh',
  'dimensions', 'inpNo', 'reportNo', 'cycleLife',
  'chargeCurrent', 'dischargeCurrent', 'maxChargeCurrent', 'maxDischargeCurrent',
  'chargeCutoffVoltage', 'dischargeCutoffVoltage',
  'chargeTemp', 'dischargeTemp', 'storageTemp', 'thicknessExpansion',
  'carbonFootprintKgCo2e', 'hazardousSubstances', 'otherHazardousSubstances', 'rawMaterials',
];

const headers = {
  productName: '产品名称', model: '型号', internalName: '对内命名', customerName: '客户名称',
  batchNo: '批次号', customerOrderNo: '客户单号', category: '电池类别', productType: '产品类型', chemistry: '化学体系',
  manufacturingDate: '生产日期', manufacturePlace: '制造地点', serialNo: '序列号', version: '法规信息版本',
  weightG: '重量(g)', nominalVoltage: '标称电压(V)', capacityMah: '容量(mAh)', energyWh: '能量(Wh)',
  dimensions: '尺寸', inpNo: 'INP编号', reportNo: '报告编号', cycleLife: '循环寿命',
  chargeCurrent: '标准充电电流(C)', dischargeCurrent: '标准放电电流(C)',
  maxChargeCurrent: '最大充电电流(C)', maxDischargeCurrent: '最大放电电流(C)',
  chargeCutoffVoltage: '充电截止电压(V)', dischargeCutoffVoltage: '放电截止电压(V)',
  chargeTemp: '充电温度范围(℃)', dischargeTemp: '放电温度范围(℃)', storageTemp: '储存温度范围(℃)',
  thicknessExpansion: '厚度膨胀(%)', carbonFootprintKgCo2e: '碳足迹(kgCO2e)',
  hazardousSubstances: '有害物质（名称|化学式|说明）',
  otherHazardousSubstances: '有害物质（除铅镉汞以外）（名称|化学式|说明）',
  rawMaterials: '关键原材料（名称|占比%）',
};

// 多项明细列：项与项之间用「；」，同一项的多个值用「|」
const MULTI_ITEM_FIELDS = {
  hazardousSubstances: ['name', 'formula', 'result'],
  otherHazardousSubstances: ['name', 'formula', 'result'],
  rawMaterials: ['name', 'percentage'],
};
const WIDE_FIELDS = new Set(['hazardousSubstances', 'otherHazardousSubstances', 'rawMaterials']);

function fieldHeader(key) {
  const label = headers[key];
  if (!label) throw new Error(`缺少导入字段 ${key} 的中文表头`);
  return `${label}${REQUIRED_FIELDS.includes(key) ? '*' : ''}`;
}

function cellValue(cell) {
  const value = cell.value;
  if (value == null) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object') return String(value.text || value.result || value.richText?.map((item) => item.text).join('') || '').trim();
  return String(value).trim();
}

/**
 * 单格多项文本 → 对象数组 JSON。
 * 「六氟磷酸锂|LiPF₆|含有；铅|Pb|未检出」→ [{name:'六氟磷酸锂',formula:'LiPF₆',result:'含有'},{name:'铅',formula:'Pb',result:'未检出'}]
 * 省略靠后的值（如「铅|Pb」「铅」）也允许；占比自动去掉 % 存为数字。
 */
function multiItemCell(value, keys) {
  const text = String(value || '').trim();
  if (!text) return '';
  const items = text.split(/[；;\n]+/).map((entry) => {
    const parts = entry.split('|').map((part) => part.trim());
    if (!parts[0]) return null;
    const item = {};
    keys.forEach((key, index) => {
      const raw = parts[index] ?? '';
      if (!raw) return;
      if (key === 'percentage') {
        const value = normalizePercentageInput(raw);
        const parsed = parsePercentage(value);
        if (parsed) item[key] = parsed.min === parsed.max ? parsed.min : value;
      } else item[key] = raw;
    });
    return item;
  }).filter(Boolean);
  return items.length ? JSON.stringify(items) : '';
}

function headerIndex(sheet) {
  const map = new Map();
  sheet.getRow(1).eachCell((cell, column) => {
    const text = cellValue(cell);
    if (text && !map.has(text)) map.set(text, column);
  });
  return map;
}

/** 按中文表头定位列，允许表头省略必填星号。 */
function findFieldColumn(headerMap, key) {
  return headerMap.get(fieldHeader(key)) ?? headerMap.get(headers[key]);
}

function guideSections() {
  const categories = CATEGORY_OPTIONS.map((item) => item.value).join(' / ');
  return [
    ['前置条件', '批量导入前，请先在「产品模板」页创建一个产品模板，把一批产品共用的内容填在模板里：自定义规格、再生材料含量、合规认证、适用灭火剂、产品图片、板块图标，以及信息总览、碳足迹核算说明、安全警告、废旧电池预防与管理、环境与健康影响、符合性声明、内部备注。导入时选择该模板，这些内容会自动应用到本批所有产品。有害物质与关键原材料可在模板里设通用值，也可在 Excel 里逐产品填写，Excel 优先。'],
    ['填写方式', `只需填写「${DATA_SHEET}」工作表：第 1 行是表头，第 2 行起一行一个产品，全部使用中文主数据。整行留空会自动跳过，不需要任何标记列。各字段的填写示例见本说明下方的「填写示例」。请勿删除或改名表头。`],
    ['多项数据的写法', '「有害物质（名称|化学式|说明）」「有害物质（除铅镉汞以外）（名称|化学式|说明）」和「关键原材料（名称|占比%）」这几列，一个单元格写多条：每一项内部用竖线 | 分隔多个值，项与项之间用中文分号；分隔。举例：有害物质填「六氟磷酸锂|LiPF₆|含有；铅|Pb|未检出；镉|Cd|未检出」，会生成 3 条，第一条的名称是「六氟磷酸锂」、化学式「LiPF₆」、检测结果「含有」；关键原材料填「锂|2.48%；钴|1.12%；石墨|20%」，会生成 3 条，单值占比自动去掉 % 存为数字，范围（如 1-5% 或 1～5%）保留为区间原文。靠后的值可以省略，例如「铅|Pb」或只写「铅」；只填多个名称可写「铅；镉；汞」。化学式或说明文字里请不要再使用 | 和；。这些列留空时采用产品模板里的值。'],
    ['化学式与化学体系', `「化学体系」和有害物质明细里的「化学式」支持化学方程式写法：可直接用 Unicode 下标（₀₁₂₃₄₅₆₇₈₉）、电荷上标（⁺⁻）和反应箭头（⇌→），公开追溯页会原样清晰展示，例如 LiFePO₄、LiPF₆、LiFePO₄ ⇌ FePO₄ + Li⁺ + e⁻。隐藏的「${OPTION_SHEET}」工作表 B/C 列列出了行业常用化学体系与化学式预设，可复制使用；这两列只做参考，不限制自由输入。`],
    ['模板与 Excel 的关系', '产品模板是预设值：Excel 中留空的字段采用模板里的值，填了则以 Excel 为准。产品名称与型号必须逐行在 Excel 填写，不能用模板代替。导入的产品会记录所用模板，之后修改模板不会改动已导入的产品。'],
    ['必填与唯一性', '表头带 * 的「产品名称」「型号」为必填。同一企业下同一型号只能有一个主产品：文件内型号不能重复，也不能与已有主产品型号重复，否则整批都不导入。面向不同客户的同型号内容，请导入后在产品列表展开该产品，用「添加子产品」承载。'],
    ['多语言', `不需要填写任何语言工作表或英文内容。导入后系统默认按中文内容补齐英文；首次发布会自动翻译其余 ${BACKGROUND_TRANSLATE_TARGETS.length} 种语言，可在产品列表「语言翻译」列查看进度。需要人工校订英文时请在产品编辑页填写，自动翻译不会覆盖人工英文。模板中已填写的多语言译文也会一并应用。`],
    ['导入后的状态', '导入的产品一律为草稿，不会自动发布，也不会生成公开追溯二维码。请在产品列表勾选后点「批量发布」（首次发布会自动翻译多国语言，并可按型号生成一张二维码），或逐个编辑后再发布。'],
    ['附件', `检测报告、证书等 PDF 不在 Excel 内填写，导入后进入产品编辑页上传，每个产品最多 ${MAX_REPORT_ATTACHMENTS} 份；模板里的「报告编号」只是文本字段，不会生成附件。`],
    ['法规信息版本', '「法规信息版本」是公开追溯页「产品标识」区展示的合规法规编号，例如 (EU) 2023/1542；它不是产品型号版本，也不是系统的发布版本号。所有语言共用同一个值。新建产品表单默认填 (EU) 2023/1542；导入时请照示例填写或在产品模板里统一维护，Excel 与模板都留空则公开页该字段为空。'],
    ['数值与单位', '重量、电压、容量、能量按文本保存，可写「60（±5）」这类公差描述；碳足迹必须填数字（kgCO2e）。电流、温度、厚度膨胀、截止电压的单位由系统固定，单元格只填数值或区间：0.2 → 0.2C、4.2 → 4.2V、8 → ≤8%、0-45 或 0~45 → 0℃～45℃、-10-60 → -10℃～60℃、20±5 → 15℃～25℃。'],
    ['电池类别', `「电池类别」列已配置下拉选项（数据来自隐藏的「${OPTION_SHEET}」工作表），也可以直接填写自定义类别。内置选项：${categories}。`],
    ['对内命名', '仅后台列表与二维码选择时可见，不会出现在公开追溯页；Excel 留空时采用模板值，模板也未填则默认「主产品」。'],
    ['客户名称', '仅后台管理使用，用于把同一客户的不同批次子产品归组折叠；不会出现在公开追溯页或二维码内容中，Excel 留空时采用模板值。'],
    ['限制', `单次最多导入 ${MAX_IMPORT_ROWS} 行（${MAX_IMPORT_ROWS} 个产品），Excel 文件不超过 30MB。`],
  ];
}

function exampleRow() {
  return {
    productName: '聚合物锂离子电池',
    model: '1260110',
    internalName: '主产品',
    customerName: '客户 A',
    batchNo: '20261005-001',
    customerOrderNo: 'PO-20261005-001',
    category: CATEGORY_OPTIONS[0].value,
    productType: '聚合物锂离子电芯',
    chemistry: 'Li-ion / LiCoO₂ / C',
    manufacturingDate: '2026-10-05',
    manufacturePlace: '广东深圳',
    serialNo: 'SN20261005001',
    version: '(EU) 2023/1542',
    weightG: 5.5,
    nominalVoltage: 3.7,
    capacityMah: 200,
    energyWh: 0.74,
    dimensions: '1.2×60×110 mm',
    inpNo: 'INP-2026-001',
    reportNo: 'UN38.3-2026-001',
    cycleLife: '≥500 次（0.2C，25℃）',
    chargeCurrent: '0.2',
    dischargeCurrent: '0.2',
    maxChargeCurrent: '1.0',
    maxDischargeCurrent: '1.5',
    chargeCutoffVoltage: '4.2',
    dischargeCutoffVoltage: '2.75',
    chargeTemp: '0-45',
    dischargeTemp: '-10-60',
    storageTemp: '20-25',
    thicknessExpansion: '8',
    carbonFootprintKgCo2e: 0.42,
    hazardousSubstances: '六氟磷酸锂|LiPF₆|含有；铅|Pb|未检出；镉|Cd|未检出',
    otherHazardousSubstances: '六氟磷酸锂|LiPF₆|含有',
    rawMaterials: '锂|2.48%；钴|1.12%；石墨|20%',
  };
}

function templateColumns() {
  return EXCEL_FIELDS.map((key) => ({ header: fieldHeader(key), key, width: WIDE_FIELDS.has(key) ? 46 : 22 }));
}

export function createProductTemplate() {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = '硬蚂电池追溯查询服务';

  const guide = workbook.addWorksheet(GUIDE_SHEET);
  guide.getColumn(1).width = 24;
  guide.getColumn(2).width = 118;
  const title = guide.addRow(['硬蚂电池追溯查询服务 · 产品信息批量导入模板']);
  title.font = { bold: true, size: 16, color: { argb: 'FF17634A' } };
  title.height = 30;
  guide.mergeCells(1, 1, 1, 2);
  const head = guide.addRow(['项目', '说明']);
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF17634A' } };
  for (const [topic, text] of guideSections()) {
    const row = guide.addRow([topic, text]);
    row.getCell(1).font = { bold: true };
    row.getCell(1).alignment = { vertical: 'top' };
    row.getCell(2).alignment = { wrapText: true, vertical: 'top' };
    row.height = Math.min(150, 16 * (Math.ceil(text.length / 56) + 1));
  }
  // 示例放在说明表里做对照，数据表保持纯净，用户从第 2 行起直接录入
  const sampleHead = guide.addRow(['填写示例（在「产品信息」第 2 行起按一行一个产品填写）']);
  sampleHead.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  sampleHead.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF17634A' } };
  const sample = exampleRow();
  for (const key of EXCEL_FIELDS) {
    const row = guide.addRow([fieldHeader(key), String(sample[key] ?? '')]);
    row.getCell(1).font = { bold: true };
    row.getCell(2).alignment = { wrapText: true, vertical: 'top' };
  }
  guide.views = [{ state: 'frozen', ySplit: 2 }];

  // 选项工作表：A 列为电池类别下拉源，B/C 列提供化学体系与化学式预设供参考复制（不做强制下拉，允许化学方程式自由输入）
  const optionSheet = workbook.addWorksheet(OPTION_SHEET, { state: 'hidden' });
  optionSheet.getColumn(1).width = 46;
  optionSheet.getColumn(2).width = 56;
  optionSheet.getColumn(3).width = 56;
  optionSheet.getRow(1).values = ['电池类别可选项', '化学体系预设（可自由输入化学方程式）', '化学式预设（有害物质 formula）'];
  optionSheet.getRow(1).font = { bold: true };
  const presetCount = Math.max(CHEMISTRY_PRESETS.length, CHEMICAL_FORMULA_PRESETS.length);
  for (let i = 0; i < presetCount; i += 1) {
    optionSheet.addRow([CATEGORY_OPTIONS[i]?.value || '', CHEMISTRY_PRESETS[i] || '', CHEMICAL_FORMULA_PRESETS[i] || '']);
  }
  const categoryListFormula = `=${OPTION_SHEET}!$A$2:$A$${CATEGORY_OPTIONS.length + 1}`;

  const sheet = workbook.addWorksheet(DATA_SHEET);
  sheet.columns = templateColumns();
  const categoryColumn = EXCEL_FIELDS.indexOf('category') + 1;
  for (let row = 2; row <= MAX_IMPORT_ROWS + 1; row += 1) {
    sheet.getCell(row, categoryColumn).dataValidation = {
      type: 'list', allowBlank: true, showDropDown: false, showErrorMessage: false, formulae: [categoryListFormula],
    };
  }
  sheet.getRow(1).height = 28;
  sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF17634A' } };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: sheet.columnCount } };
  return workbook;
}

/**
 * 解析导入工作簿。
 * @param workbook ExcelJS 工作簿
 * @param templatePayload 所选产品模板的预设值（camelCase），作为每行产品内容的底稿
 * @returns 清洗后的产品数据（snake_case，可直接写库）
 */
export function parseProductWorkbook(workbook, templatePayload = {}) {
  if (!workbook.worksheets.length) throw new HttpError(400, 'Excel 中没有工作表');
  const sheet = workbook.getWorksheet(DATA_SHEET);
  if (!sheet) throw new HttpError(400, 'Excel 模板不正确：未找到「产品信息」工作表，请在产品列表重新下载最新的导入模板');

  const headerMap = headerIndex(sheet);
  const fieldColumns = EXCEL_FIELDS.map((key) => ({ key, column: findFieldColumn(headerMap, key) }));
  if (REQUIRED_FIELDS.some((key) => !fieldColumns.find((item) => item.key === key).column)) {
    throw new HttpError(400, 'Excel 模板不正确：缺少「产品名称」「型号」表头，请重新下载最新的导入模板');
  }

  const errors = [];
  const records = [];
  let dataRows = 0;
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const body = {};
    fieldColumns.forEach(({ key, column }) => {
      const value = column ? cellValue(row.getCell(column)) : '';
      if (MULTI_ITEM_FIELDS[key]) body[key] = multiItemCell(value, MULTI_ITEM_FIELDS[key]);
      else body[key] = SPEC_UNIT_FIELDS[key] ? normalizeSpecValue(key, value) : value;
    });
    // 整行留空直接跳过，不需要「记录类型」之类的标记列
    if (!EXCEL_FIELDS.some((key) => body[key])) return;
    dataRows += 1;
    if (dataRows > MAX_IMPORT_ROWS) {
      errors.push(`第 ${rowNumber} 行：单次最多导入 ${MAX_IMPORT_ROWS} 个产品`);
      return;
    }
    // 模板打底，Excel 中实际填写的值覆盖；产品名称与型号必须由 Excel 逐行提供。
    const merged = { ...templatePayload };
    for (const key of EXCEL_FIELDS) if (body[key] !== '' && body[key] != null) merged[key] = body[key];
    merged.productName = body.productName;
    merged.model = body.model;
    if (!merged.productName || !merged.model) {
      errors.push(`第 ${rowNumber} 行：产品名称和型号为必填项`);
      return;
    }
    try { records.push(productPayload(merged)); } catch (error) { errors.push(`第 ${rowNumber} 行：${error.message}`); }
  });
  if (errors.length) throw new HttpError(400, 'Excel 校验失败', errors.slice(0, 20));
  if (!records.length) throw new HttpError(400, '没有可导入的产品数据');
  return records;
}
