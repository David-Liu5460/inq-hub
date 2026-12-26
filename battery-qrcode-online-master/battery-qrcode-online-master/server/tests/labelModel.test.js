import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CAPTIONS, CAPTION_IDS, LABEL_LANGUAGES, LIMITS, labelLanguageOf, MIN_QR_MM, MIN_SYMBOL_MM, PLACEHOLDERS, PLACEHOLDER_GROUPS, SIZE_PRESETS, defaultElements, elementSummary, fillText, fillVisibleText, labelSourceOfTrace,
  labelValues, layoutPresetOf, multiInfoElements, overviewLabelOf, placeholderizeText, qrContentOf, sampleValues, sanitizeElements, toPx, traceIdsByType,
} from '../../shared/labelModel.js';

const CAPTION_IDS_COUNT = CAPTION_IDS.length;

test('mm 与 px 换算按 96dpi', () => {
  assert.equal(toPx(25.4), 96);
  assert.equal(toPx(60), 226.77);
});

test('占位符替换：有取值的替换，没有取值的原样保留', () => {
  const values = labelValues({ model: 'LFP-51.2V', batchNo: '' }, 'SN009');
  assert.equal(fillText('{产品型号} {批次号} SN:{SN}', values), 'LFP-51.2V {批次号} SN:SN009');
  assert.equal(fillText('MADE IN CHINA', values), 'MADE IN CHINA');
  assert.equal(fillText(null, values), '');
  assert.deepEqual(Object.keys(sampleValues('SN1')).sort(), Object.keys(sampleValues()).sort());
  assert.equal(sampleValues('SN1')['{SN}'], 'SN1');
});

test('渲染文字：某一行里有没取到值的占位符时整行不显示，其余行照常替换并依次上移', () => {
  const values = labelValues({ model: 'LFP-51.2V', batchNo: '' }, '');
  assert.equal(fillVisibleText('S/N: {SN}', values), '');
  assert.equal(fillVisibleText('Model: {产品型号}\nBatch: {批次号}\nMADE IN CHINA', values), 'Model: LFP-51.2V\nMADE IN CHINA');
  // 没有占位符的固定文字不受影响；有取值的占位符正常替换
  assert.equal(fillVisibleText('1INR19/66    Weight: Approx. 48g', values), '1INR19/66    Weight: Approx. 48g');
  assert.equal(fillVisibleText('{产品型号} {批次号}', labelValues({ model: 'A', batchNo: 'B1' }, '')), 'A B1');
  assert.equal(fillVisibleText(null, values), '');
});

test('企业信息 / 联系方式占位符：取企业资料，未填写的原样保留，品牌按产品的品牌设置', () => {
  const company = { name: '示例新能源', brand: 'ACME', phone: '400-000-0000', website: 'example.com', contactPerson: '张工' };
  const values = labelValues({ model: 'X1' }, '', company);
  assert.equal(fillText('{企业名称} {品牌} {联系人} {联系电话} / {邮箱}', values), '示例新能源 ACME 张工 400-000-0000 / {邮箱}');
  assert.equal(fillText('型号 {产品型号} 日期 {制造日期}', values), '型号 X1 日期 {制造日期}');
  // 品牌与公开档案同口径：不显示 → 留空；自定义 → 优先自定义；其余沿用企业品牌
  assert.equal(labelValues({ brandMode: 'hidden' }, '', company)['{品牌}'], '');
  assert.equal(labelValues({ brandMode: 'custom', brandCustom: 'Solo' }, '', company)['{品牌}'], 'Solo');
  assert.equal(labelValues({ brandMode: 'custom', brandCustom: '' }, '', company)['{品牌}'], 'ACME');
  // 企业资料与选哪个产品无关：未选预览产品时企业字段仍用真实值，产品字段用示例值
  const sample = sampleValues('', company);
  assert.equal(sample['{企业名称}'], '示例新能源');
  assert.equal(sample['{品牌}'], 'ACME');
  assert.equal(sample['{产品型号}'], sampleValues()['{产品型号}']);
  // 占位符名不能重复，取值表覆盖全部占位符
  const keys = PLACEHOLDERS.map((item) => item.key);
  assert.equal(new Set(keys).size, keys.length);
  assert.deepEqual(Object.keys(sampleValues()).sort(), [...keys].sort());
  assert.deepEqual(Object.keys(labelValues({}, 'SN1')).sort(), [...keys].sort());
  assert.ok(PLACEHOLDER_GROUPS.length >= 3);
  // 锁定二维码：所属产品与所属企业一起作为占位符来源
  const source = labelSourceOfTrace({ id: 9, type: 'batch', traceValue: 'B1', model: 'X1', brandMode: 'custom', brandCustom: 'Solo' }, company);
  assert.equal(fillText('{批次号} {品牌} {企业名称}', labelValues(source.product, '', source.company)), 'B1 Solo 示例新能源');
});

