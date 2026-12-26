import test from 'node:test';
import assert from 'node:assert/strict';
import { pageParams, parseJson, normalizeEmail, optionalText, randomTraceToken, isEmail as serverIsEmail, isPhone as serverIsPhone } from '../src/utils.js';
import { isEmail, isPhone } from '../../shared/contactValidation.js';
import { productPayload, serializeProduct } from '../src/services/products.js';
import { assertDocFile, assertPdfFile, attachmentContentDisposition } from '../src/services/storage.js';

test('选填联系方式去空格、按列宽截断，留空落库为 NULL', () => {
  assert.equal(optionalText(null, 40), null);
  assert.equal(optionalText('   ', 40), null);
  assert.equal(optionalText('  +86 139-5542-1905  ', 40), '+86 139-5542-1905');
  assert.equal(optionalText('  wx_test  ', 80), 'wx_test');
  assert.equal(optionalText('1'.repeat(50), 40).length, 40);
  assert.equal(isPhone(optionalText(' +86 139-5542-1905 ', 40)), true);
});

test('分页默认 10 条且每页绝不超过 10 条', () => {
  assert.deepEqual(pageParams({}), { page: 1, pageSize: 10, offset: 0 });
  assert.deepEqual(pageParams({ page: 3, pageSize: 100 }), { page: 3, pageSize: 10, offset: 20 });
});

test('追溯码只含无歧义字符、长度固定且每次都不同', () => {
  const tokens = Array.from({ length: 100 }, () => randomTraceToken());
  for (const token of tokens) {
    assert.equal(token.length, 24);
    assert.match(token, /^[a-z0-9]{24}$/, token);
    assert.doesNotMatch(token, /[012ilo]/, token);
  }
  assert.equal(new Set(tokens).size, tokens.length);
  assert.equal(randomTraceToken(8).length, 8);
});

test('产品字段仅使用白名单并处理 JSON 与数值', () => {
  const data = productPayload({ productName: '锂电池', model: 'HM01', weightG: '60（+/-5）', rawMaterials: '[{"name":"锂","percentage":2.48}]', hacked: 'ignored' });
  assert.equal(data.product_name, '锂电池');
  assert.equal(data.weight_g, '60（+/-5）');
  assert.deepEqual(JSON.parse(data.raw_materials), [{ name: '锂', percentage: 2.48 }]);
  assert.equal(data.hacked, undefined);
});

test('产品多语言字段按白名单保存并兼容英文名称', () => {
  const data = productPayload({
    productName: '锂电池', model: 'HM01',
    translations: { en: { productName: 'Lithium Battery', notes: 'not public' }, fr: { safetyWarnings: { mode: 'list', items: [{ icon: null, text: 'Tenir à l’écart du feu.' }] } } },
  });
  const translations = JSON.parse(data.translations);
  assert.equal(data.product_name_en, 'Lithium Battery');
  assert.equal(translations.en.productName, 'Lithium Battery');
  assert.equal(translations.en.notes, undefined);
  assert.deepEqual(translations.fr.safetyWarnings, { mode: 'list', items: [{ icon: null, text: 'Tenir à l’écart du feu.' }], html: '', images: [], texts: [] });
});

test('产品序列化解析 JSON 并转换 camelCase', () => {
  const data = serializeProduct({
    product_name: '锂电池', customer_order_no: 'SO01',
    safety_warnings: '{"mode":"list","items":[{"text":"远离火源"}]}',
  });
  assert.equal(data.productName, '锂电池');
  assert.equal(data.customerOrderNo, 'SO01');
  // 板块负载（JSON 文本）解析为 {mode,items,html,images,texts}
  assert.deepEqual(data.safetyWarnings, { mode: 'list', items: [{ icon: null, text: '远离火源' }], html: '', images: [], texts: [] });
  // 非负载结构一律视为空
  assert.equal(serializeProduct({ environmental_impact: '<p>旧富文本</p>' }).environmentalImpact, null);
});

test('邮箱标准化与容错 JSON 解析', () => {
  assert.equal(normalizeEmail(' User@Example.COM '), 'user@example.com');
  assert.deepEqual(parseJson('bad json', []), []);
});

test('邮箱只要求包含 @，不再校验域名后缀或末尾标点', () => {
  assert.equal(serverIsEmail, isEmail);
  for (const value of ['llz3638436@vip.qq.com', 'llz3638436@vip.qq.com.', ' a@b ', 'name+tag@sub.domain', '用户@企业.中国']) {
    assert.equal(isEmail(value), true, value);
  }
  for (const value of ['', '  ', 'abc', '@example.com', 'user@', 'a b@c.com']) {
    assert.equal(isEmail(value), false, value);
  }
});

