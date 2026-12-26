// 化学体系 → 有害物质 / 关键原材料 建议。
// 仅用于新建产品时的初始化辅助，用户可随时手动增删改；不构成法规判定或检测结果。
//
// 口径参考 (EU) 2023/1542：标签要求申报「汞、镉、铅以外的有害物质」和
// 「重量占比超过 0.1% 的关键原材料」，因此默认建议清单不再带入汞、镉、铅。
// 其余条目按体系的活性物质、电解质推导。

const BASE_HAZARDOUS = [
  { name: '六价铬', formula: 'Cr⁶⁺', result: '在限值内' },
];

const contains = (name, formula, note) => ({ name, formula, result: `含有（${note}）` });

// 锂离子电池通用件：正极铝箔、负极铜箔；液态电解液为锂盐 + 碳酸酯溶剂，遇水/受热分解放出氟化氢。
const LI_ION_PARTS = ['铜', '铝'];
const LIQUID_ELECTROLYTE = [
  contains('六氟磷酸锂', 'LiPF₆', '电解液锂盐'),
  contains('碳酸酯类溶剂', 'EC/DMC/EMC', '电解液溶剂，易燃'),
  { name: '氟化氢', formula: 'HF', result: '电解液遇水或受热分解时产生，腐蚀性' },
];
const ALKALINE = contains('氢氧化钾', 'KOH', '电解液，腐蚀性');
const COBALT = contains('钴（化合物）', 'Co', '正极活性材料');
const NICKEL = contains('镍（化合物）', 'Ni', '正极活性材料');
const MANGANESE = contains('锰（化合物）', 'Mn', '正极活性材料');
const LITHIUM_METAL = contains('锂（金属）', 'Li', '遇水剧烈反应');

