/**
 * 新企业初始化用的预置档案，内容取自现网一款软包聚合物锂离子电池。
 * 名称与规格保留原型值，型号统一用 demo 前缀标识为预置数据，企业拿到后按自身产品修改即可。
 * 已剔除原企业的 CDN 图片与图标、报告编号、批次等身份信息；企业/联系人信息来自
 * companies 表，因此不会带入原型企业主体。模板只放通用字段，产品补上身份字段。
 */

import { COMPLIANCE_FIELDS } from './companyCompliance.js';

export const DEMO_TEMPLATE_NAME = '聚合物锂离子电池模板';
export const DEMO_TEMPLATE_DESCRIPTION = '按软包聚合物锂离子电池档案预置的通用参数与合规内容，应用后按实际产品修改型号、名称与规格即可。';
export const DEMO_PRODUCT_NAME = '聚合物锂离子电池';
export const DEMO_PRODUCT_NAME_EN = 'Polymer lithium-ion battery';
export const DEMO_PRODUCT_MODEL = 'demo7565121';

/**
 * 逐项板块：条目配内置图标，公开页按「左图标 + 右文案」展示。
 * 备用富文本（html）由条目文字生成，企业切回「自由编排」时即有同内容的段落。
 * @param {Array<[string, string]>} entries [图标 key, 文案]
 */
export function listSection(entries) {
  const items = entries.map(([key, text]) => ({ icon: { type: 'builtin', key }, text }));
  return {
    mode: 'list', layout: 'split', mediaFirst: true, items,
    html: items.map((item) => `<p>${item.text}</p>`).join(''),
    images: [], texts: [],
  };
}

