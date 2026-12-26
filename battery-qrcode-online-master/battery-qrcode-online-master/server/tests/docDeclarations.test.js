import test from 'node:test';
import assert from 'node:assert/strict';
import { buildProductDoc } from '../src/services/docDeclarations.js';
import { cleanValue, productPayload, serializeProduct } from '../src/services/products.js';

const signature = {
  name: '张三', title: '总经理', place: '深圳', signed_at: '2026-12-05 10:00:00', signature: 'data:image/png;base64,AAAA',
};
const company = {
  id: 12, name: '示例企业', name_en: 'Example Ltd', address: '深圳', address_en: 'Shenzhen', phone: '+86-755-0000', website: 'example.com',
  eu_rep_name: 'EU Rep', eu_rep_address: 'Paris', eu_rep_contact: 'Cameron', eu_rep_phone: '+33', eu_rep_email: 'a@b.com',
};

test('产品 DoC 字段：开关清洗为 0/1，所选签名只接受正整数，否则为空', () => {
  assert.equal(cleanValue('docEnabled', true), 1);
  assert.equal(cleanValue('docEnabled', 'true'), 0);
  assert.equal(cleanValue('docSignatureId', 7), 7);
  assert.equal(cleanValue('docSignatureId', '7'), null);
  assert.equal(cleanValue('docSignatureId', 0), null);
  assert.equal(cleanValue('docSignatureId', null), null);
  const payload = productPayload({ productName: '电池', model: 'X1', docEnabled: true, docSignatureId: 7 });
  assert.equal(payload.doc_enabled, 1);
  assert.equal(payload.doc_signature_id, 7);
  assert.equal(productPayload({ productName: '电池', model: 'X1' }).doc_signature_id, null);
  const row = { product_name: '电池', model: 'X1', doc_enabled: 1, doc_signature_id: 7 };
  assert.equal(serializeProduct(row).docSignatureId, 7);
  assert.equal(serializeProduct(row).docEnabled, true);
  assert.equal(serializeProduct({ product_name: '电池', model: 'X1', doc_enabled: 0 }).docSignatureId, null);
});

test('实时生成的声明文件：产品、企业、欧盟代表、条款与签名都取当前值', () => {
  const doc = buildProductDoc({
    product: serializeProduct({
      product_name: '聚合物锂电池', model: 'demo-7565121', batch_no: 'B1', nominal_voltage: '3.7', capacity_mah: '2000',
      certifications: JSON.stringify(['CE', 'UN38.3']),
    }),
    company,
    compliance: {
      fields: { docResponsibility: '制造商承担责任', docRegulations: 'EU 2023/1542', docStandards: 'IEC 62133', docNotifiedBody: '不适用' },
      translations: {
        // 英文译出了条款；法语的译文对象存在但 DoC 条款没译——不应出现在语言列表里
        en: { docResponsibility: 'Sole responsibility', docRegulations: 'EU 2023/1542', docStandards: 'IEC 62133', docNotifiedBody: 'N/A' },
        fr: { safetyWarnings: {} },
      },
    },
    signature,
  });
  assert.equal(doc.docNo, 'DC12-demo-7565121');
  assert.deepEqual(Object.keys(doc.clauses), ['zh', 'en']);
  assert.equal(doc.clauses.zh.docResponsibility, '制造商承担责任');
  assert.equal(doc.clauses.en.docNotifiedBody, 'N/A');
  assert.deepEqual(doc.product.certifications, ['CE', 'UN38.3']);
  assert.equal(doc.product.batchNo, 'B1');
  assert.equal(doc.manufacturer.nameEn, 'Example Ltd');
  // 声明文件第 2 节的制造商信息表带网站
  assert.equal(doc.manufacturer.website, 'example.com');
  assert.equal(doc.euRepresentative.name, 'EU Rep');
  assert.equal(doc.signature.signerName, '张三');
  assert.equal(doc.signature.image, signature.signature);
  assert.equal(doc.signature.signedAt, '2026-12-05 10:00:00');
  // 企业没有上传电子章时不盖章
  assert.deepEqual(doc.stamp, { image: '' });
});

test('声明文件盖章：企业电子章取 PNG data URL，其它格式或超长内容不进入声明文件', async () => {
  const { cleanDocStamp } = await import('../../shared/docConfig.js');
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  assert.equal(cleanDocStamp(png), png);
  // JPG / SVG / 外部链接都不是电子章
  for (const bad of ['data:image/jpeg;base64,AAAA', 'data:image/svg+xml,<svg/>', 'https://example.com/stamp.png', '<img src=x>']) {
    assert.equal(cleanDocStamp(bad), '');
  }
  assert.equal(cleanDocStamp(`data:image/png;base64,${'A'.repeat(400000)}`), '');
  const base = { company: { ...company, doc_stamp: png }, compliance: { fields: {}, translations: {} }, signature };
  const product = serializeProduct({ model: 'X1' });
  assert.deepEqual(buildProductDoc({ ...base, product }).stamp, { image: png });
  assert.deepEqual(buildProductDoc({ ...base, company: { ...company, doc_stamp: 'https://example.com/stamp.png' }, product }).stamp, { image: '' });
});