test('电话放行数字、横线与国际号码常用分隔符，忽略首尾空格', () => {
  assert.equal(serverIsPhone, isPhone);
  for (const value of ['', '13955421905', '+86 139-5542-1905', '+1 (202) 555-0123', ' 0044-20-7946-0958 ']) {
    assert.equal(isPhone(value), true, value);
  }
  for (const value of ['abc', '123@456', '电话 123']) {
    assert.equal(isPhone(value), false, value);
  }
});

test('附件上传校验 PDF 扩展名和文件头', () => {
  const valid = { originalname: 'report.PDF', buffer: Buffer.from('%PDF-1.7\n') };
  assert.doesNotThrow(() => assertPdfFile(valid));
  assert.throws(() => assertPdfFile({ ...valid, originalname: 'report.txt' }), /PDF/);
  assert.throws(() => assertPdfFile({ ...valid, buffer: Buffer.from('not a pdf') }), /PDF/);
});

test('符合性声明（DOC）校验：PDF 或位图，按文件头返回 MIME', () => {
  const pdf = { originalname: 'doc.pdf', buffer: Buffer.from('%PDF-1.7\n') };
  const png = { originalname: 'doc.png', buffer: Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(8)]) };
  const jpg = { originalname: 'doc.JPG', buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x00]) };
  const webp = { originalname: 'doc.webp', buffer: Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP')]) };
  assert.equal(assertDocFile(pdf), 'application/pdf');
  assert.equal(assertDocFile(png), 'image/png');
  assert.equal(assertDocFile(jpg), 'image/jpeg');
  assert.equal(assertDocFile(webp), 'image/webp');
  assert.throws(() => assertDocFile({ ...pdf, buffer: Buffer.from('not a pdf') }), /不一致/);
  assert.throws(() => assertDocFile({ ...png, buffer: Buffer.from('GIF89a') }), /不一致/);
  assert.throws(() => assertDocFile({ originalname: 'doc.gif', buffer: Buffer.from('GIF89a') }), /PDF/);
  assert.throws(() => assertDocFile({ originalname: 'doc.svg', buffer: Buffer.from('<svg>') }), /PDF/);
});

test('附件查看与下载响应头支持中文并移除换行', () => {
  const inline = attachmentContentDisposition('inline', '测试报告.pdf');
  const download = attachmentContentDisposition('attachment', 'bad\r\nname.pdf');
  assert.match(inline, /^inline;/);
  assert.match(inline, /filename\*=UTF-8''%E6%B5%8B%E8%AF%95%E6%8A%A5%E5%91%8A.pdf/);
  assert.match(download, /^attachment;/);
  assert.doesNotMatch(download, /[\r\n]/);
});

test('自定义规格按语言保存且名称和值必须成对', () => {
  const data = productPayload({
    productName: '锂电池', model: 'HM01',
    customSpecifications: [{ name: ' 防水等级 ', value: ' IP67 ' }],
    translations: { en: { customSpecifications: [{ name: 'Ingress protection', value: 'IP67' }] } },
  });
  assert.deepEqual(JSON.parse(data.custom_specifications), [{ name: '防水等级', value: 'IP67' }]);
  const translations = JSON.parse(data.translations);
  assert.deepEqual(translations.en.customSpecifications, [{ name: 'Ingress protection', value: 'IP67' }]);
  assert.throws(() => productPayload({ customSpecifications: [{ name: '缺少数值', value: '' }] }, false), /同时填写/);
});

test('富文本保留排版白名单并清除脚本和危险链接', () => {
  const data = productPayload({
    productName: '锂电池', model: 'HM01',
    wasteManagement: { mode: 'html', html: '<h2 style="color:#17634a">回收说明</h2><script>alert(1)</script><ul><li>单独收集</li></ul>' },
    complianceStatement: { mode: 'html', html: '<a href="javascript:alert(1)" target="_blank">声明</a>' },
  });
  // 自由编排模式 html 过白名单，脚本与危险链接被剔除
  const waste = JSON.parse(data.waste_management);
  assert.equal(waste.mode, 'html');
  assert.match(waste.html, /<h2 style="color:#17634a">/);
  assert.match(waste.html, /<ul><li>单独收集<\/li><\/ul>/);
  assert.doesNotMatch(waste.html, /script|alert/);
  const compliance = JSON.parse(data.compliance_statement);
  assert.doesNotMatch(compliance.html, /javascript:/);
  assert.match(compliance.html, /rel="noopener noreferrer"/);
  // 非负载结构直接拒绝
  assert.throws(() => productPayload({ productName: '锂电池', model: 'HM01', wasteManagement: '纯文本' }), /板块内容必须为/);
});

