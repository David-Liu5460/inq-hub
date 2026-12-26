import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTO_TRANSLATE_IMMEDIATE_TARGETS, BACKGROUND_TRANSLATE_TARGETS, applyAutomaticTranslations,
  clearTranslationFields, diffTranslatableSource, hasTranslatableFieldChange, mergeTranslatedSource, pickTranslatableSource,
} from '../../shared/autoTranslate.js';

test('即时翻译只覆盖英文，其他语言由保存后后台翻译', () => {
  assert.deepEqual(AUTO_TRANSLATE_IMMEDIATE_TARGETS, ['en']);
  assert.equal(BACKGROUND_TRANSLATE_TARGETS.length, 24);
  assert.equal(BACKGROUND_TRANSLATE_TARGETS.includes('en'), false);
  assert.equal(BACKGROUND_TRANSLATE_TARGETS.includes('zh'), false);
});

test('普通批次号不翻译：长度不超过 30 或字母间没有空格的都算普通批次号', () => {
  const plain = pickTranslatableSource({ productName: '电池', batchNo: '20261005-001' });
  assert.equal('batchNo' in plain, false, '普通批次号不进入待翻译字段');
  for (const code of ['LOT-A_2026', 'B-FULL-01', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ1234', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ12345']) {
    assert.equal('batchNo' in pickTranslatableSource({ batchNo: code }), false, code);
  }
  assert.equal('batchNo' in pickTranslatableSource({ batchNo: '' }), false, '空批次号不翻译');
});

test('批次栏写成说明文字时按语言翻译', () => {
  const longWithSpaces = pickTranslatableSource({ batchNo: 'Marked on the battery sleeve in YYYYMMDD format' });
  assert.equal(longWithSpaces.batchNo, 'Marked on the battery sleeve in YYYYMMDD format', '超过 30 个字符且字母之间有空格');
  const chinese = pickTranslatableSource({ batchNo: '标注在电池上，格式为 YYYYMMDD' });
  assert.equal(chinese.batchNo, '标注在电池上，格式为 YYYYMMDD', '中文说明不足 30 个字符、没有空格，同样按说明文字处理');
  const chineseBatch = pickTranslatableSource({ batchNo: '2026年第一批' });
  assert.equal('batchNo' in chineseBatch, true, '中文超过 2 个字的批次栏会进入翻译');
  // 只带 1～2 个汉字的编号仍是编号：各语言共用，不送翻译
  for (const code of ['一批', 'B班2026-001', '深字A01', '3线']) {
    assert.equal('batchNo' in pickTranslatableSource({ batchNo: code }), false, code);
  }
  assert.equal('batchNo' in pickTranslatableSource({ batchNo: '见壳' }), false, '只有 2 个汉字按编号处理');
  assert.equal('batchNo' in pickTranslatableSource({ batchNo: '见外壳' }), true, '3 个汉字起按说明文字处理');
});

test('批次号在说明文字与普通批次号之间切换时的译文处理', () => {
  const described = pickTranslatableSource({ batchNo: '标注在电池上，格式为 YYYYMMDD' });
  const plain = pickTranslatableSource({ batchNo: '20261005-001' });
  assert.deepEqual(diffTranslatableSource(described, plain), { changed: [], cleared: ['batchNo'] }, '改回普通批次号只清掉旧译文');
  assert.deepEqual(diffTranslatableSource(plain, described), { changed: ['batchNo'], cleared: [] });
  assert.deepEqual(diffTranslatableSource(plain, pickTranslatableSource({ batchNo: '20261006-002' })), { changed: [], cleared: [] }, '普通批次号之间修改不触发翻译');
});

test('制造日期：具体日期不翻译，说明文字（如「详见实物」）按语言翻译', () => {
  const date = (value) => 'manufacturingDate' in pickTranslatableSource({ manufacturingDate: value });
  for (const value of ['2026-10-05', '2026/10', '2026.10.05', '20261005', '2026年10月5日', '2026年10月', '10/05/2026', 'Oct 5, 2026', 'October 5th, 2026', '5 October 2026', '', '20261005-001', 'N/A']) {
    assert.equal(date(value), false, `具体日期或编号各语言通用：${value}`);
  }
  for (const value of ['详见实物', '见产品标签', '见外壳', '2026年第一批', 'See the product label', 'Marked on the battery', '2026-10-05（见标签）']) {
    assert.equal(date(value), true, `说明文字需要翻译：${value}`);
  }
  // 说明文字与具体日期之间切换：改回日期时只清掉旧译文
  const described = pickTranslatableSource({ manufacturingDate: '详见实物' });
  const plain = pickTranslatableSource({ manufacturingDate: '2026-10-05' });
  assert.deepEqual(diffTranslatableSource(described, plain), { changed: [], cleared: ['manufacturingDate'] });
  assert.deepEqual(diffTranslatableSource(plain, described), { changed: ['manufacturingDate'], cleared: [] });
});