test('产品信息占位符：电池类别取原文，原材料与认证标准逐项取名称并用顿号连接，没填写的为空', () => {
  const values = labelValues({
    category: ' 便携式电池 / Portable battery ',
    rawMaterials: [{ name: ' 钴酸锂 ', percentage: 32 }, { name: '石墨' }, { name: '' }, { percentage: 5 }],
    certifications: ['CE', ' RoHS ', '', 'UN38.3'],
  }, '');
  assert.equal(values['{电池类别}'], '便携式电池 / Portable battery');
  assert.equal(values['{关键原材料}'], '钴酸锂、石墨');
  assert.equal(values['{认证与标准}'], 'CE、RoHS、UN38.3');
  const empty = labelValues({ rawMaterials: '不是数组', certifications: null }, '');
  assert.equal(empty['{关键原材料}'], '');
  assert.equal(empty['{认证与标准}'], '');
  assert.equal(empty['{电池类别}'], '');
  // 序列号是产品档案里的字段；{SN} 是批量打印时逐张替换的流水号，两者不同
  assert.equal(labelValues({ serialNo: ' SN-001 ' }, '')['{序列号}'], 'SN-001');
  assert.equal(labelValues({ serialNo: 'SN-001' }, '')['{SN}'], '');
  assert.equal(labelValues({ serialNo: 'SN-001' }, 'SN009')['{SN}'], 'SN009');
  // 批次号、订单号、制造日期已有对应占位符
  assert.equal(labelValues({ batchNo: 'B1', customerOrderNo: 'PO1', manufacturingDate: '2026/11/02' }, '')['{制造日期}'], '2026/11/02');
});

test('说明文字占位符：随标签语言显示，标签只有中文和英文；取值处的内容取产品与企业资料', () => {
  const product = { model: '42s14122', category: '便携式电池', weightG: '48g', nominalVoltage: '3.6V', capacityMah: '3200mAh', energyWh: '11.52Wh', translations: { en: { category: 'Portable battery' } } };
  const company = { name: '火味', nameEn: 'HOTWAY', website: 'www.hotway.com' };
  const line = '{文字:产品标题}｜{文字:电池类别}: {电池类别}｜{文字:重量}: {文字:约} {重量}｜{文字:网址}: {网址}';
  assert.equal(fillText(line, labelValues(product, '', company, 'zh')), '可充电锂离子电池｜电池类别: 便携式电池｜重量: 约 48g｜网址: www.hotway.com');
  assert.equal(fillText(line, labelValues(product, '', company, 'en')), 'Rechargeable Li-ion Battery｜Battery category: Portable battery｜Weight: Approx. 48g｜Website: www.hotway.com');
  assert.equal(labelValues(product, '', company)['{文字:进口商}'], '进口商');
  // 标签只有中文和英文：其它语言代码一律按中文；语言代码不区分大小写
  assert.deepEqual(LABEL_LANGUAGES, ['zh', 'en']);
  assert.deepEqual(['en', 'EN', ' en '].map(labelLanguageOf), ['en', 'en', 'en']);
  assert.deepEqual(['zh', 'de', 'fr', '', null, undefined].map(labelLanguageOf), ['zh', 'zh', 'zh', 'zh', 'zh', 'zh']);
  assert.equal(labelValues(product, '', company, 'de')['{文字:进口商}'], '进口商');
  assert.equal(labelValues(product, '', company, 'de')['{电池类别}'], '便携式电池');
  // 示例内容（没有选产品时）里的说明文字也跟随语言
  assert.equal(sampleValues('', null, 'en')['{文字:产品型号}'], 'Model');
  assert.equal(sampleValues('', null, 'es')['{文字:产品型号}'], '产品型号');
  // 每种语言的说明文字条数一致
  for (const code of Object.keys(CAPTIONS)) assert.equal(Object.keys(CAPTIONS[code]).length, CAPTION_IDS_COUNT, code);
});

