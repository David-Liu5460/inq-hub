/**
 * 产品合规数据相关的六个小模块：DoC 签名库与声明文件、号段登记与验真、第三方核验记录、
 * 电池动态记录（SoH / 循环次数等）、数据出境授权、图片上传与企业图标库、工作台看板。
 * 共同关注点：产品必须属于本企业（防跨企业挂载）、订阅到期后只读、无编辑权限的成员 403、作废不物理删除。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createProduct, insertUser, setupApi, uniqueEmail } from './helpers/apiServer.js';

const SIGNATURE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const pngBytes = () => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 0x01)]);
const pdfBytes = () => Buffer.concat([Buffer.from('%PDF-1.4\n%âãÏÓ\n'), Buffer.alloc(64, 0x20)]);

test('产品合规数据模块接口', async (t) => {
  const app = await setupApi(t);
  if (!app) return;
  const { companyId, owner, admin, member } = await app.createWorkspace();
  const ctx = { token: owner.token, companyId };
  const product = await createProduct(app, { ...ctx, productName: '合规数据电池', model: 'DPP-1000', batchNo: 'BDPP01' });
  const other = await createProduct(app, { ...ctx, productName: '另一款电池', model: 'DPP-2000', batchNo: 'BDPP02' });
  const outsider = await app.createWorkspace();
  let withDocId;

  await t.test('DoC 签名库：新增、默认签名、回收站与恢复', async () => {
    const base = `/api/companies/${companyId}/doc/signatures`;
    assert.equal((await app.request('GET', base, { token: member.token, companyId })).status, 403, '没有编辑权限的成员不能查看');
    assert.equal((await app.request('GET', base, { token: outsider.owner.token, companyId })).status, 403, '其它企业不能访问');
    assert.deepEqual((await app.request('GET', base, ctx)).body, [], '新企业签名库为空');

    assert.equal((await app.request('POST', base, { ...ctx, body: { signature: SIGNATURE } })).status, 400, '签署人姓名必填');
    assert.equal((await app.request('POST', base, { ...ctx, body: { name: '张工', signature: 'https://x.y/s.png' } })).status, 400, '签名须为 PNG 图片');
    const first = await app.request('POST', base, { ...ctx, body: { name: '张工', nameEn: 'Engineer Zhang', title: '质量负责人', place: '深圳', signature: SIGNATURE } });
    assert.equal(first.status, 201, JSON.stringify(first.body));
    assert.equal(first.body.isDefault, true, '企业的第一份签名自动成为默认签名');
    assert.equal(first.body.inUse, 0);
    const second = await app.request('POST', base, { ...ctx, body: { name: '李总', signature: SIGNATURE } });
    assert.equal(second.status, 201);
    assert.equal(second.body.isDefault, false);

    const list = await app.request('GET', base, ctx);
    assert.equal(list.body.length, 2);
    assert.equal(list.body[0].name, '李总', '按创建时间倒序');
    assert.equal((await app.request('GET', `${base}?statuses=deleted`, ctx)).body.length, 0);

    assert.equal((await app.request('PUT', `${base}/99999999/default`, { ...ctx, body: { isDefault: true } })).status, 404);
    assert.equal((await app.request('PUT', `${base}/${second.body.id}/default`, { token: outsider.owner.token, companyId, body: { isDefault: true } })).status, 403, '不是本企业成员');
    const setDefault = await app.request('PUT', `${base}/${second.body.id}/default`, { ...ctx, body: { isDefault: true } });
    assert.equal(setDefault.body.isDefault, true);
    assert.equal(setDefault.body.id, second.body.id);
    const afterSet = (await app.request('GET', base, ctx)).body;
    assert.deepEqual(afterSet.filter((item) => item.isDefault).map((item) => item.id), [second.body.id], '每家企业最多一份默认签名');
    const unset = await app.request('PUT', `${base}/${second.body.id}/default`, { ...ctx, body: { isDefault: false } });
    assert.equal(unset.status, 200);
    assert.equal((await app.request('GET', base, ctx)).body.some((item) => item.isDefault), false);
    assert.equal((await app.request('PUT', `${base}/${first.body.id}/default`, { ...ctx, body: { isDefault: true } })).status, 200);

    // 被产品选用的签名不能删
    const withDoc = await createProduct(app, { ...ctx, productName: '带声明的电池', model: 'DOC-100', batchNo: 'B-DOC-01', docEnabled: true, docSignatureId: first.body.id });
    withDocId = withDoc.id;
    const withDocDetail = (await app.request('GET', `/api/products/${withDoc.id}`, ctx)).body;
    assert.equal(withDocDetail.docEnabled, true, JSON.stringify(withDocDetail));
    assert.equal(Number(withDocDetail.docSignatureId), Number(first.body.id));
    const inUse = (await app.request('GET', base, ctx)).body.find((item) => item.id === first.body.id);
    assert.equal(inUse.inUse, 1);
    assert.equal((await app.request('DELETE', `${base}/${first.body.id}`, ctx)).status, 400, '仍被产品选用时拒绝删除');
    assert.equal((await app.request('DELETE', `${base}/99999999`, ctx)).status, 404);
    assert.equal((await app.request('DELETE', `${base}/${second.body.id}`, { token: member.token, companyId })).status, 403);
    const removed = await app.request('DELETE', `${base}/${second.body.id}`, ctx);
    assert.match(removed.body.message, /回收站/);
    assert.equal((await app.request('GET', base, ctx)).body.length, 1);
    const recycled = (await app.request('GET', `${base}?statuses=deleted`, ctx)).body;
    assert.equal(recycled.length, 1);
    assert.equal(recycled[0].deletedAt != null, true);
    assert.equal((await app.request('POST', `${base}/${second.body.id}/restore`, ctx)).status, 200);
    assert.equal((await app.request('POST', `${base}/${second.body.id}/restore`, ctx)).status, 404, '已恢复的签名不在回收站里');
    assert.equal((await app.request('GET', base, ctx)).body.length, 2);
  });

  await t.test('产品声明文件：后台实时预览与两个挂载路径', async () => {
    const list = await app.request('GET', '/api/products', ctx);
    const withDoc = list.body.items.find((item) => item.model === 'DOC-100');
    assert.equal((await app.request('GET', `/api/products/${product.id}/doc`, ctx)).status, 400, '未开启声明文件时提示先开启');
    assert.equal((await app.request('GET', `/api/products/${withDoc.id}/doc`, { token: member.token, companyId })).status, 403);
    assert.equal((await app.request('GET', `/api/products/${withDoc.id}/doc`, { token: outsider.owner.token, companyId })).status, 403, '不是本企业成员');
    assert.equal((await app.request('GET', '/api/products/99999999/doc', ctx)).status, 404);

    const doc = await app.request('GET', `/api/products/${withDoc.id}/doc`, ctx);
    assert.equal(doc.status, 200, JSON.stringify(doc.body));
    assert.equal(doc.body.docNo, `DC${companyId}-DOC-100`, '编号 = 企业 id + 型号（去掉型号里的特殊字符）');
    assert.equal(doc.body.product.model, 'DOC-100');
    assert.equal(doc.body.product.productName, '带声明的电池');
    assert.equal(doc.body.manufacturer.name.length > 0, true);
    assert.equal(doc.body.signature.signerName, '张工');
    assert.equal(doc.body.signature.image, SIGNATURE);
    assert.deepEqual(Object.keys(doc.body.clauses.zh), ['docResponsibility', 'docRegulations', 'docStandards', 'docNotifiedBody']);
    assert.equal(doc.body.names.zh, undefined, '中文不需要译文');

    // 同一份路由同时挂在 /api/companies/:id 与 /api/products/:id 下，两处都要能到达
    // /api/companies 挂载点下 :id 先被企业上下文中间件当成企业 id（要求当前用户是其成员），
    // 所以产品声明实际只走 /api/products/:id/doc；企业签名库则只走 /api/companies/:id/doc/signatures
    const viaCompany = await app.request('GET', `/api/companies/${withDoc.id}/doc`, ctx);
    assert.equal(viaCompany.status, 403, '把产品 id 当企业 id 访问会被企业上下文拦下');
    const signaturesViaCompany = await app.request('GET', `/api/companies/${companyId}/doc/signatures`, ctx);
    assert.equal(signaturesViaCompany.status, 200);
    assert.equal(signaturesViaCompany.body.length, 2);
    const signaturesViaProducts = await app.request('GET', `/api/products/${companyId}/doc/signatures`, ctx);
    // /api/products 挂载点下先经过产品的 :id 参数校验（把企业 id 当产品 id 查），签名库实际只走 /api/companies 挂载点
    assert.equal(signaturesViaProducts.status, 200, '经 /api/products 挂载点也能读取企业签名库（:id 须是本企业的产品）');
    assert.equal(signaturesViaProducts.body.length, 2);
    assert.equal((await app.request('GET', `/api/products/${withDoc.id}/doc/signatures`, ctx)).body.length, 2, '签名库按企业取，与路径里的产品 id 无关');
    assert.equal((await app.request('GET', `/api/products/${companyId}/doc/signatures`, { token: outsider.owner.token, companyId })).status, 403);
    assert.equal((await app.request('GET', `/api/companies/99999999/doc`, ctx)).status, 403, '企业上下文：不是该企业成员');
  });

  let rangeId;
  await t.test('号段登记：边界校验、重叠拦截、作废', async () => {
    await app.sql("UPDATE companies SET national_code='cn99001' WHERE id=?", [companyId]);
    const base = '/api/serial-ranges';
    const options = await app.request('GET', `${base}/products`, ctx);
    assert.equal(options.status, 200);
    assert.ok(options.body.items.some((item) => Number(item.id) === Number(product.id)));
    assert.equal((await app.request('GET', `${base}/products`, { token: outsider.owner.token, companyId })).status, 403);

    assert.equal((await app.request('GET', base, ctx)).body.total, 0);
    const create = (body, token = owner.token, cid = companyId) => app.request('POST', base, { token, companyId: cid, body });
    const invalid = [
      [{ batteryType: 'LI' }, /请选择产品/],
      [{ productId: 99999999, batteryType: 'LI', batchNo: 'B1', startNo: '1', endNo: '10' }, /产品不存在/, 404],
      [{ productId: product.id, batteryType: 'XX', batchNo: 'B1', startNo: '1', endNo: '10' }, /电池类型/],
      [{ productId: product.id, batteryType: 'LI', batchNo: '', startNo: '1', endNo: '10' }, /批次号/],
      [{ productId: product.id, batteryType: 'LI', batchNo: 'B1', startNo: '10', endNo: '1' }, /起始流水号不能大于/],
      [{ productId: product.id, batteryType: 'LI', batchNo: 'B1', startNo: 'a', endNo: '10' }, /非负整数/],
      [{ productId: product.id, batteryType: 'LI', batchNo: 'B1', startNo: '1', endNo: '1000002' }, /最多 1000000/],
    ];
    for (const [body, pattern, status = 400] of invalid) {
      const response = await create(body);
      assert.equal(response.status, status, JSON.stringify(body));
      assert.match(response.body.message, pattern);
    }
    assert.equal((await create({ productId: product.id, batteryType: 'LI', batchNo: 'BDPP01', startNo: '1', endNo: '10' }, member.token)).status, 403, '没有编辑权限');
    assert.equal((await create({ productId: product.id, batteryType: 'LI', batchNo: 'BDPP01', startNo: '1', endNo: '10' }, outsider.owner.token, outsider.companyId)).status, 404, '不能给别家企业的产品登记');

    const created = await create({ productId: product.id, batteryType: 'LI', batchNo: 'BDPP01', prefix: 'a', startNo: '1', endNo: '100' });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    rangeId = created.body.id;
    assert.equal(created.body.status, 'active');
    assert.equal(created.body.prefix, 'A', '前缀统一大写');
    assert.equal(created.body.sampleCode, 'LI-CN99001-BDPP01-1', '明码示例按企业号与起始流水号拼装（不带前缀）');
    assert.match(created.body.message, /已登记/);

    const overlaps = [
      [{ batchNo: 'BDPP01', prefix: 'A', startNo: '50', endNo: '150' }, /重叠/],
      [{ batchNo: 'BDPP01', prefix: 'A', startNo: '100', endNo: '200' }, /重叠/, '端点相等也视为重叠'],
      [{ batchNo: 'bdpp01', prefix: '', startNo: '100', endNo: '101' }, /重叠/, '批次号不区分大小写'],
    ];
    for (const [body, pattern, note] of overlaps) {
      const response = await create({ productId: product.id, batteryType: 'LI', ...body });
      assert.equal(response.status, 409, note || JSON.stringify(body));
      assert.match(response.body.message, pattern);
      assert.ok(body.startNo === '50' ? response.body.details.conflict : true);
    }
    // 重叠判定不看前缀：同批次同数字区间即使前缀不同也拒绝（保守策略）；错开区间或换批次即可
    assert.equal((await create({ productId: product.id, batteryType: 'LI', batchNo: 'BDPP01', prefix: 'B', startNo: '1', endNo: '100' })).status, 409);
    assert.equal((await create({ productId: product.id, batteryType: 'LI', batchNo: 'BDPP01', prefix: 'B', startNo: '101', endNo: '200' })).status, 201);
    assert.equal((await create({ productId: product.id, batteryType: 'LI', batchNo: 'BDPP02', prefix: 'A', startNo: '1', endNo: '100' })).status, 201);

    const list = await app.request('GET', base, ctx);
    assert.equal(list.body.total, 3);
    assert.equal(list.body.items[0].batchNo, 'BDPP02', '按登记时间倒序：最后登记的在前');
    assert.equal(list.body.items[0].prefix, 'A');
    assert.equal((await app.request('GET', `${base}?productId=${other.id}`, ctx)).body.total, 0, '按产品筛选');
    assert.equal((await app.request('GET', `${base}?productId=${product.id}`, ctx)).body.total, 3);
    assert.equal((await app.request('GET', base, { token: outsider.owner.token, companyId: outsider.companyId })).body.total, 0, '企业隔离');
    await app.sql("UPDATE companies SET national_code='' WHERE id=?", [companyId]);
    assert.equal((await app.request('GET', base, ctx)).body.items[0].sampleCode, null, '企业号缺失时不给半截示例');
    await app.sql("UPDATE companies SET national_code='CN99001' WHERE id=?", [companyId]);

    assert.equal((await app.request('PUT', `${base}/99999999/void`, { ...ctx, body: {} })).status, 404);
    assert.equal((await app.request('PUT', `${base}/${rangeId}/void`, { token: member.token, companyId, body: {} })).status, 403);
    assert.equal((await app.request('PUT', `${base}/${rangeId}/void`, { token: outsider.owner.token, companyId: outsider.companyId, body: {} })).status, 404);
    const voided = await app.request('PUT', `${base}/${rangeId}/void`, { ...ctx, body: {} });
    assert.equal(voided.status, 200);
    assert.match(voided.body.message, /作废/);
    assert.equal((await app.sql('SELECT status FROM product_serial_ranges WHERE id=?', [rangeId]))[0].status, 'void');
    assert.equal((await app.request('PUT', `${base}/${rangeId}/void`, { ...ctx, body: {} })).status, 400, '不能重复作废');
    assert.equal((await app.request('GET', base, ctx)).body.total, 3, '作废不物理删除');
    // 作废后同区间可以重新登记
    assert.equal((await create({ productId: product.id, batteryType: 'LI', batchNo: 'BDPP01', prefix: 'A', startNo: '1', endNo: '100' })).status, 201, '作废的号段不再参与重叠判定');
  });

  let verificationId;
  let attachmentId;
  await t.test('第三方核验：登记校验、附件归属、状态推导与撤销', async () => {
    const base = '/api/verifications';
    const upload = new FormData();
    upload.append('file', new Blob([pdfBytes()], { type: 'application/pdf' }), '核验报告.pdf');
    upload.append('displayName', 'UN38.3 报告');
    attachmentId = (await app.request('POST', `/api/products/${product.id}/attachments`, { ...ctx, body: upload })).body.id;

    const options = await app.request('GET', `${base}/options`, ctx);
    assert.equal(options.status, 200);
    assert.deepEqual(options.body.verifierTypes.map((item) => item.value), ['third_party', 'notified_body', 'lab', 'customer']);
    assert.ok(options.body.fields.some((field) => field.key === 'productName' && field.visibility === 'public'));
    assert.equal(options.body.fields.find((field) => field.key === 'model').visibility, 'public');
    assert.equal(options.body.fields.some((field) => field.key === 'notAField'), false);
    assert.ok(options.body.products.some((item) => Number(item.id) === Number(product.id)));

    const create = (body, token = owner.token, cid = companyId) => app.request('POST', base, { token, companyId: cid, body });
    const valid = { productId: product.id, verifierName: '华测检测', verifierType: 'third_party', reportNo: 'RPT-2026-001', standard: 'IEC 62133', scope: ['model', 'chemistry'], verifiedAt: '2026-01-15', validUntil: '2027-01-15', remark: '抽样检验' };
    const invalid = [
      [{ ...valid, verifierName: '' }, /核验机构名称/],
      [{ ...valid, verifierType: 'other' }, /核验机构类型/],
      [{ ...valid, reportNo: '' }, /核验报告编号/],
      [{ ...valid, verifiedAt: '2026/01/15' }, /YYYY-MM-DD/],
      [{ ...valid, validUntil: '2025-01-01' }, /不能早于/],
      [{ ...valid, scope: ['notAField'] }, /至少选择一个/],
      [{ ...valid, attachmentId: 99999999 }, /附件不存在或不属于该产品/],
      [{ ...valid, productId: 99999999 }, /产品不存在/, 404],
    ];
    for (const [body, pattern, status = 400] of invalid) {
      const response = await create(body);
      assert.equal(response.status, status, JSON.stringify(body));
      assert.match(response.body.message, pattern);
    }
    // 附件挂在另一款产品下：不能挪到本产品的核验记录上
    const otherUpload = new FormData();
    otherUpload.append('file', new Blob([pdfBytes()], { type: 'application/pdf' }), '其它.pdf');
    const otherAttachment = (await app.request('POST', `/api/products/${other.id}/attachments`, { ...ctx, body: otherUpload })).body.id;
    assert.equal((await create({ ...valid, attachmentId: otherAttachment })).status, 400);
    assert.equal((await create(valid, member.token)).status, 403);
    assert.equal((await create(valid, outsider.owner.token, outsider.companyId)).status, 404, '别家企业的产品不存在');

    const created = await create({ ...valid, scope: ['model', 'chemistry', '不存在的字段'], attachmentId });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    verificationId = created.body.id;
    assert.equal(created.body.status, 'valid');
    assert.deepEqual(created.body.scope, ['model', 'chemistry'], '不认识的字段被丢弃');
    assert.equal(Number(created.body.attachmentId), Number(attachmentId));
    assert.equal(created.body.validUntil, '2027-01-15');
    assert.match(created.body.message, /已登记/);

    const expired = await create({ ...valid, reportNo: 'RPT-2025-000', verifiedAt: '2024-01-01', validUntil: '2024-12-31' });
    assert.equal(expired.body.status, 'expired', '有效期早于今天即已过期');
    const { validUntil: _omitted, ...withoutExpiry } = valid;
    assert.equal((await create({ ...withoutExpiry, reportNo: 'RPT-2026-002' })).body.validUntil, null, '有效期为选填');

    const list = await app.request('GET', base, ctx);
    assert.equal(list.body.total, 3);
    assert.equal(list.body.items[0].status, 'valid', '有效的排在前面');
    assert.equal(list.body.items[2].id, expired.body.id);
    assert.equal((await app.request('GET', `${base}?productId=${other.id}`, ctx)).body.total, 0);
    assert.equal((await app.request('GET', base, { token: member.token, companyId })).status, 200, '列表对企业内所有成员开放');
    assert.equal((await app.request('GET', base, { token: outsider.owner.token, companyId: outsider.companyId })).body.total, 0, '企业隔离');

    assert.equal((await app.request('PUT', `${base}/99999999/revoke`, { ...ctx, body: {} })).status, 404);
    assert.equal((await app.request('PUT', `${base}/${verificationId}/revoke`, { token: member.token, companyId, body: {} })).status, 403);
    assert.equal((await app.request('PUT', `${base}/${verificationId}/revoke`, { token: outsider.owner.token, companyId: outsider.companyId, body: {} })).status, 404);
    const revoked = await app.request('PUT', `${base}/${verificationId}/revoke`, { ...ctx, body: {} });
    assert.match(revoked.body.message, /已撤销/);
    const after = (await app.request('GET', base, ctx)).body.items.find((item) => item.id === verificationId);
    assert.equal(after.status, 'revoked');
    assert.equal((await app.request('PUT', `${base}/${verificationId}/revoke`, { ...ctx, body: {} })).status, 400, '不能重复撤销');
    assert.equal((await app.request('GET', base, ctx)).body.total, 3, '撤销不物理删除');
  });

  let recordId;
  await t.test('动态记录：单条与批量登记、作废、汇总', async () => {
    const base = '/api/dynamic-records';
    const options = await app.request('GET', `${base}/options`, ctx);
    assert.equal(options.body.recordTypes.length, 6);
    assert.ok(options.body.products.some((item) => Number(item.id) === Number(product.id)));

    const create = (body, token = owner.token) => app.request('POST', base, { token, companyId, body });
    const valid = { productId: product.id, serialNo: 'SN-0001', type: 'soh', value: '92.5', occurredAt: '2026-05-01 10:00', content: '例行检测' };
    const invalid = [
      [{ ...valid, productId: 99999999 }, /产品不存在/, 404],
      [{ ...valid, serialNo: '', batchNo: '' }, /至少填写一项/],
      [{ ...valid, type: 'nope' }, /记录类型/],
      [{ ...valid, occurredAt: '2026-05-01 25:00' }, /发生时间格式/],
      [{ ...valid, value: '120' }, /0 至 100/],
      [{ ...valid, type: 'cycle_count', value: '10.5' }, /非负整数/],
      [{ ...valid, type: 'repair', value: '' , content: '' }, null],
    ];
    for (const [body, pattern, status = 400] of invalid) {
      const response = await create(body);
      if (pattern) {
        assert.equal(response.status, status, JSON.stringify(body));
        assert.match(response.body.message, pattern);
      } else {
        assert.equal(response.status, 201, '非数值类型不要求 value 与 content 同时存在');
      }
    }
    assert.equal((await create(valid, member.token)).status, 403);

    const created = await create({ ...valid, source: 'api' });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    recordId = created.body.id;
    assert.equal(created.body.value, 92.5);
    assert.equal(created.body.source, 'manual', '接口登记一律记为手动，来源字段以服务端为准');
    assert.equal(created.body.status, 'active');
    const byBatch = await create({ productId: product.id, batchNo: 'BDPP01', type: 'cycle_count', value: '300', occurredAt: '2026-05-02' });
    assert.equal(byBatch.status, 201);
    assert.equal(byBatch.body.value, 300);
    const repair = await create({ productId: other.id, serialNo: 'SN-0002', type: 'repair', content: '更换外壳', occurredAt: '2026-05-03 08:30' });
    assert.equal(repair.status, 201);
    assert.equal(repair.body.value, null, '文本类记录 value 为空');

    const batchInvalid = [
      [[{ ...valid, serialNo: 'SN-0003' }, { ...valid, serialNo: 'SN-0004', type: 'nope' }], /记录类型/],
      [[{ ...valid, productId: 99999999 }], /不属于本企业/, 404],
      [[], /没有可导入的记录/],
      ['not-an-array', /没有可导入的记录/],
    ];
    for (const [records, pattern, status = 400] of batchInvalid) {
      const response = await app.request('POST', `${base}/batch`, { ...ctx, body: { records } });
      assert.equal(response.status, status, JSON.stringify(records));
      assert.match(response.body.message, pattern);
    }
    const before = (await app.request('GET', base, ctx)).body.total;
    const batch = await app.request('POST', `${base}/batch`, { ...ctx, body: { records: [
      { productId: product.id, serialNo: 'SN-0003', type: 'soh', value: '90', occurredAt: '2026-05-04', source: 'api' },
      { productId: product.id, serialNo: 'SN-0004', type: 'soh', value: '88', occurredAt: '2026-05-04', source: 'manual' },
    ] } });
    assert.equal(batch.status, 201, JSON.stringify(batch.body));
    assert.equal(batch.body.inserted, 2);
    assert.equal((await app.request('GET', base, ctx)).body.total, before + 2);
    const sources = await app.sql('SELECT source FROM product_dynamic_records WHERE serial_no IN (?,?) ORDER BY id', ['SN-0003', 'SN-0004']);
    assert.deepEqual(sources.map((row) => row.source), ['api', 'import'], '批量导入：接口来源保留 api，其余记为 import');
    assert.equal((await app.request('POST', `${base}/batch`, { token: member.token, companyId, body: { records: [{ ...valid, serialNo: 'SN-0005' }] } })).status, 403);

    const list = await app.request('GET', `${base}?productId=${product.id}&serialNo=SN-0001`, ctx);
    assert.equal(list.body.total, 2, '校验用例里合法登记的那条维修记录也在 SN-0001 下');
    assert.equal(list.body.items.some((item) => item.id === recordId), true);
    assert.equal(list.body.items[0].occurredAt >= list.body.items[1].occurredAt, true, '按发生时间倒序');
    assert.equal((await app.request('GET', `${base}?productId=${product.id}&batchNo=BDPP01`, ctx)).body.total, 1);
    assert.equal((await app.request('GET', `${base}?productId=${product.id}&type=soh`, ctx)).body.total, 3);
    assert.equal((await app.request('GET', `${base}?type=repair`, ctx)).body.total, 2, '另一款产品的维修记录 + 校验用例里合法登记的一条');
    assert.equal((await app.request('GET', base, { token: outsider.owner.token, companyId: outsider.companyId })).body.total, 0, '企业隔离');
    assert.equal((await app.request('GET', base, { token: member.token, companyId })).status, 200);

    const summary = await app.request('GET', `${base}/summary?productId=${product.id}`, ctx);
    assert.equal(summary.status, 200, JSON.stringify(summary.body));
    assert.deepEqual(summary.body.scope, { productId: Number(product.id) });
    const all = await app.request('GET', `${base}/summary`, ctx);
    assert.equal(all.body.scope, null);

    assert.equal((await app.request('PUT', `${base}/99999999/void`, { ...ctx, body: {} })).status, 404);
    assert.equal((await app.request('PUT', `${base}/${recordId}/void`, { token: member.token, companyId, body: {} })).status, 403);
    assert.equal((await app.request('PUT', `${base}/${recordId}/void`, { token: outsider.owner.token, companyId: outsider.companyId, body: {} })).status, 404);
    const voided = await app.request('PUT', `${base}/${recordId}/void`, { ...ctx, body: {} });
    assert.match(voided.body.message, /已作废/);
    assert.equal((await app.request('PUT', `${base}/${recordId}/void`, { ...ctx, body: {} })).status, 400);
    assert.equal((await app.request('GET', `${base}?productId=${product.id}&serialNo=SN-0001`, ctx)).body.items.some((item) => item.id === recordId), false, '作废的记录不再出现在列表');
    assert.equal((await app.sql('SELECT status FROM product_dynamic_records WHERE id=?', [recordId]))[0].status, 'void');
  });

  let authorizationId;
  await t.test('数据出境授权：登记、导出预览、撤销', async () => {
    const base = '/api/data-transfers';
    const options = await app.request('GET', `${base}/options`, ctx);
    assert.equal(options.status, 200);
    assert.ok(options.body.fields.some((field) => field.key === 'batchNo' && field.publicByDefault === false), '非公开字段默认不导出，需授权');
    assert.equal(options.body.fields.find((field) => field.key === 'model').publicByDefault, true, '公开且跨境的字段默认导出');
    assert.ok(options.body.fields.every((field) => field.visibility !== 'restricted'), '内部字段不可授权');
    assert.ok(options.body.products.some((item) => Number(item.id) === Number(product.id)));
    assert.equal((await app.request('GET', base, ctx)).body.total, 0);

    const create = (body, token = owner.token) => app.request('POST', base, { token, companyId, body });
    const valid = { purpose: '欧盟客户电池护照合规', recipient: 'EU Partner GmbH', recipientRegion: '德国', legalBasis: '合同第 5 条', fields: ['batchNo', 'chemistry', 'notAField'], expiresAt: '2099-12-31', remark: '年度审计' };
    const invalid = [
      [{ ...valid, purpose: 'x' }, /授权目的/],
      [{ ...valid, recipient: '' }, /数据接收方/],
      [{ ...valid, legalBasis: '' }, /法律依据/],
      [{ ...valid, fields: ['notAField'] }, /至少勾选一个/],
      [{ ...valid, expiresAt: '2099-13-01' }, /YYYY-MM-DD/],
      [{ ...valid, expiresAt: '2000-01-01' }, /不能早于今天/],
    ];
    for (const [body, pattern] of invalid) {
      const response = await create(body);
      assert.equal(response.status, 400, JSON.stringify(body));
      assert.match(response.body.message, pattern);
    }
    assert.equal((await create(valid, member.token)).status, 403);
    const created = await create(valid);
    assert.equal(created.status, 201, JSON.stringify(created.body));
    authorizationId = created.body.id;
    assert.equal(created.body.status, 'valid');
    assert.deepEqual(created.body.fields, ['batchNo', 'chemistry'], '不可授权的字段被丢弃');
    assert.equal(created.body.fieldLabels.length, 2);
    assert.equal((await create({ ...valid, expiresAt: '2001-01-02' })).status, 400, '早于今天的有效期在登记时就会被拒绝');
    const { expiresAt: _dropped, ...noExpiry } = valid;
    const expiring = await create({ ...noExpiry, purpose: '已过期的授权', expiresAt: '2099-12-31' });
    await app.sql("UPDATE data_transfer_authorizations SET expires_at='2001-01-01' WHERE id=?", [expiring.body.id]);
    assert.equal((await app.request('GET', base, ctx)).body.items.find((item) => item.id === expiring.body.id).status, 'expired', '有效期早于今天即已过期');
    assert.equal((await create({ ...noExpiry, purpose: '不限有效期' })).body.expiresAt, null, '有效期为选填');

    const list = await app.request('GET', base, ctx);
    assert.equal(list.body.total, 3);
    assert.equal((await app.request('GET', base, { token: outsider.owner.token, companyId: outsider.companyId })).body.total, 0, '企业隔离');
    assert.equal((await app.request('GET', base, { token: member.token, companyId })).status, 200);

    assert.equal((await app.request('GET', `${base}/99999999/preview?productId=${product.id}`, ctx)).status, 404);
    assert.equal((await app.request('GET', `${base}/${authorizationId}/preview`, ctx)).status, 400, '必须选择产品');
    assert.equal((await app.request('GET', `${base}/${authorizationId}/preview?productId=99999999`, ctx)).status, 404);
    const preview = await app.request('GET', `${base}/${authorizationId}/preview?productId=${product.id}`, ctx);
    assert.equal(preview.status, 200, JSON.stringify(preview.body));
    assert.equal(preview.body.fields.batchNo, 'BDPP01', '授权内且产品有值的字段进入导出预览');
    assert.equal(preview.body.fields.model, 'DPP-1000', '公开且跨境的基础字段无需授权');
    assert.equal(preview.body.fields.productName, '合规数据电池', '公开且跨境的基础字段默认导出');
    assert.equal('serialNo' in preview.body.fields, false, '未授权且产品有值的字段不导出');
    assert.equal(preview.body.fieldLabels.batchNo.length > 0, true);
    const expiredPreview = await app.request('GET', `${base}/${expiring.body.id}/preview?productId=${product.id}`, ctx);
    assert.equal(expiredPreview.body.fields.batchNo, undefined, '已过期的授权不再追加字段');
    assert.equal(expiredPreview.body.fields.model, 'DPP-1000', '基础字段不受授权状态影响');

    assert.equal((await app.request('PUT', `${base}/99999999/revoke`, { ...ctx, body: {} })).status, 404);
    assert.equal((await app.request('PUT', `${base}/${authorizationId}/revoke`, { token: member.token, companyId, body: {} })).status, 403);
    assert.equal((await app.request('PUT', `${base}/${authorizationId}/revoke`, { token: outsider.owner.token, companyId: outsider.companyId, body: {} })).status, 404);
    const revoked = await app.request('PUT', `${base}/${authorizationId}/revoke`, { ...ctx, body: {} });
    assert.match(revoked.body.message, /已撤销/);
    assert.equal((await app.request('GET', base, ctx)).body.items.find((item) => item.id === authorizationId).status, 'revoked');
    assert.equal((await app.request('PUT', `${base}/${authorizationId}/revoke`, { ...ctx, body: {} })).status, 400, '不能重复撤销');
  });

  await t.test('图片上传与企业图标库', async () => {
    const base = '/api/uploads';
    const upload = (name, bytes, type = 'image/png', token = owner.token) => {
      const data = new FormData();
      data.append('file', new Blob([bytes], { type }), name);
      return app.request('POST', `${base}/image`, { token, companyId, body: data });
    };
    assert.equal((await app.request('GET', `${base}/icons`, ctx)).body.items.length, 0);
    assert.equal((await app.request('GET', `${base}/icons`, { token: outsider.owner.token, companyId: outsider.companyId })).body.items.length, 0, '图标库按企业隔离');
    assert.equal((await app.request('GET', `${base}/icons`, { token: member.token, companyId })).status, 200, '图标库对企业内所有成员可读');

    const noFile = new FormData();
    noFile.append('displayName', '没有文件');
    assert.equal((await app.request('POST', `${base}/image`, { ...ctx, body: noFile })).status, 400);
    assert.equal((await upload('图标.txt', Buffer.from('hello'), 'text/plain')).status, 400, '仅支持图片');
    assert.equal((await upload('假图片.png', Buffer.from('not a png'), 'image/png')).status, 400, '扩展名是 png 但内容不是 PNG');
    assert.equal((await upload('空.png', Buffer.alloc(0))).status, 400, '空文件');
    const oversize = await upload('超大.png', Buffer.concat([pngBytes(), Buffer.alloc(2 * 1024 * 1024, 1)]));
    assert.equal(oversize.status, 400, '图标不能超过 2MB');
    assert.match(oversize.body.message, /文件大小超过限制/, '超过大小限制要给出提示，而不是服务器异常');
    assert.equal((await upload('无权限.png', pngBytes(), 'image/png', member.token)).status, 403);
    assert.equal((await upload('非成员.png', pngBytes(), 'image/png', outsider.owner.token)).status, 403, '不是本企业成员');

    const uploaded = await upload('充电图标.PNG', pngBytes());
    assert.equal(uploaded.status, 201, JSON.stringify(uploaded.body));
    assert.match(uploaded.body.url, /^\/uploads\//, '本地存储返回站内路径');
    const list = await app.request('GET', `${base}/icons`, ctx);
    assert.equal(list.body.items.length, 1);
    assert.equal(list.body.items[0].name, '充电图标.PNG');
    assert.equal(list.body.items[0].url, uploaded.body.url);
    assert.equal(Number(list.body.items[0].fileSize), pngBytes().length);
    const again = await upload('充电图标.PNG', pngBytes());
    assert.equal(again.status, 201);
    assert.notEqual(again.body.url, uploaded.body.url, '每次上传生成独立的存储键');
    assert.equal((await app.request('GET', `${base}/icons`, ctx)).body.items.length, 2);

    const productUpload = (name, bytes, type = 'image/png', token = owner.token) => {
      const data = new FormData();
      data.append('file', new Blob([bytes], { type }), name);
      return app.request('POST', `${base}/product-image`, { token, companyId, body: data });
    };
    assert.equal((await productUpload('产品图.txt', Buffer.from('x'), 'text/plain')).status, 400);
    assert.equal((await productUpload('假图.jpg', Buffer.from('nope'), 'image/jpeg')).status, 400);
    assert.equal((await productUpload('无权限.png', pngBytes(), 'image/png', member.token)).status, 403);
    const photo = await productUpload('产品照片.jpg', Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(16, 1)]), 'image/jpeg');
    assert.equal(photo.status, 201, JSON.stringify(photo.body));
    assert.match(photo.body.url, /^\/uploads\//);
    assert.equal((await app.request('GET', `${base}/icons`, ctx)).body.items.length, 2, '产品图片不进入图标库');
  });

  await t.test('工作台看板', async () => {
    const data = await app.request('GET', '/api/dashboard', ctx);
    assert.equal(data.status, 200, JSON.stringify(data.body));
    // 新企业自带 1 个预置示例产品，再加上本文件创建的 3 个：数量以数据库为准核对
    const expectedProducts = Number((await app.sql('SELECT COUNT(*) AS total FROM products WHERE company_id=? AND deleted_at IS NULL', [companyId]))[0].total);
    const expectedTraces = Number((await app.sql('SELECT COUNT(*) AS total FROM traces WHERE company_id=?', [companyId]))[0].total);
    assert.equal(Number(data.body.products.total), expectedProducts);
    assert.equal(Number(data.body.products.published), expectedProducts);
    assert.equal(Number(data.body.products.pending), 0);
    assert.equal(Number(data.body.traces.total), expectedTraces, '每个产品自带型号二维码');
    assert.equal(Number(data.body.traces.views), 0);
    assert.equal(Number(data.body.todayViews), 0);
    assert.equal(Number(data.body.expiringReports), 0, '没有设置有效期的报告');
    assert.equal(data.body.recent.length, Math.min(5, expectedProducts), '看板最近 5 条，非分页');
    assert.equal(data.body.recent.some((item) => Number(item.id) === Number(withDocId)), true);
    const companyProductIds = (await app.sql('SELECT id FROM products WHERE company_id=? AND deleted_at IS NULL', [companyId])).map((row) => Number(row.id));
    assert.ok(data.body.recent.every((item) => companyProductIds.includes(Number(item.id))), '只包含本企业的产品');
    assert.equal((await app.request('GET', '/api/dashboard', { token: member.token, companyId })).status, 200);
    assert.equal((await app.request('GET', '/api/dashboard', { token: outsider.owner.token, companyId })).status, 403, '不是本企业成员');
  });
});
