export const DEFAULT_LANGUAGE = 'zh';

export const LANGUAGE_OPTIONS = [
  { code: 'zh', label: '简体中文', nativeName: '中文', flag: '🇨🇳' },
  { code: 'en', label: '英语', nativeName: 'English', flag: '🇬🇧' },
  { code: 'de', label: '德语', nativeName: 'Deutsch', flag: '🇩🇪' },
  { code: 'fr', label: '法语', nativeName: 'Français', flag: '🇫🇷' },
  { code: 'es', label: '西班牙语', nativeName: 'Español', flag: '🇪🇸' },
  { code: 'it', label: '意大利语', nativeName: 'Italiano', flag: '🇮🇹' },
  { code: 'nl', label: '荷兰语', nativeName: 'Nederlands', flag: '🇳🇱' },
  { code: 'pt', label: '葡萄牙语', nativeName: 'Português', flag: '🇵🇹' },
  { code: 'pl', label: '波兰语', nativeName: 'Polski', flag: '🇵🇱' },
  { code: 'sv', label: '瑞典语', nativeName: 'Svenska', flag: '🇸🇪' },
  { code: 'da', label: '丹麦语', nativeName: 'Dansk', flag: '🇩🇰' },
  { code: 'fi', label: '芬兰语', nativeName: 'Suomi', flag: '🇫🇮' },
  { code: 'hr', label: '克罗地亚语', nativeName: 'Hrvatski', flag: '🇭🇷' },
  { code: 'bg', label: '保加利亚语', nativeName: 'Български', flag: '🇧🇬' },
  { code: 'cs', label: '捷克语', nativeName: 'Čeština', flag: '🇨🇿' },
  { code: 'et', label: '爱沙尼亚语', nativeName: 'Eesti', flag: '🇪🇪' },
  { code: 'el', label: '希腊语', nativeName: 'Ελληνικά', flag: '🇬🇷' },
  { code: 'hu', label: '匈牙利语', nativeName: 'Magyar', flag: '🇭🇺' },
  { code: 'ga', label: '爱尔兰语', nativeName: 'Gaeilge', flag: '🇮🇪' },
  { code: 'lv', label: '拉脱维亚语', nativeName: 'Latviešu', flag: '🇱🇻' },
  { code: 'lt', label: '立陶宛语', nativeName: 'Lietuvių', flag: '🇱🇹' },
  { code: 'mt', label: '马耳他语', nativeName: 'Malti', flag: '🇲🇹' },
  { code: 'ro', label: '罗马尼亚语', nativeName: 'Română', flag: '🇷🇴' },
  { code: 'sk', label: '斯洛伐克语', nativeName: 'Slovenčina', flag: '🇸🇰' },
  { code: 'sl', label: '斯洛文尼亚语', nativeName: 'Slovenščina', flag: '🇸🇮' },
  { code: 'no', label: '挪威语', nativeName: 'Norsk', flag: '🇳🇴' },
];

export const LANGUAGE_CODES = LANGUAGE_OPTIONS.map((item) => item.code);

// 公开追溯页首屏默认只下发中文与英文配置，其余语言在用户切换时按需加载，
// 避免 25 种语言的富文本一次性塞进接口响应与 SSR 内联状态。
export const PUBLIC_DEFAULT_LANGUAGES = Object.freeze(['zh', 'en']);

// 以下内容不参与翻译、所有语言共用同一份主数据（共享字段清单位于 localizedProduct.js 的 SHARED_SPEC_FIELDS）：
// - 化学体系：国际通用的化学式（LFP LiFePO₄ / C），机翻会改写成别的体系，是此前英文页串档的来源；
// - 合规认证：标准编号与缩写（UN38.3、IEC62133、MSDS、RoHS、REACH），机翻会把 UN38.3 改成
//   西里尔字母 ОН38.3、把 MSDS 展开成一句长文，认证编号被破坏后无法核对。
export const TRANSLATABLE_FIELDS = [
  'productName', 'category', 'productType', 'manufacturePlace', 'cycleLife',
  // 生产批次：普通批次号是编码（各语言通用、不参与自动翻译），写成说明文字时才按语言翻译；
  // 判定规则见 autoTranslate.js 的 isCodeDescription
  'batchNo',
  // 订单号、序列号：规则与生产批次相同，普通编号各语言通用，写成说明文字（中文超过 2 个字）时才翻译
  'customerOrderNo', 'serialNo',
  // 制造日期：具体日期（2026-10-05）各语言通用，不参与自动翻译；写成说明文字（如“详见实物”）时才按语言翻译；
  // 判定规则见 autoTranslate.js 的 isManufacturingDateDescription
  'manufacturingDate',
  'customSpecifications', 'carbonFootprintNote',
  'hazardousSubstances', 'otherHazardousSubstances', 'extinguishingAgents', 'rawMaterials', 'recycledContent',
  'safetyWarnings', 'wasteManagement', 'environmentalImpact', 'complianceStatement',
  'overview',
  // DoC 统一条款：与企业「安全与合规」共用 translations 列和翻译队列
  'docResponsibility', 'docRegulations', 'docStandards', 'docNotifiedBody',
];

/** 可翻译字段的中文名称：与 TRANSLATABLE_FIELDS 保持一致，共享字段不在其中。 */
export const TRANSLATABLE_FIELD_LABELS = {
  productName: '产品名称',
  category: '电池类别',
  productType: '产品类型',
  manufacturePlace: '制造地点',
  cycleLife: '循环寿命',
  batchNo: '生产批次',
  customerOrderNo: '订单号',
  serialNo: '序列号',
  manufacturingDate: '制造日期',
  customSpecifications: '自定义规格',
  carbonFootprintNote: '碳足迹核算说明',
  hazardousSubstances: '有害物质',
  otherHazardousSubstances: '有害物质（除铅镉汞以外）',
  extinguishingAgents: '适用灭火剂',
  rawMaterials: '关键原材料',
  recycledContent: '再生材料含量',
  safetyWarnings: '安全警告',
  wasteManagement: '废旧电池预防与管理',
  environmentalImpact: '有害物质的环境与健康影响',
  complianceStatement: '符合性声明',
  overview: '信息总览',
  docResponsibility: 'DoC 声明责任',
  docRegulations: 'DoC 适用法规',
  docStandards: 'DoC 引用标准',
  docNotifiedBody: 'DoC 公告机构',
};
