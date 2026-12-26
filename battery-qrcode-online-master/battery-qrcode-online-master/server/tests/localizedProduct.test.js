import test from 'node:test';
import assert from 'node:assert/strict';
import { TRANSLATABLE_FIELDS } from '../../shared/languages.js';
import {
  SHARED_SPEC_FIELDS, mergeLocalizedSection, resolveProductField, syncSectionHtmlImages,
} from '../../shared/localizedProduct.js';

test('固定单位的内置规格共享，不再生成或读取按语言数值', () => {
  for (const field of SHARED_SPEC_FIELDS) assert.ok(!TRANSLATABLE_FIELDS.includes(field), field);
  const product = {
    chargeCurrent: '0.5C',
    chargeCutoffVoltage: '4.2V',
    chargeTemp: '0℃～50℃',
    translations: { en: { chargeCurrent: '0.2C', chargeCutoffVoltage: '3.7V', chargeTemp: '0℃～45℃' } },
  };
  assert.equal(resolveProductField(product, 'chargeCurrent', 'en'), '0.5C');
  assert.equal(resolveProductField(product, 'chargeCutoffVoltage', 'en'), '4.2V');
  assert.equal(resolveProductField(product, 'chargeTemp', 'en'), '0℃～50℃');
});

test('化学体系共享：英文页取中文主数据，忽略历史机翻译文', () => {
  assert.equal(SHARED_SPEC_FIELDS.has('chemistry'), true);
  assert.equal(TRANSLATABLE_FIELDS.includes('chemistry'), false);
  const product = {
    chemistry: 'LFP LiFePO₄ / C',
    translations: { en: { chemistry: 'LiMn₂O₄ LMFP NCM' }, de: { chemistry: 'NCM (811)' } },
  };
  assert.equal(resolveProductField(product, 'chemistry', 'en'), 'LFP LiFePO₄ / C');
  assert.equal(resolveProductField(product, 'chemistry', 'de'), 'LFP LiFePO₄ / C');
  assert.equal(resolveProductField(product, 'chemistry', 'zh'), 'LFP LiFePO₄ / C');
});

test('合规认证共享：标准编号不被各语言译文改写', () => {
  assert.equal(SHARED_SPEC_FIELDS.has('certifications'), true);
  assert.equal(TRANSLATABLE_FIELDS.includes('certifications'), false);
  const product = {
    certifications: ['UN38.3', 'MSDS', 'IEC62133'],
    translations: {
      en: { certifications: ['UN38.3', 'Material Safety Data Sheet', 'IEC 62133'] },
      bg: { certifications: ['ОН38.3', 'МЕК 62133'] },
    },
  };
  for (const lang of ['en', 'bg', 'fr', 'zh']) {
    assert.deepEqual(resolveProductField(product, 'certifications', lang), ['UN38.3', 'MSDS', 'IEC62133']);
  }
});

test('有害物质以中文条目为准，新条目回退中文且化学式共享', () => {
  const product = {
    hazardousSubstances: [
      { name: '六氟磷酸锂', formula: 'LiPF₆', result: '含有' },
      { name: '新增物质', formula: 'X₂', result: '未检出' },
    ],
    translations: {
      en: { hazardousSubstances: [{ name: 'Lithium hexafluorophosphate', formula: 'OLD', result: 'Present' }] },
    },
  };
  assert.deepEqual(resolveProductField(product, 'hazardousSubstances', 'en'), [
    { name: 'Lithium hexafluorophosphate', formula: 'LiPF₆', result: 'Present' },
    { name: '新增物质', formula: 'X₂', result: '未检出' },
  ]);
});

test('原材料与再生材料质量占比共享，新条目不被旧译文隐藏', () => {
  const product = {
    rawMaterials: [{ name: '锂', percentage: 3.2 }, { name: '镍', percentage: 8.5 }],
    recycledContent: [{ name: '钴', percentage: 16 }],
    translations: {
      en: {
        rawMaterials: [{ name: 'Lithium', percentage: 2.48 }],
        recycledContent: [{ name: 'Cobalt', percentage: 12 }],
      },
    },
  };
  assert.deepEqual(resolveProductField(product, 'rawMaterials', 'en'), [
    { name: 'Lithium', percentage: 3.2 }, { name: '镍', percentage: 8.5 },
  ]);
  assert.deepEqual(resolveProductField(product, 'recycledContent', 'en'), [{ name: 'Cobalt', percentage: 16 }]);
});