test('订单号、序列号：与生产批次同一规则，普通编号不翻译，说明文字（中文超过 2 个字）按语言翻译', () => {
  const picked = (values) => pickTranslatableSource(values);
  for (const value of ['PO 2026-001', '20261005-001', 'LOT-A_2026', 'SO-ABC-77', '', '深字2026-001']) {
    assert.equal('customerOrderNo' in picked({ customerOrderNo: value }), false, `订单号：${value}`);
    assert.equal('serialNo' in picked({ serialNo: value }), false, `序列号：${value}`);
  }
  for (const value of ['详见合同', '见产品外壳', '标注在外壳上', 'Marked on the battery sleeve in YYYYMMDD format']) {
    assert.equal(picked({ customerOrderNo: value }).customerOrderNo, value, `订单号说明文字：${value}`);
    assert.equal(picked({ serialNo: value }).serialNo, value, `序列号说明文字：${value}`);
  }
  // 型号、法规版本、INP 编号、检测报告号是身份标识，含中文也不翻译
  for (const [field, value] of [['model', '聚合物电池-B1'], ['version', '见信息总览'], ['inpNo', '见报告'], ['reportNo', '见检测报告附件']]) {
    assert.equal(field in picked({ [field]: value }), false, field);
  }
  // 说明文字与编号之间切换：改回编号时只清掉旧译文
  const described = pickTranslatableSource({ customerOrderNo: '详见合同', serialNo: '见外壳标签' });
  const plain = pickTranslatableSource({ customerOrderNo: 'PO 2026-001', serialNo: 'SN-0001' });
  assert.deepEqual(diffTranslatableSource(described, plain), { changed: [], cleared: ['customerOrderNo', 'serialNo'] });
  assert.deepEqual(diffTranslatableSource(plain, described), { changed: ['customerOrderNo', 'serialNo'], cleared: [] });
});

test('非可翻译字段与服务器回填不产生翻译变更', () => {
  assert.equal(hasTranslatableFieldChange({ translations: { en: { productName: 'Battery' } } }), false);
  assert.equal(hasTranslatableFieldChange({ chargeCurrent: '0.5C' }), false);
  assert.equal(hasTranslatableFieldChange({ productName: '新电池' }), true);
  assert.equal(hasTranslatableFieldChange({ overview: { mode: 'list', items: [] } }), true);
});

test('区分发生变化与已清空的中文内容', () => {
  const previous = pickTranslatableSource({
    productName: '电池', category: '锂离子电池',
    hazardousSubstances: [{ name: '物质 A', formula: 'A', result: '含有' }],
  });
  const next = pickTranslatableSource({
    productName: '新电池', category: '',
    hazardousSubstances: [
      { name: '物质 A', formula: 'A', result: '含有' },
      { name: '物质 B', formula: 'B', result: '未检出' },
    ],
  });
  assert.deepEqual(diffTranslatableSource(previous, next), {
    changed: ['productName', 'hazardousSubstances'], cleared: ['category'],
  });
});

test('清空字段会从所有语言删除旧译文', () => {
  const result = clearTranslationFields({
    en: { productName: 'Battery', category: 'Li-ion' },
    de: { productName: 'Batterie', category: 'Li-ion' },
  }, ['productName']);
  assert.deepEqual(result, {
    en: { productName: null, category: 'Li-ion' },
    de: { productName: null, category: 'Li-ion' },
  });
});

test('自动翻译只覆盖本次字段，未产出的语言不保留旧译文', () => {
  const existing = {
    en: { productName: 'Battery', hazardousSubstances: [{ name: 'Old A', formula: 'old', result: 'old' }] },
    de: { productName: 'Batterie', hazardousSubstances: [{ name: 'Alt A', formula: 'alt', result: 'alt' }] },
  };
  const translated = {
    en: {
      productName: 'Ignored because it was not requested',
      hazardousSubstances: [
        { name: 'Substance A', formula: 'A', result: 'Present' },
        { name: 'Substance B', formula: 'B', result: 'Not detected' },
      ],
    },
  };
  const result = applyAutomaticTranslations(existing, translated, ['hazardousSubstances'], ['en', 'de', 'fr']);
  assert.equal(result.en.productName, 'Battery');
  assert.equal(result.en.hazardousSubstances.length, 2);
  assert.equal(result.en.hazardousSubstances[1].name, 'Substance B');
  assert.equal(result.de.productName, 'Batterie');
  assert.equal(result.de.hazardousSubstances, null);
  assert.equal(result.fr, undefined);
});

test('逐项输入和轮播文案作为整个变更字段同步，避免行数不一致', () => {
  const previous = pickTranslatableSource({
    overview: { mode: 'list', items: [{ icon: null, text: '第一条' }], texts: [] },
  });
  const next = pickTranslatableSource({
    overview: {
      mode: 'carousel', items: [{ icon: null, text: '第一条' }],
      images: ['/new.png'], texts: ['第一段', '第二段'],
    },
  });
  const changed = diffTranslatableSource(previous, next).changed;
  assert.deepEqual(changed, ['overview']);
  const result = applyAutomaticTranslations({}, {
    en: { overview: next.overview },
    de: { overview: next.overview },
  }, changed, ['en', 'de']);
  assert.equal(result.en.overview.texts.length, 2);
  assert.deepEqual(result.de.overview.images, ['/new.png']);
});

test('翻译基线合并：更新已译字段、移除被清空的字段、保留未涉及字段', () => {
  assert.deepEqual(
    mergeTranslatedSource({ productName: '旧名', overview: '旧简介' }, { productName: '新名', category: '' }),
    { overview: '旧简介', productName: '新名' },
  );
  assert.deepEqual(mergeTranslatedSource(null, { productName: '电池' }), { productName: '电池' });
  assert.deepEqual(mergeTranslatedSource({ productName: '电池' }, null), { productName: '电池' });
  assert.deepEqual(mergeTranslatedSource('坏数据', { productName: '电池' }), { productName: '电池' });
});