// 掺混体系会同时命中多条规则，条目按出现顺序合并去重。
// raw：关键原材料；haz：该体系特有的有害物质；primary：把通用清单里对应物质的结论改写为主体材料；
// family：该体系所属大类；anode：负极类型，决定是否含石墨。
const SYSTEM_RULES = [
  // ---- 锂离子：正极体系 ----
  { test: /LMFP|LiMn.*Fe.*PO|磷酸锰铁锂/i, raw: ['锂', '锰', '铁', '磷'], haz: [MANGANESE], family: 'li-ion', anode: 'carbon' },
  { test: /LFP|LiFePO|磷酸铁锂/i, raw: ['锂', '铁', '磷'], family: 'li-ion', anode: 'carbon' },
  { test: /NCA|LiNi.*Co.*Al/i, raw: ['锂', '镍', '钴', '铝'], haz: [COBALT, NICKEL], family: 'li-ion', anode: 'carbon' },
  { test: /NCM|LiNi.*Co.*Mn|LiNi.*Mn.*Co|三元|镍钴锰/i, raw: ['锂', '镍', '钴', '锰'], haz: [COBALT, NICKEL, MANGANESE], family: 'li-ion', anode: 'carbon' },
  { test: /LNMO|LiNi.*Mn/i, raw: ['锂', '镍', '锰'], haz: [NICKEL, MANGANESE], family: 'li-ion', anode: 'carbon' },
  { test: /LMO|LiMn|锰酸锂/i, raw: ['锂', '锰'], haz: [MANGANESE], family: 'li-ion', anode: 'carbon' },
  { test: /LCO|LiCoO|钴酸锂/i, raw: ['锂', '钴'], haz: [COBALT], family: 'li-ion', anode: 'carbon' },
  { test: /Li-rich|xLi₂MnO|富锂/i, raw: ['锂', '镍', '锰'], haz: [NICKEL, MANGANESE], family: 'li-ion', anode: 'carbon' },
  // ---- 锂离子：负极体系 ----
  { test: /LTO|钛酸锂/i, raw: ['锂', '钛'], family: 'li-ion', anode: 'lto' },
  { test: /Si-C|SiO|硅碳|硅氧/i, raw: ['硅'], family: 'li-ion', anode: 'silicon' },
  // ---- 锂金属 / 固态 ----
  { test: /Li-S\b|硫锂/i, raw: ['锂', '硫'], haz: [LITHIUM_METAL, contains('硫（单质）', 'S', '正极活性材料'), { name: '硫化氢', formula: 'H₂S', result: '放电产物遇水或受热时产生，剧毒' }], family: 'li-solid' },
  { test: /P₂S₅|硫化物/i, raw: ['锂', '硫', '磷'], haz: [LITHIUM_METAL, { name: '硫化氢', formula: 'H₂S', result: '硫化物固态电解质遇潮分解时产生，剧毒' }], family: 'li-solid' },
  { test: /LLZO|La.*Zr/i, raw: ['锂', '镧', '锆'], haz: [LITHIUM_METAL], family: 'li-solid' },
  { test: /LATP|Li₁\.₃Al/i, raw: ['锂', '铝', '钛', '磷'], haz: [LITHIUM_METAL], family: 'li-solid' },
  { test: /PEO|聚合物固态/i, raw: ['锂'], haz: [LITHIUM_METAL], family: 'li-solid' },
  { test: /Li-metal|金属锂/i, raw: ['锂'], haz: [LITHIUM_METAL], family: 'li-solid', anode: 'none' },
  { test: /Li-solid|固态/i, raw: ['锂'], family: 'li-solid' },
  // ---- 钠 / 钾 / 镁 ----
  { test: /Na-ion|Naₓ|钠离子|钠电/i, raw: ['钠'], family: 'na-ion', anode: 'hard-carbon' },
  { test: /Na₃V₂|钒磷酸钠/i, raw: ['钠', '钒', '磷'], haz: [contains('钒（化合物）', 'V', '正极活性材料')], family: 'na-ion', anode: 'hard-carbon' },
  { test: /Na₂Fe₂|硫酸铁钠/i, raw: ['钠', '铁', '硫'], family: 'na-ion', anode: 'hard-carbon' },
  { test: /K-ion|Kₓ|钾离子|钾电/i, raw: ['钾'], family: 'k-ion', anode: 'hard-carbon' },
  { test: /Mg-ion|Mo₆|镁离子/i, raw: ['镁', '钼', '硫'], haz: [contains('镁（金属）', 'Mg', '负极，遇水反应')] },
  // ---- 锌 / 铝 ----
  { test: /Zn-ion|Zn-air|\bZn\b|锌空|锌离子|锌锰|碱性/i, raw: ['锌'], haz: [contains('锌（金属）', 'Zn', '负极活性材料'), ALKALINE] },
  { test: /MnO₂|二氧化锰/i, raw: ['锰'], haz: [contains('二氧化锰', 'MnO₂', '正极活性材料')] },
  { test: /Al-air|铝空/i, raw: ['铝'], haz: [contains('铝（金属）', 'Al', '负极活性材料'), ALKALINE] },
  // ---- 传统水系 ----
  { test: /Pb-acid|PbO₂|铅酸/i, raw: ['铅', '锑'], haz: [contains('硫酸', 'H₂SO₄', '电解液，腐蚀性'), contains('锑', 'Sb', '板栅合金'), { name: '砷', formula: 'As', result: '微量（杂质）' }], primary: { Pb: '正负极活性物质' } },
  { test: /NiMH|LaNi|镍氢/i, raw: ['镍', '镧'], haz: [NICKEL, ALKALINE] },
  { test: /NiCd|镍镉/i, raw: ['镍', '镉'], haz: [NICKEL, ALKALINE], primary: { Cd: '负极活性物质' } },
  { test: /Flow|液流|\bVO|全钒/i, raw: ['钒'], haz: [contains('钒（化合物）', 'V', '电解液活性物质'), contains('硫酸', 'H₂SO₄', '电解液支持电解质，腐蚀性')] },
];

const FAMILY_PARTS = {
  'li-ion': LI_ION_PARTS,
  'na-ion': ['铝'],
};

const FAMILY_ELECTROLYTE = {
  'li-ion': LIQUID_ELECTROLYTE,
  'na-ion': [contains('六氟磷酸钠', 'NaPF₆', '电解液锂盐'), contains('碳酸酯类溶剂', 'EC/DMC/EMC', '电解液溶剂，易燃')],
};

const ANODE_MATERIAL = {
  carbon: '石墨',
  'hard-carbon': '硬碳',
  silicon: '石墨',
};

