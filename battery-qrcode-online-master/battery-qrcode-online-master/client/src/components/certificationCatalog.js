import { pickSectionDisplay } from '../../../shared/sectionContent.js';

/**
 * 常见合规认证与标准目录：供产品「合规认证」勾选时参考，也用来比对「符合性声明」的内容。
 * 描述只说明「是什么、什么时候需要」，帮助用户判断该不该勾；不构成合规建议。
 */
export const CERTIFICATION_GROUPS = Object.freeze([
  {
    key: 'eu', title: '欧盟法规与标志', note: '产品投放欧盟市场通常需要',
    items: [
      { name: 'CE', description: '欧盟合规标志。产品符合相关欧盟指令 / 法规后才可加贴，多数产品进入欧盟市场需要。' },
      { name: 'EU 2023/1542', description: '欧盟电池法规。电池投放欧盟市场必须符合，本系统的二维码与数字护照即按此法规设计。' },
      { name: 'RoHS', description: '欧盟有害物质限制指令。限制铅、汞、镉等物质含量，通常随 CE 一并声明。' },
      { name: 'REACH', description: '欧盟化学品法规。对电池含有的化学物质进行注册、评估、授权和限制。' },
    ],
  },
  {
    key: 'safety', title: '电池安全标准', note: '按目标市场与产品类型选择',
    items: [
      { name: 'UN38.3', description: '锂电池运输安全测试。空运、海运、陆运锂电池的基本要求。' },
      { name: 'IEC 62133-2', description: '便携式二次锂电池安全标准。消费类锂电池常见的安全认证依据。' },
      { name: 'IEC 62133', description: '旧版含碱性电池安全标准。部分客户的检测报告仍引用。' },
      { name: 'UL 1642', description: '美国消费类锂电池安全标准。' },
      { name: 'UL 2054', description: '美国家用与消费类电池组安全标准。' },
      { name: 'UL 2056', description: '美国移动电源安全标准。' },
      { name: 'GB 31241', description: '中国便携式电子产品用锂离子电池安全标准。' },
    ],
  },
  {
    key: 'docs', title: '运输与文件', note: '运输、报关或客户索要时需要',
    items: [
      { name: 'MSDS', description: '化学品安全技术说明书。运输、报关或客户索要时提供。' },
    ],
  },
  {
    key: 'other', title: '其它市场与互认', note: '按目标市场选择',
    items: [
      { name: 'UKCA', description: '英国合规标志（UK Conformity Assessed）。产品投放英国市场时由制造商加贴。' },
      { name: 'FCC', description: '美国联邦通信委员会要求。带电子功能的电池产品进入美国市场常见。' },
      { name: 'KC', description: '韩国安全认证。锂电池在韩国销售通常需要。' },
      { name: 'PSE', description: '日本电气用品安全法下的 PSE 标志。锂电池属于菱形 PSE 的对象。' },
      { name: 'CCC', description: '中国强制性产品认证。仅适用于列入 CCC 目录的产品。' },
      { name: 'CB', description: 'IECEE CB 体系互认报告 / 证书，便于多国认证互认。' },
    ],
  },
]);

/** 目录里的全部认证名称，用来识别「符合性声明」条目开头写的是哪项认证。 */
const catalogNames = new Set(CERTIFICATION_GROUPS.flatMap((group) => group.items.map((item) => item.name.toUpperCase())));

/**
 * 「符合性声明」逐项输入里的内置图标 → 对应的认证名称。图标本身就代表一项认证，
 * 条目文字里没写认证名时靠它识别这条声明在说哪项认证。旧版图标同样识别。
 */
export const ICON_CERT_LABELS = Object.freeze({
  ce: 'CE', 'ce-color': 'CE', 'ce-box': 'CE', 'ce-circle': 'CE',
  ukca: 'UKCA', rohs: 'RoHS', 'rohs-color': 'RoHS', 'rohs-leaf': 'RoHS', reach: 'REACH', 'reach-color': 'REACH',
  un383: 'UN38.3', 'un383-color': 'UN38.3', iec62133: 'IEC 62133', ul: 'UL', 'ul-color': 'UL',
  cb: 'CB', kc: 'KC', pse: 'PSE', fcc: 'FCC', ccc: 'CCC', iso: 'ISO', gs: 'GS', saa: 'SAA', en71: 'EN 71',
  'ilac-mra': 'ILAC-MRA', cnas: 'CNAS',
  // 自绘图标（没有官方统一图稿的认证与标准）
  'eu-battery': 'EU 2023/1542', gb: 'GB 31241', msds: 'MSDS',
});

const ALL_NAMES = [...new Set([...catalogNames, ...Object.values(ICON_CERT_LABELS).map((name) => name.toUpperCase())])];

/** 认证的比对键：只保留小写字母与数字（IEC 62133-2 → iec621332）。 */
const certKey = (name) => String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
/** 文本比对用的小写文本：去掉空白，保留标点与中文（中文不算分隔符，避免「符合性声明：CE」被当成其它认证名）。 */
const compact = (text) => String(text ?? '').toLowerCase().replace(/\s+/g, ' ');

/**
 * 认证名的匹配式：名称按非字母数字拆成若干段，段之间允许最多 3 个「非中文、非字母数字」的字符，
 * 这样 UN38.3 / UN38,3、（EU）2023/1542 都能匹配；前后不能紧贴字母数字，避免 CE 命中 UKCA 以外的子串。
 */
