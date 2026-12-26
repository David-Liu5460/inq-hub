import test from 'node:test';
import assert from 'node:assert/strict';
import { diffProductValues, summarizeValue } from '../../shared/productDiff.js';

test('无变化返回空数组，忽略键序与 templateId', () => {
  assert.deepEqual(diffProductValues({ a: 1, b: [1, 2], templateId: 1 }, { b: [1, 2], a: 1, templateId: 2 }), []);
});

test('纯字段变更带中文标签与可读摘要，富文本去标签', () => {
  const changes = diffProductValues(
    { model: 'A', safetyWarnings: '<p>注意安全</p>' },
    { model: 'B', safetyWarnings: '<p>远离火源</p>' },
  );
  assert.equal(changes.length, 2);
  assert.equal(changes[0].label, '产品型号');
  assert.equal(changes[0].before, 'A');
  assert.equal(changes[0].after, 'B');
  assert.equal(changes[1].label, '安全警示');
  assert.equal(changes[1].before, '注意安全');
  assert.equal(changes[1].after, '远离火源');
});

test('有害物质数组增删改按名称对齐，不露出英文 key', () => {
  const before = { hazardousSubstances: [{ name: '铅', formula: 'Pb', result: '未检出' }, { name: '镉', formula: 'Cd', result: '未检出' }] };
  const after = { hazardousSubstances: [{ name: '铅', formula: 'Pb', result: 'Not detected' }, { name: '汞', formula: 'Hg', result: '未检出' }] };
  const changes = diffProductValues(before, after);
  assert.equal(changes.length, 1);
  assert.equal(changes[0].label, '有害物质（除镉铅汞外）');
  assert.equal(changes[0].before, '铅（Pb） · 未检出；镉（Cd） · 未检出');
  assert.equal(changes[0].after, '铅（Pb） · Not detected；汞（Hg） · 未检出');
  assert.doesNotMatch(changes[0].after, /\bname:|\bresult:|\bformula:/);
});

test('关键原材料占比变更：只显示变化的项，文案与表单列一致', () => {
  const before = { rawMaterials: [
    { name: 'Lithium', percentage: 12 }, { name: 'Cobalt', percentage: 2 }, { name: 'Nickel', percentage: 2 },
  ] };
  const after = { rawMaterials: [
    { name: 'Lithium', percentage: 15 }, { name: 'Cobalt', percentage: 2 }, { name: 'Nickel', percentage: 2 },
  ] };
  const changes = diffProductValues(before, after);
  assert.equal(changes.length, 1);
  assert.equal(changes[0].label, '原材料');
  assert.equal(changes[0].before, 'Lithium（占比 12%）');
  assert.equal(changes[0].after, 'Lithium（占比 15%）');
  assert.doesNotMatch(changes[0].before + changes[0].after, /name:|percentage/);
});

test('纯顺序变化不算修改', () => {
  const before = { rawMaterials: [{ name: 'Lithium', percentage: 12 }, { name: 'Cobalt', percentage: 2 }] };
  const after = { rawMaterials: [{ name: 'Cobalt', percentage: 2 }, { name: 'Lithium', percentage: 12 }] };
  assert.deepEqual(diffProductValues(before, after), []);
});

test('跳过所有外文译文，只比对中文主数据与附件', () => {
  const changes = diffProductValues(
    {
      model: '型号 A',
      translations: { en: { model: 'Model A', rawMaterials: [{ name: 'Lithium', percentage: 12 }] }, de: {} },
    },
    {
      model: '型号 B',
      translations: { en: { model: 'Model B', rawMaterials: [{ name: 'Lithium', percentage: 15 }] }, de: { model: 'Modell B' } },
    },
  );
  assert.equal(changes.length, 1);
  assert.equal(changes[0].label, '产品型号');
  assert.equal(changes[0].before, '型号 A');
  assert.equal(changes[0].after, '型号 B');
});

test('附件新增/删除/信息变更逐项展示，中文标签不露英文 key', () => {
  const before = { attachments: [
    { id: 11, displayName: 'IEC 62133 测试报告', reportType: 'report', standardType: 'iec62133-report', reportNo: 'R-001', validUntil: null, downloadable: 0 },
    { id: 12, displayName: 'UN38.3 证书', reportType: 'certificate', standardType: 'un383-summary', reportNo: '', validUntil: null, downloadable: 1 },
  ] };
  const after = { attachments: [
    { id: 11, displayName: 'IEC 62133 测试报告', reportType: 'report', standardType: 'iec62133-report', reportNo: 'R-002', validUntil: '2027-01-01', downloadable: 0 },
    { id: 13, displayName: 'MSDS 报告', reportType: 'report', standardType: 'msds', reportNo: '', validUntil: null, downloadable: 0 },
  ] };
  const changes = diffProductValues(before, after);
  assert.equal(changes.length, 1);
  assert.equal(changes[0].label, '检测报告 / 证书');
  assert.match(changes[0].before, /UN38\.3 证书/);
  assert.match(changes[0].before, /报告\/证书编号 R-001/);
  assert.match(changes[0].after, /MSDS 报告/);
  assert.match(changes[0].after, /报告\/证书编号 R-002/);
  assert.match(changes[0].after, /有效期至 2027-01-01/);
  assert.doesNotMatch(changes[0].before + changes[0].after, /reportType|standardType|displayName|downloadable|validUntil/);
});