test('固定文字转占位符：识别各语言的「说明文字: 内容」，示例内容换成对应的取值占位符', () => {
  // 早期版式里按英文预设写死的文字
  const legacy = [
    'Rechargeable Li-ion Battery',
    'Battery category: Portable battery',
    'Model: {产品型号}',
    'Rating: 3.6V 3200mAh 11.52Wh',
    '1INR19/66    Weight: Approx. 48g',
    'SN: ssswwwsssfsafsaf',
    'Extinguishing agent: Water-based',
    'Importer: Guangzhou CPUP Certification Technology Service Co., Ltd.',
    'Address: No. 9, Shiqiao Street, Panyu District,',
    '511400 Guangzhou, China',
    'Website: www.cp-up.com    Email: info@cp-up.com',
  ].join('\n');
  const result = placeholderizeText(legacy);
  assert.equal(result.captions, 11, '十一处说明文字（网址与邮箱在同一行）');
  assert.equal(result.text, [
    '{文字:产品标题}',
    '{文字:电池类别}: {电池类别}',
    '{文字:产品型号}: {产品型号}',
    '{文字:额定参数}: {标称电压} {额定容量} {额定能量}',
    '1INR19/66    {文字:重量}: {文字:约} {重量}',
    '{文字:序列号}: {序列号}',
    '{文字:灭火剂}: {灭火剂}',
    '{文字:进口商}: {企业名称}',
    '{文字:地址}: {企业地址}',
    '511400 Guangzhou, China',
    '{文字:网址}: {网址}    {文字:邮箱}: {邮箱}',
  ].join('\n'));
  // 冒号后已经是单个占位符的保持不变（S/N: {SN} 用的是流水号，不换成序列号）
  assert.equal(placeholderizeText('S/N: {SN}').text, '{文字:序列号}: {SN}');
  // 中文说明文字同样能识别；冒号支持全角
  assert.equal(placeholderizeText('产品型号：42s14122').text, '{文字:产品型号}: {产品型号}');
  // 标签只支持中文和英文：其它语言的说明文字不识别，保持原样
  assert.deepEqual(placeholderizeText('Modell: 42s14122'), { text: 'Modell: 42s14122', captions: 0 });
  assert.equal(placeholderizeText('灭火剂: 水、干砂').text, '{文字:灭火剂}: {灭火剂}');
  // 单词中间、行中间出现的相同字母不算说明文字；与这些说明无关的文字不改
  for (const untouched of ['Caution: do not disassemble', 'HOTWAY Address Book 2026', 'approx. 48 g']) {
    assert.deepEqual(placeholderizeText(untouched), { text: untouched, captions: 0 }, untouched);
  }
  // 转换过一次再转不会有变化
  const preset = multiInfoElements(60, 45).filter((item) => item.type === 'text').map((item) => item.text).join('\n');
  assert.deepEqual(placeholderizeText(preset), { text: preset, captions: 0 });
});