const SUBSCRIPT_TO_DIGIT = {
  '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4',
  '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9',
  '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4',
  '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9',
};

const FREE_ELEMENT_NAMES = {
  Li: '锂', Ni: '镍', Co: '钴', Mn: '锰', Fe: '铁', P: '磷', Al: '铝', Ti: '钛',
  S: '硫', Si: '硅', Na: '钠', K: '钾', Mg: '镁', Zn: '锌', V: '钒', La: '镧',
  Zr: '锆', Cu: '铜', Sn: '锡', Sb: '锑', Mo: '钼', Cd: '镉', Pb: '铅',
};

/** 自由输入的兜底：从化学式里提取常见关键元素（氮、氧、氢等不作为关键原材料申报）。 */
function detectFreeElements(text) {
  const normalized = String(text).replace(/[₀-₉⁰-⁹]/g, (char) => SUBSCRIPT_TO_DIGIT[char] || char);
  const found = new Set();
  const pattern = /\b([A-Z][a-z]?)(?=\d|[A-Z]|$|[·(（])/g;
  let match = pattern.exec(normalized);
  while (match) {
    if (FREE_ELEMENT_NAMES[match[1]]) found.add(match[1]);
    match = pattern.exec(normalized);
  }
  return [...found];
}

const pushUnique = (list, key, item) => { if (!list.some((one) => one[key] === item[key])) list.push(item); };

/**
 * 根据化学体系推断有害物质与关键原材料建议。
 * @returns {{ hazardous: Array<{name:string, formula:string, result:string}>, rawMaterials: Array<{name:string}> }}
 */
export function suggestChemistryMaterials(value) {
  const text = String(value || '').trim();
  if (!text) return { hazardous: [], rawMaterials: [] };

  const matched = SYSTEM_RULES.filter((rule) => rule.test.test(text));
  const rawMaterials = [];
  const extraHazardous = [];
  const primary = {};
  const anodes = new Set();
  let family = null;

  for (const rule of matched) {
    (rule.raw || []).forEach((name) => pushUnique(rawMaterials, 'name', { name }));
    (rule.haz || []).forEach((item) => pushUnique(extraHazardous, 'formula', item));
    Object.assign(primary, rule.primary || {});
    if (rule.anode) anodes.add(rule.anode);
    if (rule.family) family = rule.family;
  }

  if (!matched.length) {
    const elements = detectFreeElements(text);
    elements.forEach((symbol) => pushUnique(rawMaterials, 'name', { name: FREE_ELEMENT_NAMES[symbol] }));
    if (elements.includes('Li')) family = 'li-ion';
    if (elements.includes('Co')) extraHazardous.push(COBALT);
    if (elements.includes('Ni')) extraHazardous.push(NICKEL);
    if (elements.includes('Mn')) extraHazardous.push(MANGANESE);
    if (elements.includes('Na')) family = 'na-ion';
    if (elements.includes('K')) family = 'k-ion';
    if (rawMaterials.length && !/solid|固态/i.test(text)) anodes.add('carbon');
  }

  // 负极：同一体系既有碳负极又有 LTO / 硅碳时取后者；金属锂负极不计石墨。
  const anode = anodes.has('lto') ? 'lto' : anodes.has('silicon') ? 'silicon' : anodes.has('hard-carbon') ? 'hard-carbon' : anodes.has('carbon') ? 'carbon' : null;
  if (anode && ANODE_MATERIAL[anode]) pushUnique(rawMaterials, 'name', { name: ANODE_MATERIAL[anode] });
  (FAMILY_PARTS[family] || []).forEach((name) => {
    // LTO 负极电位高于铝的氧化电位，负极可用铝箔，不需要铜箔。
    if (anode === 'lto' && name === '铜') return;
    pushUnique(rawMaterials, 'name', { name });
  });

  const hazardous = BASE_HAZARDOUS.map((item) => (primary[item.formula] ? { ...item, result: `含有（${primary[item.formula]}）` } : item));
  (FAMILY_ELECTROLYTE[family] || []).forEach((item) => pushUnique(hazardous, 'formula', item));
  extraHazardous.forEach((item) => pushUnique(hazardous, 'formula', item));

  return { hazardous, rawMaterials };
}