test('逐项板块保留译文并共享图标，新增项回退中文', () => {
  const result = mergeLocalizedSection(
    { mode: 'list', items: [{ icon: { url: '/new.png' }, text: '电压：3.7V' }, { icon: null, text: '新增说明' }] },
    { mode: 'list', items: [{ icon: { url: '/old.png' }, text: 'Voltage: 3.7V' }] },
  );
  assert.deepEqual(result.items, [
    { icon: { url: '/new.png' }, text: 'Voltage: 3.7V' },
    { icon: null, text: '新增说明' },
  ]);
});

test('轮播板块共享中文图片，文案逐条回退', () => {
  const result = mergeLocalizedSection(
    { mode: 'carousel', images: ['/new-1.png', '/new-2.png'], texts: ['第一张', '第二张'] },
    { mode: 'carousel', images: ['/old.png'], texts: ['First'] },
  );
  assert.deepEqual(result.images, ['/new-1.png', '/new-2.png']);
  assert.deepEqual(result.texts, ['First', '第二张']);
});

test('富文本图片替换、增补与删除均以中文为准', () => {
  const source = '<p>中文</p><img src="/new-1.png"><img src="/new-2.png">';
  const translated = '<p>English</p><img src="/old.png">';
  assert.equal(
    syncSectionHtmlImages(source, translated),
    '<p>English</p><img src="/new-1.png"><img src="/new-2.png">',
  );
  assert.equal(syncSectionHtmlImages('<p>无图</p>', '<p>English</p><img src="/old.png">'), '<p>English</p>');
});

test('非中文语言缺译文时优先回退英文，目标语言译文仍优先', () => {
  const product = {
    productName: '聚合物电池', productType: '软包电芯',
    translations: {
      en: { productName: 'Polymer Battery' },
      de: { productName: 'Polymer-Batterie' },
    },
  };
  assert.equal(resolveProductField(product, 'productName', 'de'), 'Polymer-Batterie');
  assert.equal(resolveProductField(product, 'productName', 'fr'), 'Polymer Battery');
  assert.equal(resolveProductField(product, 'productType', 'fr'), '软包电芯');
});

test('列表与内容板块逐项回退英文，而不是直接露出中文', () => {
  const product = {
    extinguishingAgents: ['灭火剂一', '灭火剂二'],
    rawMaterials: [{ name: '锂', percentage: 3 }, { name: '钴', percentage: 5 }],
    safetyWarnings: { mode: 'list', items: [{ icon: null, text: '远离火源' }, { icon: null, text: '避免短路' }] },
    wasteManagement: { mode: 'html', html: '<p>请回收</p>' },
    translations: {
      en: {
        extinguishingAgents: ['Extinguisher one', 'Extinguisher two'],
        rawMaterials: [{ name: 'Lithium' }, { name: 'Cobalt' }],
        safetyWarnings: { mode: 'list', items: [{ text: 'Keep away from fire' }, { text: 'Avoid short circuit' }] },
        wasteManagement: { mode: 'html', html: '<p>Recycle</p>' },
      },
      de: {
        extinguishingAgents: ['Löschmittel eins'],
        safetyWarnings: { mode: 'list', items: [{ text: 'Von Feuer fernhalten' }] },
      },
    },
  };
  assert.deepEqual(resolveProductField(product, 'extinguishingAgents', 'de'), ['Löschmittel eins', 'Extinguisher two']);
  assert.deepEqual(resolveProductField(product, 'rawMaterials', 'de'), [
    { name: 'Lithium', percentage: 3 }, { name: 'Cobalt', percentage: 5 },
  ]);
  const warnings = resolveProductField(product, 'safetyWarnings', 'de');
  assert.deepEqual(warnings.items.map((item) => item.text), ['Von Feuer fernhalten', 'Avoid short circuit']);
  assert.equal(resolveProductField(product, 'wasteManagement', 'de').html, '<p>Recycle</p>');
});

test('中文清空结构化内容后，其他语言不展示旧数据', () => {
  const product = {
    hazardousSubstances: [],
    overview: null,
    translations: {
      en: {
        hazardousSubstances: [{ name: 'Old substance' }],
        overview: { mode: 'list', items: [{ icon: null, text: 'Old overview' }] },
      },
    },
  };
  assert.deepEqual(resolveProductField(product, 'hazardousSubstances', 'en'), []);
  assert.equal(resolveProductField(product, 'overview', 'en'), null);
});