test('枚举、再生金属占比、引用板块、图标、图片与分享状态全部可读且不截断', () => {
  const before = {
    brandMode: 'company', carbonFootprintMethodology: 'pefcr',
    carbonFootprintDeclarationVersion: 'v1.0', carbonFootprintDeclarationDate: '2026-01-01',
    recycledMetals: { cobalt: 10, lithium: 5 }, inheritedFields: ['safetyWarnings'],
    sectionIcons: { hazardousSubstances: { type: 'builtin', key: 'hazard' } },
    images: ['https://a.com/1.png'],
    attachments: [{ id: 1, displayName: 'R1', reportType: 'report', shareEnabled: false }],
  };
  const after = {
    brandMode: 'hidden', carbonFootprintMethodology: 'iso14067',
    carbonFootprintDeclarationVersion: 'v1.1', carbonFootprintDeclarationDate: '2026-02-01',
    recycledMetals: { cobalt: 20, lithium: 5 }, inheritedFields: ['safetyWarnings', 'wasteManagement'],
    sectionIcons: { hazardousSubstances: { type: 'builtin', key: 'warning' } },
    images: ['https://a.com/1.png', 'https://a.com/2.png'],
    attachments: [{ id: 1, displayName: 'R1', reportType: 'report', shareEnabled: true }],
  };
  const changes = diffProductValues(before, after);
  const byLabel = Object.fromEntries(changes.map((c) => [c.label, c]));
  assert.equal(changes.length, 9);
  assert.equal(byLabel['品牌显示'].after, '不显示品牌');
  assert.equal(byLabel['碳足迹核算方法学'].after, 'ISO 14067 产品碳足迹');
  assert.equal(byLabel['碳足迹声明版本'].after, 'v1.1');
  assert.equal(byLabel['碳足迹声明日期'].after, '2026-02-01');
  assert.equal(byLabel['钴锂镍铅再生料比例'].before, '钴 Co 10%；锂 Li 5%');
  assert.equal(byLabel['钴锂镍铅再生料比例'].after, '钴 Co 20%；锂 Li 5%');
  assert.equal(byLabel['安全与合规引用方式'].after, '废旧电池预防与管理');
  assert.match(byLabel['板块图标'].after, /内置图标（warning）/);
  assert.equal(byLabel['产品图片'].before, '1 张图片');
  assert.equal(byLabel['产品图片'].after, '2 张图片');
  assert.match(byLabel['检测报告 / 证书'].after, /单独分享链接 已开启/);
  assert.doesNotMatch(changes.map((c) => c.before + c.after).join(''), /https?:\/\/|brandMode|pefcr|builtin|cobalt|shareEnabled/);
});

test('大量外文译文改动不产生 diff 条目', () => {
  const before = { translations: { en: {}, de: {}, fr: {} } };
  const after = { translations: {} };
  const fields = ['productName', 'category', 'productType', 'manufacturePlace', 'cycleLife', 'batchNo',
    'customSpecifications', 'carbonFootprintNote', 'hazardousSubstances', 'extinguishingAgents',
    'rawMaterials', 'recycledContent', 'safetyWarnings', 'wasteManagement', 'environmentalImpact', 'complianceStatement', 'overview'];
  for (const lang of ['en', 'de', 'fr']) for (const field of fields) after.translations[lang] = { ...after.translations[lang], [field]: `${lang}-${field}` };
  assert.deepEqual(diffProductValues(before, after), []);
});

test('有害物质（除铅镉汞以外）按名称对齐逐项比对，不露出英文 key', () => {
  const before = { otherHazardousSubstances: [{ name: '六氟磷酸锂', formula: 'LiPF₆', result: '含有' }] };
  const after = { otherHazardousSubstances: [{ name: '六氟磷酸锂', formula: 'LiPF₆', result: '未检出' }, { name: '硫酸乙烯酯', formula: 'DTD', result: '含有' }] };
  const changes = diffProductValues(before, after);
  assert.equal(changes.length, 1);
  assert.equal(changes[0].label, '有害物质（除铅镉汞以外）');
  assert.equal(changes[0].before, '六氟磷酸锂（LiPF₆） · 含有');
  assert.equal(changes[0].after, '六氟磷酸锂（LiPF₆） · 未检出；硫酸乙烯酯（DTD） · 含有');
  assert.doesNotMatch(changes[0].before + changes[0].after, /\bname:|\bformula:|\bresult:/);
});

test('summarizeValue 覆盖双模式板块与空值', () => {
  assert.equal(summarizeValue(null), '（空）');
  assert.equal(summarizeValue({ mode: 'html', html: '<b>文本</b>' }), '文本');
  assert.equal(summarizeValue({ mode: 'list', items: [{ text: '第一条' }, { text: '第二条' }] }), '2 项：第一条；第二条');
});