test('产品可以单独关闭盖章：企业有电子章时默认盖章，产品关闭后声明文件里不再带电子章', () => {
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  const base = { company: { ...company, doc_stamp: png }, compliance: { fields: {}, translations: {} }, signature };
  const off = serializeProduct({ model: 'X1', doc_stamp_enabled: 0 });
  assert.equal(off.docStampEnabled, false);
  assert.equal(serializeProduct({ model: 'X1', doc_stamp_enabled: 1 }).docStampEnabled, true);
  // 没有这一列的行（二维码、附件等）不带该字段
  assert.equal('docStampEnabled' in serializeProduct({ model: 'X1' }), false);
  assert.deepEqual(buildProductDoc({ ...base, product: off }).stamp, { image: '' });
  assert.deepEqual(buildProductDoc({ ...base, product: serializeProduct({ model: 'X1', doc_stamp_enabled: 1 }) }).stamp, { image: png });
});

test('声明文件编号：型号里的特殊字符被去掉，空型号用 MODEL 兜底', () => {
  const base = { company, compliance: { fields: {}, translations: {} }, signature };
  assert.equal(buildProductDoc({ ...base, product: serializeProduct({ model: 'A/B #01' }) }).docNo, 'DC12-AB01');
  assert.equal(buildProductDoc({ ...base, product: serializeProduct({ model: '' }) }).docNo, 'DC12-MODEL');
});

test('声明文件按语言取值的数据：产品信息带各语言译文，签署人带拼音姓名与职务/地点译文', async () => {
  const { docLabels } = await import('../../shared/docLabels.js');
  const { buildProductDoc } = await import('../src/services/docDeclarations.js');
  const doc = buildProductDoc({
    product: serializeProduct({
      model: 'X1', product_name: '聚合物锂电池', category: '便携式电池', chemistry: '<Li-ion NMC>',
      certifications: JSON.stringify(['CE', 'UN38.3']),
      serial_no: '见产品标签',
      translations: JSON.stringify({ en: { productName: 'Polymer Li-ion battery', category: 'Portable battery', serialNo: 'See the product label' }, fr: { productName: 'Batterie Li-ion' } }),
    }),
    company,
    compliance: { fields: { docResponsibility: '制造商承担责任' }, translations: { en: { docResponsibility: 'Sole responsibility' }, fr: { docResponsibility: 'Le fabricant assume' } } },
    signature: { name: '张三', name_en: 'San Zhang', title: '总经理', place: '深圳', signed_at: '2026-12-05 10:00:00', signature: 'data:image/png;base64,AAAA',
      translations: JSON.stringify({ en: { title: 'General Manager', place: 'Shenzhen' }, fr: { title: 'Directeur général' } }) },
  });
  // 说明文字写法的序列号带译文（法语没译：文件里回退英文）；普通编号写法的批次没有译文，不会带出空的 batchNo
  assert.deepEqual(doc.names, {
    en: { productName: 'Polymer Li-ion battery', category: 'Portable battery', serialNo: 'See the product label' },
    fr: { productName: 'Batterie Li-ion' },
  });
  assert.deepEqual(Object.keys(doc.clauses), ['zh', 'en', 'fr']);
  assert.equal(doc.signature.signerNameEn, 'San Zhang');
  assert.deepEqual(doc.signature.titleByLang, { en: 'General Manager', fr: 'Directeur général' });
  // 某语言只译了职务没译地点：地点的映射里不出现该语言的空值
  assert.deepEqual(doc.signature.placeByLang, { en: 'Shenzhen' });
  // 没有译文数据时输出空映射而不是报错
  const bare = buildProductDoc({ product: serializeProduct({ model: 'X1' }), company, compliance: { fields: {}, translations: {} }, signature });
  assert.deepEqual(bare.names, {});
  assert.deepEqual(bare.signature.titleByLang, {});
});

test('声明文件固定文案：26 种语言键齐全，sign 模板含 {name} 占位，缺键回退英文', async () => {
  const { DOC_LABELS, docLabels } = await import('../../shared/docLabels.js');
  const keys = Object.keys(DOC_LABELS.en);
  assert.equal(Object.keys(DOC_LABELS).length, 26);
  for (const [code, labels] of Object.entries(DOC_LABELS)) {
    for (const key of keys) assert.ok(labels[key], `缺少 ${code}.${key}`);
    assert.ok(labels.sign.includes('{name}'), `${code}.sign 应含 {name}`);
  }
  assert.equal(docLabels('en').mfr, 'Manufacturer');
  assert.equal(docLabels('fr').mfr, 'Fabricant');
  assert.equal(docLabels('zz').mfr, 'Manufacturer');
});

test('声明文件第 3 节的标题与预置的「声明责任」译文是同一句话（文件里不再重复显示正文）', async () => {
  const { DOC_LABELS } = await import('../../shared/docLabels.js');
  const { DOC_TRANSLATION_DEFAULTS } = await import('../../shared/docConfigTranslations.js');
  const { DOC_FIELD_DEFAULTS } = await import('../../shared/docConfig.js');
  const withoutPeriod = (value) => value.trim().replace(/[.。]$/, '');
  for (const [code, labels] of Object.entries(DOC_LABELS)) {
    const preset = code === 'zh' ? DOC_FIELD_DEFAULTS.docResponsibility : DOC_TRANSLATION_DEFAULTS[code].docResponsibility;
    assert.equal(labels.resp, withoutPeriod(preset), `${code} 的声明责任标题与预置译文不一致`);
  }
});