test('信息总览标签的显示规则：公开页、产品列表预览、管理员预览、编辑页预览共用一条', () => {
  // 公开页：只看服务端的 labelOverview，版式按追溯码另取
  assert.deepEqual(overviewLabelOf({ labelOverview: true }), { show: true, templateId: null });
  assert.deepEqual(overviewLabelOf({ labelOverview: false }), { show: false, templateId: null });
  // 产品列表预览 / 管理员预览：没有表单值，用服务端下发的已保存版式
  assert.deepEqual(overviewLabelOf({ preview: true, savedTemplateId: 7, labelOverview: true }), { show: true, templateId: 7 });
  assert.deepEqual(overviewLabelOf({ preview: true, savedTemplateId: null, labelOverview: false }), { show: false, templateId: null });
  // 编辑页预览：表单当前选的版式优先（不用先保存）
  assert.deepEqual(overviewLabelOf({ preview: true, formTemplateId: 9, savedTemplateId: 7 }), { show: true, templateId: 9 });
  // 表单里关掉标签（null）时不回退到已保存的版式
  assert.deepEqual(overviewLabelOf({ preview: true, formTemplateId: null, savedTemplateId: 7 }), { show: false, templateId: null });
});

test('标签语言（中文、英文）：可翻译字段英文取译文，缺译文时回退中文；其它语言按中文；型号等通用字段与企业资料按语言取值', () => {
  const product = {
    model: 'LFP-100',
    productName: '磷酸铁锂电池',
    productNameEn: 'LiFePO4 Battery',
    batchNo: 'B1',
    category: '便携式电池',
    chemistry: 'LiFePO4',
    certifications: ['CE', 'UN38.3'],
    rawMaterials: [{ name: '钴酸锂', percentage: 32 }, { name: '石墨' }],
    extinguishingAgents: ['水基灭火剂', '干粉'],
    hazardousSubstances: [{ name: '六氟磷酸锂', formula: 'LiPF6' }],
    translations: {
      en: { productName: 'LFP Battery', category: 'Portable battery', rawMaterials: [{ name: 'Lithium cobalt oxide' }, { name: 'Graphite' }], extinguishingAgents: ['Water-based', 'Dry powder'] },
    },
  };
  const company = { name: '示例新能源', nameEn: 'Example Energy', address: '深圳市示例路 1 号', addressEn: '1 Example Road', contactPerson: '张工' };

  // 中文：始终是产品档案的主数据
  assert.deepEqual([labelValues(product, '', null, 'zh')['{产品名称}'], labelValues(product, '', null)['{电池类别}'], labelValues(product, '', null)['{关键原材料}']],
    ['磷酸铁锂电池', '便携式电池', '钴酸锂、石墨']);

  // 英语：有译文用译文；列表用逗号连接
  const en = labelValues(product, '', company, 'en');
  assert.deepEqual([en['{产品名称}'], en['{电池类别}'], en['{关键原材料}'], en['{灭火剂}'], en['{有害物质}'], en['{认证与标准}']],
    ['LFP Battery', 'Portable battery', 'Lithium cobalt oxide, Graphite', 'Water-based, Dry powder', '六氟磷酸锂', 'CE, UN38.3']);
  // 认证编号各语言共用同一份主数据，只是连接符随语言变化
  // 型号、批次、化学体系各语言通用；企业名称、地址优先英文
  assert.deepEqual([en['{产品型号}'], en['{批次号}'], en['{化学体系}'], en['{企业名称}'], en['{企业地址}'], en['{企业英文名称}']],
    ['LFP-100', 'B1', 'LiFePO4', 'Example Energy', '1 Example Road', 'Example Energy']);
  // 企业资料没有英文时回退中文
  assert.equal(en['{联系人}'], '张工');

  // 标签只支持中文和英文：其它语言代码按中文显示主数据
  const de = labelValues(product, '', company, 'de');
  assert.deepEqual([de['{产品名称}'], de['{电池类别}'], de['{灭火剂}'], de['{关键原材料}'], de['{企业名称}'], de['{文字:灭火剂}']],
    ['磷酸铁锂电池', '便携式电池', '水基灭火剂、干粉', '钴酸锂、石墨', '示例新能源', '灭火剂']);

  // 没有英文译文名称时用产品档案里的英文名称
  const { translations, ...untranslated } = product;
  assert.equal(labelValues({ ...untranslated, rawMaterials: null }, '', null, 'en')['{产品名称}'], 'LiFePO4 Battery');
  assert.equal(labelValues({ ...untranslated, rawMaterials: null }, '', null, 'en')['{关键原材料}'], '');

  // 锁定二维码：所属产品的完整资料（含译文）作为占位符来源，批次号 / 客户单号仍按二维码自己的维度值覆盖
  const source = labelSourceOfTrace({ id: 9, type: 'batch', traceValue: 'B9', model: 'LFP-100', productName: '磷酸铁锂电池', product }, company);
  const sourceValues = labelValues(source.product, '', source.company, 'en');
  assert.deepEqual([sourceValues['{批次号}'], sourceValues['{电池类别}'], sourceValues['{企业名称}']], ['B9', 'Portable battery', 'Example Energy']);
});

