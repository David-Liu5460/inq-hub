import assert from 'node:assert/strict';
import test from 'node:test';
import { CERTIFICATION_GROUPS, findCertificationConflicts, hasBuiltinIcon, mentionsCertification } from '../../client/src/components/certificationCatalog.js';
import { SECTION_BUILTIN_ICONS } from '../../shared/sectionContent.js';

// 与系统预置的企业「符合性声明」一致：图标 + 开头写明认证名的逐项条目
const companyStatement = {
  mode: 'list',
  items: [
    { icon: { type: 'builtin', key: 'ce' }, text: 'CE 符合性声明：本产品符合适用的欧盟联盟立法要求，包括欧盟电池法规（EU）2023/1542 及其他适用法规与协调标准。' },
    { icon: { type: 'builtin', key: 'ukca' }, text: 'UKCA 符合性：本产品符合适用的英国法规要求，UKCA 标志由制造方加贴。' },
    { icon: { type: 'builtin', key: 'rohs' }, text: 'RoHS 指令（2011/5/EU）：产品有害物质含量符合 RoHS 限量要求，铅、汞、镉等均控制在限值内。' },
    { icon: { type: 'builtin', key: 'un383' }, text: 'UN38.3：本产品通过联合国《关于危险货物运输的建议书·试验和标准手册》第 38.3 节规定的锂电池运输安全测试。' },
    { icon: { type: 'builtin', key: 'iec62133' }, text: 'IEC 62133：本产品符合含碱性或其它非酸性电解质的蓄电池及蓄电池组的安全要求。' },
    { icon: { type: 'builtin', key: 'reach' }, text: 'REACH 法规（EC）1907/2006：本产品符合 REACH 对高度关注物质（SVHC）的注册、评估、授权和限制要求。' },
  ],
};

test('合规认证与符合性声明比对：勾选了但声明没有的、声明有但没勾选的都找出来', () => {
  const result = findCertificationConflicts({ certifications: ['UN38.3', 'MSDS', 'IEC62133', 'ROHS', 'REACH', 'EU 2023/1542'], statement: companyStatement });
  assert.equal(result.checked, true);
  assert.deepEqual(result.missing, ['MSDS'], 'EU 2023/1542 在 CE 条目里被提到，不算缺失；MSDS 有内置图标，声明里没有就提醒');
  assert.deepEqual(result.unexpected.map((item) => item.labels), ['CE', 'UKCA']);
  // 大小写、连字符差异（ROHS / RoHS、IEC62133 / IEC 62133）视为同一项
  assert.ok(!result.missing.includes('ROHS') && !result.missing.includes('IEC62133'));
});

test('目录里的每项认证都有内置图标；补齐的 MSDS、GB 31241、EU 2023/1542 图标能识别', () => {
  for (const group of CERTIFICATION_GROUPS) {
    for (const item of group.items) assert.equal(hasBuiltinIcon(item.name), true, `${item.name} 应有内置图标`);
  }
  assert.equal(hasBuiltinIcon('企业内部质量认证'), false, '自定义输入的认证名没有图标');
  const statement = { mode: 'list', items: [
    { icon: { type: 'builtin', key: 'msds' }, text: '化学品安全技术说明书随货提供。' },
    { icon: { type: 'builtin', key: 'gb' }, text: '通过中国锂电池安全标准测试。' },
    { icon: { type: 'builtin', key: 'eu-battery' }, text: '本产品符合欧盟电池法规要求。' },
  ] };
  assert.deepEqual(findCertificationConflicts({ certifications: ['MSDS', 'GB 31241', 'EU 2023/1542'], statement }), { checked: true, missing: [], unexpected: [] });
  const empty = findCertificationConflicts({ certifications: [], statement });
  assert.deepEqual(empty.unexpected.map((item) => item.labels), ['MSDS', 'GB 31241', 'EU 2023/1542'], '没勾选时三项都被识别出来');
  // 声明条目用的是自绘图标 key，必须能保存（在逐项图标白名单里）
  for (const key of ['msds', 'gb', 'eu-battery']) assert.ok(SECTION_BUILTIN_ICONS.includes(key), key);
});

test('没有内置图标的认证（自定义输入的认证名）勾选后不提醒「声明里没有」；有内置图标的仍提醒', () => {
  const result = findCertificationConflicts({ certifications: ['企业内部质量认证', 'CB', 'CE'], statement: companyStatement });
  assert.deepEqual(result.missing, ['CB'], 'CB、CE 有内置图标，声明里没有 CB 条目才提醒；自定义认证名没有图标，不提醒');
});

test('两边一致时没有冲突；新版标准号与旧版、图标与具体 UL 标准算同一项', () => {
  const result = findCertificationConflicts({
    certifications: ['CE', 'UKCA', 'RoHS', 'UN38.3', 'IEC 62133-2', 'REACH'],
    statement: companyStatement,
  });
  assert.deepEqual(result, { checked: true, missing: [], unexpected: [] });
});