/** 模板通用字段：不含产品名称、型号、批次、客户单号、序列号、产地、报告号等身份信息。 */
export function buildDemoTemplatePayload() {
  return {
    category: '便携式电池 / Portable battery',
    productType: 'Li-Ion',
    chemistry: '<Li-Ion NMC>',
    version: '（EU）2023/1542',
    weightG: '132±8',
    nominalVoltage: '3.7',
    capacityMah: '8000',
    energyWh: '29.6',
    dimensions: '8*65*121',
    cycleLife: '≤300，80%',
    chargeCurrent: '0.2C',
    dischargeCurrent: '0.2C',
    maxChargeCurrent: '1C',
    maxDischargeCurrent: '1C',
    chargeCutoffVoltage: '4.2V',
    dischargeCutoffVoltage: '2.75V',
    chargeTemp: '0℃～55℃',
    dischargeTemp: '-20℃～60℃',
    storageTemp: '15℃～25℃',
    thicknessExpansion: '≤8%',
    customSpecifications: [],
    hazardousSubstances: [
      { name: '铅', result: '在限值内', formula: 'Pb' },
      { name: '镉', result: '在限值内', formula: 'Cd' },
      { name: '汞', result: '在限值内', formula: 'Hg' },
    ],
    extinguishingAgents: ['水', '干砂', '水基型灭火器'],
    rawMaterials: [
      { name: 'Lithium', percentage: 2 },
      { name: 'Cobalt;', percentage: 2 },
      { name: 'Nickel;', percentage: 2 },
      { name: 'Manganese', percentage: 2 },
      { name: 'Graphite', percentage: 2 },
    ],
    recycledContent: [],
    certifications: ['UN38.3', 'MSDS', 'IEC62133', 'ROHS', 'REACH', 'EU 2023/1542'],
    // 以下四个板块采用逐行输入（list）+ 内置矢量图标，公开页按「左图标 + 右文案」展示。
    // 图标 key 来自 shared/sectionContent.js 的 SECTION_BUILTIN_ICONS，无需预先上传图片。
    // 逐项板块最多 10 条、每条 500 字（sectionContent.js 限制），文案按「主题：要点」归并。
    environmentalImpact: listSection([
      ['hazard', '有害物质信息：电池中的铅、镉、汞等物质均控制在法规限值内，具体含量见有害物质表。'],
      ['heavy-metal', '重金属污染防控：锂、钴、镍、锰等金属材料应交由合规渠道回收，避免污染土壤与水源。'],
      ['recycle-globe', '资源循环：正确分类回收可循环利用锂、钴等关键原材料，减少原生矿产开采。'],
    ]),
    // 安全警告：警告（禁止性要求）→ 注意（使用与存放）→ 应急处理
    // 每条控制在约 120 字以内：德语等语种译文约为中文的 3～4 倍，超过会被 500 字上限截断
    safetyWarnings: listSection([
      ['no-short', '【警告】防止短路：切勿使电池端子短路。金属工具、首饰等导体连接正负极会瞬间释放极大电流，可能导致灼伤甚至引发火灾，运输和存储期间请对端子进行绝缘。'],
      ['no-disassemble', '【警告】禁止拆解与机械损伤：切勿拆解、挤压、刺穿、切割或焚烧电池，切勿使电池承受严重机械冲击或跌落。'],
      ['no-water', '【警告】禁止浸水：切勿将电池浸入水中或暴露于高湿环境，请勿使用或充电已浸水或受潮的电池。'],
      ['no-sun', '【警告】远离高温：切勿加热电池，切勿在阳光直射、靠近热源、密闭车厢等高温环境下使用或存放电池，超过规定温度会加速老化并可能引发热失控。'],
      ['use-specified-charger', '【警告】规范充电：仅使用制造商指定或与本电池匹配的充电器和设备，切勿使用来源不明或规格不符的充电器，切勿反接极性或连接至未指定的设备。'],
      ['hazard', '【警告】异常立即停用：电池出现鼓胀、变形、漏液、变色、异味或异常过热时，请立即停止使用、断开电源并从设备中取出，送交授权收集点。'],
      ['keep-out-of-reach', '【警告】儿童安全：请将电池置于儿童接触不到的地方，吞咽电芯会造成食道化学灼伤，需要立即就医。'],
      ['keep-cool', '【注意】温度范围：请勿在 0℃ 以下充电，低温充电会造成不可逆的容量损失并可能引起内部短路；请在 0℃～55℃ 范围内充电、-20℃～60℃ 范围内放电，超出范围时先恢复至室温。'],
      ['keep-dry', '【注意】长期存放：存放于阴凉、干燥、通风处，远离热源、明火和易燃材料；长期不用时保持电量约 40%～60%，每 2～3 个月补充充电一次；请勿与钥匙、硬币等金属物品混放，多块电池携带时请单独绝缘。'],
      ['extinguisher', '【应急处理】漏液：避免电解液接触皮肤和眼睛，皮肤接触立即用大量清水冲洗至少 15 分钟并就医，眼睛接触立即用流动清水冲洗并就医，泄漏物按危险废物处置。短路、过热或起火：立即断开电源并疏散人员，必要时呼叫消防部门；将电池移至远离易燃物的通风处并置于不可燃容器中至少 1 小时；起火时用大量水浸没冷却电池，烟雾有毒，熄灭后持续观察防止复燃。'],
    ]),
    // 废旧锂离子电池减量与全生命周期管理说明：废弃预防 → 单独收集与回收 → 处理安全须知 →
    // 有害物质影响 → 标签和符号的含义（欧盟电池法规第 13 条要求的符号）
    wasteManagement: listSection([
      ['read-manual', '废弃预防：仅按照本说明书所述对电池进行充电和使用；存放于阴凉、干燥处，远离阳光直射、高温、潮湿及腐蚀性环境；避免跌落、挤压、刺穿、拆解、改装或过度机械冲击。正确使用、充电和存放有助于延长电池寿命并减少废弃。'],
      ['battery-collection', '废旧电池单独收集与回收：请勿将锂离子电池与生活垃圾一同处置；电池寿命结束时，请按当地法规通过指定回收点或授权回收设施处置。废旧电池应单独收集，以便再使用准备、再利用、回收和材料回收；分类收集有助于节约宝贵原材料并减少环境影响。'],
      ['caution', '废旧电池处理安全须知：请勿挤压、刺穿、拆解、焚烧废旧电池或使其暴露于过高温度，以防短路、起火或漏液；已损坏、鼓胀、漏液或过热的电池请交由授权收集设施处置，处置前用绝缘胶带覆盖裸露端子，回收前存放于阴凉、干燥处，远离金属物品和易燃材料。'],
      ['hazard', '有害物质对环境和健康的影响：若处理或处置不当，锂离子电池所含物质可能对人体健康和环境构成风险；切勿将电池投入火中、生活垃圾或自然环境中处置，正确收集和回收有助于防止环境污染、降低安全风险，并回收宝贵材料供未来利用。'],
      ['ce', 'CE 标志：欧盟符合性标志。表示该电池符合适用的欧盟法规，包括欧盟电池法规（EU）2023/1542。'],
      ['ukca', 'UKCA 标志：英国合格评定标志。表示贴标方声明该产品符合适用的英国法规，并对该声明承担责任。'],
      ['weee', '带叉的带轮垃圾桶标志：表示该电池不得作为未分类的生活垃圾处置，必须单独收集以进行回收。'],
      ['rohs', 'RoHS 标志：表示该电池符合欧盟 RoHS 指令及其后续修订关于铅、汞、镉、六价铬、多溴联苯、多溴二苯醚及四种邻苯二甲酸酯的限制要求。'],
      ['no-fire', '禁止投入火中标志：请勿将电池投入火中或焚烧，请勿将其置于明火、炉灶或其他高温热源附近，过热可能导致漏液、起火或爆炸。'],
      ['recycle', '可回收标志（莫比乌斯环）：表示该电池可回收。请勿将其作为生活垃圾处置，请交由合格的回收设施处理。'],
    ]),
    // 符合性声明：声明正文 + 适用的法规 / 认证（与 certifications 字段对应）。
    // 符合性声明文件（DoC）与测试报告由产品附件展示，公开页在板块下方平铺展示。
    complianceStatement: listSection([
      ['ce', '符合性声明：本产品符合适用的欧洲联盟立法要求，包括欧盟电池法规（EU）2023/1542 及其他适用法规与协调标准。符合性声明（DoC）可在下方查看，PDF 可在声明页面内下载。'],
      ['ukca', 'UKCA 符合性：本产品符合适用的英国法规要求，UKCA 标志由制造方加贴，制造方对符合性声明承担责任。'],
      ['rohs', 'RoHS 指令及后续修订：产品有害物质含量符合 RoHS 限值要求，铅、汞、镉等均控制在限值内，具体含量见有害物质表。'],
      ['un383', 'UN38.3：本产品通过联合国《关于危险货物运输的建议书·试验和标准手册》第 38.3 节规定的锂电池运输安全测试，可按相关规定进行运输。'],
      ['iec62133', 'IEC 62133：本产品符合含碱性或其他非酸性电解质的蓄电池及蓄电池组的安全要求。'],
      ['reach', 'REACH 法规（EC）1907/2006：本产品符合 REACH 对高度关注物质（SVHC）的注册、评估、授权和限制要求。'],
    ]),
    overview: {
      mode: 'html',
      html: '<p>软包聚合物锂离子电池，铝塑膜封装，适用于便携式电子设备与移动电源等应用场景。</p>',
      items: [], texts: [], images: [], layout: 'stacked', mediaFirst: true,
    },
    images: [],
    sectionIcons: {},
    // 安全与合规板块默认引用企业统一配置（与新建产品默认一致）；
    // 这里带的板块内容只作为企业配置里该板块为空时的兜底
    inheritedFields: [...COMPLIANCE_FIELDS],
  };
}

/** 预置产品 = 模板通用字段 + 原型的身份字段（批次、客户单号、序列号、报告号本就为空）。 */
export function buildDemoProductPayload() {
  return {
    ...buildDemoTemplatePayload(),
    productName: DEMO_PRODUCT_NAME,
    productNameEn: DEMO_PRODUCT_NAME_EN,
    model: DEMO_PRODUCT_MODEL,
    manufacturePlace: '中国制造',
    inpNo: 'INP8/65/121',
  };
}