test('元素校验：丢弃未知类型与坏图片，非法数值回退默认值', () => {
  const elements = sanitizeElements([
    { type: 'unknown' },
    { type: 'text', text: 'a'.repeat(600), fontSize: 9999, align: 'justify', color: 'red' },
    { type: 'image', src: 'javascript:alert(1)' },
    { type: 'image', src: '/uploads/has space.png' },
    { type: 'image', src: '/uploads/label/logo-1.png', name: 'logo' },
    { type: 'qrcode', qrMode: 'hack', qrText: '{SN}', traceId: '3' },
    { type: 'box', width: -5, strokeWidth: 50 },
    null,
  ]);
  assert.deepEqual(elements.map((item) => item.type), ['text', 'image', 'qrcode', 'box']);
  assert.equal(elements[0].text.length, 500);
  assert.equal(elements[0].fontSize, 400);
  // 字号没有下限：小于内置版式正文（约 6.8px）的字号原样保留，只有 0 和负数才回退默认值
  assert.equal(sanitizeElements([{ type: 'text', text: '小字', fontSize: 3 }])[0].fontSize, 3);
  assert.equal(sanitizeElements([{ type: 'text', text: '小字', fontSize: 0.5 }])[0].fontSize, 0.5);
  assert.equal(sanitizeElements([{ type: 'text', text: '小字', fontSize: 0 }])[0].fontSize, 14);
  assert.equal(elements[0].align, 'left');
  assert.equal(elements[0].color, '#000000');
  assert.equal(elements[1].src, '/uploads/label/logo-1.png');
  assert.equal(elements[1].name, 'logo');
  assert.equal(elements[2].qrMode, 'text');
  // 追溯链接不再绑定具体追溯码：历史数据里的 traceId 读出时丢弃
  assert.equal('traceId' in elements[2], false);
  assert.equal(elements[3].width, 2);
  assert.equal(elements[3].strokeWidth, 20);
  // id 缺失或重复时自动补一个新的
  const ids = sanitizeElements([{ type: 'box' }, { type: 'box', id: 'x' }, { type: 'box', id: 'x' }]).map((item) => item.id);
  assert.equal(new Set(ids).size, 3);
  assert.deepEqual(sanitizeElements('not a list'), []);
  assert.ok(sanitizeElements(Array.from({ length: 400 }, () => ({ type: 'box' }))).length <= LIMITS.maxElements);
});

test('二维码内容：追溯链接模式取当前产品的追溯链接，自定义模式替换占位符', () => {
  const values = { '{SN}': 'SN7' };
  assert.equal(qrContentOf({ type: 'qrcode', qrMode: 'text', qrText: 'SN:{SN}' }, { values }), 'SN:SN7');
  const traceUrlById = { 5: 'https://x.test/trace/model', 6: 'https://x.test/trace/batch' };
  const traceIdByType = { model: 5, batch: 6, order: null };
  assert.equal(qrContentOf({ type: 'qrcode', qrMode: 'trace', traceType: 'model' }, { traceUrlById, traceIdByType }), 'https://x.test/trace/model');
  assert.equal(qrContentOf({ type: 'qrcode', qrMode: 'trace', traceType: 'batch' }, { traceUrlById, traceIdByType }), 'https://x.test/trace/batch');
  // 没选维度（历史数据）按型号；该维度没有签发追溯码时为空（前端据此不画这个二维码）
  assert.equal(qrContentOf({ type: 'qrcode', qrMode: 'trace' }, { traceUrlById, traceIdByType }), 'https://x.test/trace/model');
  assert.equal(qrContentOf({ type: 'qrcode', qrMode: 'trace', traceType: 'order' }, { traceUrlById, traceIdByType }), '');
  assert.equal(qrContentOf({ type: 'qrcode', qrMode: 'trace' }, {}), '');
  assert.equal(qrContentOf({ type: 'text' }, {}), '');
});