test('产品保存板块自定义图标：只保留内置图标与已上传图标地址', () => {
  const data = productPayload({
    productName: '锂电池', model: 'HM01',
    sectionIcons: {
      hazardousSubstances: { type: 'builtin', key: 'hazard' },
      rawMaterials: { type: 'upload', url: '/uploads/icon/a.png', name: '材料图标' },
      badSection: { type: 'builtin', key: 'materials' },
      broken: { type: 'upload', url: 'javascript:alert(1)' },
    },
  });
  const icons = JSON.parse(data.section_icons);
  assert.deepEqual(icons.hazardousSubstances, { type: 'builtin', key: 'hazard' });
  assert.deepEqual(icons.rawMaterials, { type: 'upload', url: '/uploads/icon/a.png', name: '材料图标' });
  // 非法板块 key 与危险地址被剔除
  assert.equal(icons.badSection, undefined);
  assert.equal(icons.broken, undefined);
  // 序列化回前端仍是对象
  assert.deepEqual(serializeProduct({ section_icons: data.section_icons }).sectionIcons, icons);
});

test('板块三模式内容并存：切换模式不丢其它内容', () => {
  const data = productPayload({
    productName: '锂电池', model: 'HM01',
    overview: {
      mode: 'html',
      items: [{ icon: null, text: '标称电压：3.7V' }],
      html: '<p><img src="/uploads/a.png">自由编排</p>',
      images: ['/uploads/b.png'],
      texts: ['轮播文案一'],
    },
  });
  const overview = JSON.parse(data.overview);
  // 各套内容都保留，mode 只记录用户选择的模式
  assert.equal(overview.mode, 'html');
  assert.deepEqual(overview.items, [{ icon: null, text: '标称电压：3.7V' }]);
  assert.match(overview.html, /自由编排/);
  assert.deepEqual(overview.images, ['/uploads/b.png']);
  assert.deepEqual(overview.texts, ['轮播文案一']);
  // 切回逐项模式后，自由编排与轮播内容仍在
  const switched = JSON.parse(productPayload({
    productName: '锂电池', model: 'HM01',
    overview: { mode: 'list', items: overview.items, html: overview.html, images: overview.images, texts: overview.texts },
  }).overview);
  assert.equal(switched.mode, 'list');
  assert.match(switched.html, /自由编排/);
  assert.deepEqual(switched.images, ['/uploads/b.png']);
  // 序列化回前端仍是对象结构
  assert.deepEqual(
    serializeProduct({ overview: data.overview }).overview,
    { mode: 'html', items: overview.items, html: overview.html, images: overview.images, texts: overview.texts },
  );
});

test('显式 productNameEn 以接口写入为准并同步英文译文；编辑器只写译文时保留人工英文', () => {
  const base = { productName: '聚合物锂离子电池', model: '12234' };
  // MCP 场景：productNameEn 是新值，但整体回传的 translations.en.productName 还是旧的人工译文
  const mcp = productPayload({
    ...base,
    productNameEn: 'Polymer lithium-ion battery',
    translations: { en: { productName: 'Polymer lithium battery' }, de: { productName: 'Polymer-Lithium-Batterie' } },
  });
  assert.equal(mcp.product_name_en, 'Polymer lithium-ion battery', '显式英文名不能被旧译文覆盖');
  assert.equal(JSON.parse(mcp.translations).en.productName, 'Polymer lithium-ion battery', '英文译文同步为新值');
  assert.equal(JSON.parse(mcp.translations).de.productName, 'Polymer-Lithium-Batterie', '其它语言译文不受影响');

  // 后台编辑器场景：不传 productNameEn，只写 translations.en.productName，保留人工译文
  const editor = productPayload({
    ...base,
    translations: { en: { productName: '人工维护的英文名' } },
  });
  assert.equal(editor.product_name_en, '人工维护的英文名');
  assert.equal(JSON.parse(editor.translations).en.productName, '人工维护的英文名');

  // 显式清空英文名时，同步移除英文译文里的 productName，不再回读旧值
  const cleared = productPayload({
    ...base,
    productNameEn: '',
    translations: { en: { productName: 'Polymer lithium battery' } },
  });
  assert.equal(cleared.product_name_en, null);
  assert.equal(JSON.parse(cleared.translations).en.productName, undefined);
});