test('声明里没有图标说明时不做提示：纯文字条目、轮播文案即使与勾选对不上也不标红', () => {
  const plain = { mode: 'list', items: [
    { icon: null, text: 'KC 认证：本产品已通过韩国安全认证。' },
    { icon: null, text: '本产品符合 RoHS 要求，并参照 IEC 62133-2 测试。' },
  ] };
  const none = { checked: false, missing: [], unexpected: [] };
  assert.deepEqual(findCertificationConflicts({ certifications: ['CE', 'RoHS'], statement: plain }), none, '没有图标的逐项声明不比对');
  const carousel = { mode: 'carousel', images: [], texts: ['UKCA 符合性：符合英国法规。'] };
  assert.deepEqual(findCertificationConflicts({ certifications: ['CE'], statement: carousel }), none, '轮播文案不比对');
});

test('声明里用了图标说明时才比对；其中个别条目没配图标、开头写明认证名的同样识别', () => {
  const statement = { mode: 'list', items: [
    { icon: { type: 'builtin', key: 'rohs' }, text: 'RoHS 指令：有害物质含量符合限量要求。' },
    { icon: null, text: 'KC 认证：本产品已通过韩国安全认证。' },
    { icon: null, text: '本产品符合 IEC 62133-2 测试要求。' },
  ] };
  const result = findCertificationConflicts({ certifications: ['RoHS', 'IEC 62133-2'], statement });
  assert.deepEqual(result.unexpected.map((item) => item.labels), ['KC'], '第三条开头没写认证名，不因为它中间提到 IEC 62133-2 而报不一致');
  assert.deepEqual(result.missing, [], 'RoHS 有图标条目；IEC 62133-2 在正文里被提到');
  // 没勾选的认证，只要声明里没有对应内容就提醒
  assert.deepEqual(findCertificationConflicts({ certifications: ['CB'], statement }).missing, ['CB']);
});

test('自由编排（富文本）：整段自由书写，不逐条比对（插了图标图片也不比对）', () => {
  const none = { checked: false, missing: [], unexpected: [] };
  const html = { mode: 'html', html: '<p>CE 符合性声明：本产品符合欧盟法规。</p><p>UN38.3：通过运输安全测试。</p>' };
  assert.deepEqual(findCertificationConflicts({ certifications: ['CE', 'UN38.3'], statement: html }), none, '纯文字富文本不比对');
  const withIcon = { mode: 'html', html: '<p><img src="data:image/png;base64,AAAA"> CE 符合性声明：本产品符合欧盟法规。</p><p>UN38.3：通过运输安全测试。</p>' };
  assert.deepEqual(findCertificationConflicts({ certifications: ['CE'], statement: withIcon }), none, '插了图标图片的富文本也不比对');
  assert.deepEqual(findCertificationConflicts({ certifications: ['CE'], statement: null }), none);
  assert.deepEqual(findCertificationConflicts({ certifications: ['CE'], statement: { mode: 'list', items: [] } }).checked, false);
});

test('认证名匹配有边界：CE 不会命中 UKCA 以外的子串，带括号的法规号也能识别', () => {
  assert.equal(mentionsCertification('欧盟电池法规（EU）2023/1542 及其它', 'EU 2023/1542'), true);
  assert.equal(mentionsCertification('第 38.3 节规定的测试', 'UN38.3'), false);
  assert.equal(mentionsCertification('Directive 2011/65/EU 限量要求', 'CE'), false);
  assert.equal(mentionsCertification('符合 UKCA 要求', 'CE'), false);
  assert.equal(mentionsCertification('UN38,3 测试', 'UN38.3'), true);
});

test('声明条目的图标与开头文字指向同一项认证时合并，取更具体的名称', () => {
  const preset = { mode: 'list', items: [
    { icon: { type: 'builtin', key: 'ce' }, text: '符合性声明：本产品符合适用的欧洲联盟立法要求，包括欧盟电池法规（EU）2023/1542 及其他适用法规与协调标准。' },
    { icon: { type: 'builtin', key: 'ul' }, text: '符合 UL 1642 安全要求。' },
  ] };
  const result = findCertificationConflicts({ certifications: [], statement: preset });
  assert.deepEqual(result.unexpected.map((item) => item.labels), ['CE', 'UL 1642']);
  // 勾选的是 UL 2054 而声明写的是 UL 1642：两边都提示（不是同一项标准）
  const matched = findCertificationConflicts({ certifications: ['CE', 'UL 2054'], statement: preset });
  assert.deepEqual(matched.missing, ['UL 2054']);
  assert.deepEqual(matched.unexpected.map((item) => item.labels), ['UL 1642']);
  // 勾选的正是声明里写的那项则完全一致
  assert.deepEqual(findCertificationConflicts({ certifications: ['CE', 'UL 1642'], statement: preset }), { checked: true, missing: [], unexpected: [] });
});