test('追溯链接二维码按维度取追溯码：型号缺失时退回第一个已签发的，其它维度没有就是没有', () => {
  const traces = [{ id: 1, type: 'batch' }, { id: 2, type: 'order' }, { id: 3, type: 'model' }];
  assert.deepEqual(traceIdsByType(traces), { model: 3, batch: 1, order: 2 });
  assert.deepEqual(traceIdsByType([{ id: 9, type: 'batch' }]), { model: 9, batch: 9, order: null });
  assert.deepEqual(traceIdsByType([]), { model: null, batch: null, order: null });
  assert.deepEqual(traceIdsByType(null), { model: null, batch: null, order: null });
});

test('二维码元素的维度：只接受型号 / 批次 / 客户单号，缺省与非法值都按型号', () => {
  const qr = (patch) => sanitizeElements([{ type: 'qrcode', qrMode: 'trace', ...patch }])[0];
  assert.equal(qr({}).traceType, 'model');
  assert.equal(qr({ traceType: 'batch' }).traceType, 'batch');
  assert.equal(qr({ traceType: 'order' }).traceType, 'order');
  assert.equal(qr({ traceType: 'serial' }).traceType, 'model');
  assert.equal(elementSummary({ type: 'qrcode', qrMode: 'trace', traceType: 'batch' }), '追溯链接（批次）');
});

test('默认版式包含边框、型号、名称、产地、SN 与二维码，且都在标签范围内', () => {
  for (const [width, height] of [[60, 35], [50, 30], [100, 100]]) {
    const elements = defaultElements(width, height);
    assert.deepEqual(elements.map((item) => item.type), ['box', 'text', 'text', 'text', 'text', 'qrcode']);
    assert.equal(elements[0].strokeWidth, 1);
    assert.ok(elements[1].bold);
    for (const item of elements) {
      assert.ok(item.x >= 0 && item.y >= 0, `${item.type} 位置为负`);
      assert.ok(item.x + item.width <= toPx(width) + 0.01, `${item.type} 超出右边界`);
    }
    const qr = elements[5];
    assert.equal(qr.width, qr.height);
    assert.ok(qr.y + qr.height <= toPx(height));
  }
  assert.equal(sanitizeElements(defaultElements(60, 35)).length, 6);
});