const namePattern = (name) => String(name || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
  .join('[^a-z0-9\\u3400-\\u9fff]{0,3}');
const patternCache = new Map();
/** 文本里是否写到了这项认证。 */
export const mentionsCertification = (text, name) => {
  let pattern = patternCache.get(name);
  if (!pattern) {
    pattern = new RegExp(`(?<![a-z0-9])${namePattern(name)}(?![a-z0-9])`);
    patternCache.set(name, pattern);
  }
  return pattern.test(compact(text));
};

/** 同一认证家族：IEC 62133 与 IEC 62133-2、UL 图标与 UL 2054 视为同一项（短的一方至少 2 个字符）。 */
const sameFamily = (a, b) => {
  const keys = [certKey(a), certKey(b)].sort((x, y) => x.length - y.length);
  return keys[0].length >= 2 && keys[1].startsWith(keys[0]);
};

/**
 * 这项认证在「符合性声明」里有没有内置图标可用（CE、RoHS、UN38.3、UL 系列、KC 等）。
 * 目录里的认证都有内置图标；用户自定义输入、系统没有图标的认证名（如某项企业内部认证）
 * 预置的声明里本来就不会有对应条目，不做缺失提醒。
 */
export const hasBuiltinIcon = (name) => Object.values(ICON_CERT_LABELS).some((label) => sameFamily(certKey(name), certKey(label)));

/** 声明条目开头这一段内的认证名算作「这条声明在说它」；再往后的提及不算。 */
const LABEL_WINDOW = 24;

/** 一条声明条目对应的认证：内置图标 + 开头写出的认证名。 */
const entryCertifications = (entry) => {
  const found = new Map();
  const iconKey = entry?.icon?.type === 'builtin' ? entry.icon.key : null;
  const iconLabel = ICON_CERT_LABELS[iconKey];
  if (iconLabel) found.set(certKey(iconLabel), iconLabel);
  const head = String(entry?.text || '').slice(0, LABEL_WINDOW);
  for (const name of ALL_NAMES) {
    if (mentionsCertification(head, name)) found.set(certKey(name), name);
  }
  // 同一项认证既配了图标又在开头写了名字（UL 图标 + UL 1642）时只留写得更具体的那个
  const entries = [...found.entries()];
  return entries
    .filter(([key]) => !entries.some(([otherKey, otherLabel]) => otherKey !== key && otherKey.length > key.length && sameFamily(key, otherLabel)))
    .map(([key, label]) => ({ key, label }));
};

/** 把符合性声明拆成一条条的条目，用于逐条比对。自由编排（富文本）是整段自由书写，条目与图标没有固定结构，不比对。 */
const statementEntries = (statement) => {
  const display = pickSectionDisplay(statement);
  if (!display || display.mode === 'html') return null;
  if (display.mode === 'carousel') return { usesIcons: false, entries: display.texts.map((text) => ({ icon: null, text })) };
  return { usesIcons: display.items.some((item) => item?.icon?.type === 'builtin'), entries: display.items.map((item) => ({ icon: item.icon, text: item.text })) };
};

/**
 * 比对「合规认证」与「符合性声明」，找出两处不一致：
 *   missing    已勾选、且有内置图标的认证，声明里既没有写到也没有对应图标；
 *   unexpected 声明里有明确对应认证（图标或开头写出的认证名）的条目，但上方没有勾选。
 * 只在「逐项输入」且条目配了内置图标时比对：自由编排（富文本）、轮播文案、没有配图标的逐项条目（纯文字说明）不提示，不算不一致。
 * 声明没有内容或没有图标时 checked=false。只做提示，不阻止保存。
 * @param {object} options
 * @param {string[]} options.certifications 「合规认证」的值
 * @param {object|string|null} options.statement 「符合性声明」的负载
 */
export const findCertificationConflicts = ({ certifications, statement }) => {
  const selected = [...new Set((Array.isArray(certifications) ? certifications : []).map((name) => String(name || '').trim()).filter(Boolean))];
  const parsed = statementEntries(statement);
  const none = { checked: false, missing: [], unexpected: [] };
  // 没有内容，或者声明里没有图标说明（用户没有按「图标 + 说明」的方式写）：不做提示
  if (!parsed || !parsed.entries.length || !parsed.usesIcons) return none;
  const entries = parsed.entries;
  // 每条声明先识别出对应的认证（图标 + 开头写出的名字）；两侧都用识别结果比对，
  // UL 图标的条目写了「UL 1642」而勾选的是「UL 2054」时，两边都会被提示
  const entryCerts = entries.map((entry) => entryCertifications(entry));
  const missing = selected.filter((name) => hasBuiltinIcon(name) && !entries.some((entry, index) => (
    mentionsCertification(entry.text, name) || entryCerts[index].some((cert) => sameFamily(cert.key, name))
  )));
  const unexpected = entries
    .map((entry, index) => ({ entry, certs: entryCerts[index] }))
    .filter(({ entry, certs }) => certs.length && !certs.some((cert) => selected.some((name) => sameFamily(cert.key, name))))
    .map(({ entry, certs }) => ({ labels: certs.map((cert) => cert.label).join(' / '), text: entry.text }));
  return { checked: true, missing, unexpected };
};