test('多信息标签版式（60 × 45 mm）：字段齐全、符号可选、二维码编码追溯链接、全部在标签范围内', () => {
  assert.deepEqual(SIZE_PRESETS.find((item) => item.width === 60 && item.height === 45), { label: '60 × 45 mm', width: 60, height: 45 });
  const icons = { ce: 'data:image/png;base64,Y2U=', weee: 'data:image/png;base64,d2VlZQ==' };
  const elements = multiInfoElements(60, 45, icons);
  const texts = elements.filter((item) => item.type === 'text').map((item) => item.text);
  // 截图里框出的每一项都有对应的内容
  // 说明文字用 {文字:名称} 占位符：随标签语言显示，版式本身不写死某一种语言
  for (const expected of ['{文字:产品标题}', '{文字:电池类别}: {电池类别}', '{文字:产品型号}: {产品型号}', '{文字:额定参数}: {标称电压} {额定容量} {额定能量}',
    '{文字:重量}: {文字:约} {重量}', '{文字:序列号}: {SN}', '{文字:灭火剂}: {灭火剂}',
    '{文字:关键原材料}: {关键原材料}', '{文字:有害物质}: {有害物质}', '{文字:进口商}: {企业名称}',
    '{文字:地址}: {企业地址}', '{文字:网址}: {网址}', '{文字:邮箱}: {邮箱}']) {
    assert.ok(texts.some((text) => text.includes(expected)), `缺少「${expected}」`);
  }
  const qr = elements.find((item) => item.type === 'qrcode');
  assert.deepEqual([qr.qrMode, qr.traceType, qr.width >= toPx(MIN_QR_MM)], ['trace', 'model', true]);
  const symbols = elements.filter((item) => item.type === 'image');
  assert.deepEqual(symbols.map((item) => item.symbol), ['ce', 'weee']);
  assert.ok(symbols.every((item) => item.width === item.height && item.width >= toPx(MIN_SYMBOL_MM)));
  // CE 在上、带叉垃圾桶在下，都在标签右侧，互不重叠
  const [ce, weee] = symbols;
  const [width, height] = [toPx(60), toPx(45)];
  assert.ok(ce.y + ce.height <= weee.y, 'CE 标志与带叉垃圾桶上下重叠');
  assert.ok(ce.x + ce.width <= width && weee.x + weee.width <= width, '符号超出右边界');
  // 右上角的二维码不压到左侧的规格行
  assert.ok(qr.y + qr.height <= ce.y, '二维码与 CE 标志上下重叠');
  for (const item of elements.filter((element) => element.type === 'text' && element.y < qr.y + qr.height)) {
    assert.ok(item.x + item.width <= qr.x, `规格行与二维码重叠：${item.text.slice(0, 20)}`);
  }
  for (const item of elements) {
    assert.ok(item.x >= 0 && item.y >= 0 && item.x + item.width <= width + 0.01, `${item.type} 超出左右边界`);
    assert.ok(!item.height || item.y + item.height <= height + 0.01, `${item.type} 超出下边界`);
    if (item.type === 'text') assert.ok(item.fontSize >= 1, '内置版式的文字字号有效');
  }
  // 文字行与右侧的 CE、带叉垃圾桶互不重叠：垃圾桶左侧的几行文字宽度不超过垃圾桶左边缘
  // 文字高度 = 行数（显式换行）× 字号 × 1.15 行距；超出一行宽度的由画布自动折行，版式里已按宽度控制住
  const textBottom = (item) => item.y + item.text.split('\n').length * item.fontSize * 1.15;
  const besideWeee = elements.filter((item) => item.type === 'text' && textBottom(item) > weee.y);
  assert.ok(besideWeee.length >= 1);
  assert.ok(besideWeee.every((item) => item.x + item.width <= weee.x), '文字与带叉垃圾桶重叠');
  // CE 左侧的那一段（关键原材料、有害物质）同样不能压到 CE 标志
  const besideCe = elements.filter((item) => item.type === 'text' && textBottom(item) > ce.y && item.y < ce.y + ce.height);
  assert.ok(besideCe.length >= 1);
  assert.ok(besideCe.every((item) => item.x + item.width <= ce.x), '文字与 CE 标志重叠');
  // 所有文字的底边都不超出标签
  for (const item of elements.filter((element) => element.type === 'text')) {
    assert.ok(textBottom(item) <= height, `底部文字超出标签：${item.text.slice(0, 20)}`);
  }
  // 没有提供符号图片时不画该符号，其余内容照常
  const withoutIcons = multiInfoElements(60, 45, {});
  assert.equal(withoutIcons.some((item) => item.type === 'image'), false);
  assert.equal(withoutIcons.filter((item) => item.type === 'text').length, texts.length);
  assert.equal(sanitizeElements(elements).length, elements.length);
  assert.equal(sanitizeElements(elements).filter((item) => item.type === 'image').length, 2);
  // 换尺寸时整体等比缩放
  const scaled = multiInfoElements(120, 90, icons);
  const qrScaled = scaled.find((item) => item.type === 'qrcode');
  assert.ok(Math.abs(qrScaled.width - qr.width * 2) < 0.05);
  const multiInfo = layoutPresetOf('multi-info');
  assert.deepEqual(multiInfo.size, { width: 60, height: 45 });
  assert.equal(layoutPresetOf('unknown'), null);
});
