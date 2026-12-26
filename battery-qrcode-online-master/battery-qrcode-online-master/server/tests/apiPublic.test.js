/**
 * 公开侧接口（不需要登录）：公开追溯档案、短链接、企业编码查询、号段验真、企业目录、信息总览标签、
 * 官网咨询与示例线索、公开附件预览 / 下载 / 单独分享、公开声明文件。
 * 重点验证：未发布 / 不存在 / 试用到期（未开通会员）一律不给内容；对外只下发白名单字段（不泄露对象存储地址、内部字段）；
 * 「仅在线预览」的附件在任何入口都不能下载；审计与访问量按预期落库。
 * 注意：这些接口按 IP 限流，每个用例的调用次数都在限额内。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createProduct, insertUser, issueTrace, loginUser, setupApi, uniqueEmail } from './helpers/apiServer.js';

const pdfBytes = () => Buffer.concat([Buffer.from('%PDF-1.4\n%âãÏÓ\n'), Buffer.alloc(48, 0x20)]);
const SIGNATURE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

test('公开侧接口', async (t) => {
  const app = await setupApi(t);
  if (!app) return;
  const { companyId, owner, admin, member } = await app.createWorkspace();
  const ctx = { token: owner.token, companyId };
  const product = await createProduct(app, { ...ctx, productName: '公开页电池', model: 'PUB-2000', batchNo: 'BPUB01', chemistry: 'LFP' });
  const token = (await app.sql('SELECT token FROM traces WHERE product_id=? ORDER BY id LIMIT 1', [product.id]))[0].token;
  const get = (path) => app.request('GET', `/api/public${path}`);
  const post = (path, body, headers) => app.request('POST', `/api/public${path}`, { body, headers });
  const viewsOf = async (traceToken) => Number((await app.sql('SELECT total_views FROM traces WHERE token=?', [traceToken]))[0].total_views);

  await t.test('公开档案：内容、语言、访问量、访问门禁', async () => {
    const data = await get(`/trace/${token}`);
    assert.equal(data.status, 200, JSON.stringify(data.body));
    assert.equal(data.body.product.model, 'PUB-2000');
    assert.equal(data.body.product.productName, '公开页电池');
    assert.equal(data.body.company.name.length > 0, true);
    assert.equal(data.body.trace.token, token);
    assert.equal(data.body.trace.type, 'model');
    assert.equal(Array.isArray(data.body.attachments), true);
    assert.equal(typeof data.body.consultationEnabled, 'boolean');
    assert.equal('storageKey' in data.body.product || 'storage_key' in data.body.product, false);
    assert.equal((await get('/trace/not-a-token')).status, 404);
    assert.equal((await viewsOf(token)), 1, '每次读取公开档案记一次访问');

    const ja = await get(`/trace/${token}?lang=ja`);
    assert.equal(ja.status, 200);
    assert.equal(ja.body.product.model, 'PUB-2000', 'URL 指定的语言随首屏下发（未配置翻译时没有译文，但请求本身正常）');
    assert.equal((await viewsOf(token)), 2);

    const visit = await post(`/trace/${token}/visit`, {});
    assert.equal(visit.status, 204);
    assert.equal((await viewsOf(token)), 3, '页面加载后的补报同样计入');
    const daily = await app.sql('SELECT views FROM trace_visit_daily v JOIN traces t ON t.id=v.trace_id WHERE t.token=?', [token]);
    assert.equal(Number(daily[0].views), 3);
    assert.equal((await post('/trace/not-a-token/visit', {})).status, 404);

    const en = await get(`/trace/${token}/translations/en`);
    assert.equal(en.status, 200);
    assert.equal(en.body.code, 'en');
    assert.equal((await get(`/trace/${token}/translations/xx`)).status, 404, '不支持的语言');

    // 访问门禁：已发布过的产品回到草稿（后台编辑中）不影响线上，公开页仍按上一次发布的快照提供；
    // 下架（清空公开版本）后 404；重新发布后恢复；会员到期不影响公开访问；企业封禁后视同不存在
    await app.sql("UPDATE products SET status='draft' WHERE id=?", [product.id]);
    assert.equal((await get(`/trace/${token}`)).status, 200, '编辑中的草稿不影响已公开版本');
    const takenDown = await app.request('POST', `/api/products/${product.id}/unpublish`, { ...ctx, body: {} });
    assert.equal(takenDown.status, 200, JSON.stringify(takenDown.body));
    assert.equal((await get(`/trace/${token}`)).status, 404, '已下架的产品不对外提供档案');
    assert.equal((await get(`/trace/${token}/passport`)).status, 404);
    assert.equal((await get(`/trace/${token}/attachments/1/view`)).status, 404);
    const republished = await app.request('POST', `/api/products/${product.id}/publish`, { ...ctx, body: {} });
    assert.equal(republished.status, 200, JSON.stringify(republished.body));
    assert.equal((await get(`/trace/${token}`)).status, 200);
    // 试用到期（没有开通过会员）：公开档案暂停访问；开通会员后，即使会员也已到期，公开档案继续可访问
    const [trialPlan] = await app.sql('SELECT plan_code FROM companies WHERE id=?', [companyId]);
    assert.equal(trialPlan.plan_code, 'trial');
    await app.sql("UPDATE companies SET plan_expires_at=DATE_SUB(NOW(),INTERVAL 400 DAY) WHERE id=?", [companyId]);
    const trialExpired = await get(`/trace/${token}`);
    assert.equal(trialExpired.status, 403, '试用到期后已发布的公开档案暂停访问');
    assert.equal(trialExpired.body.details?.code, 'SUBSCRIPTION_EXPIRED');
    assert.equal((await get(`/trace/${token}/passport`)).status, 403);
    await app.sql("UPDATE companies SET plan_code='yearly' WHERE id=?", [companyId]);
    assert.equal((await get(`/trace/${token}`)).status, 200, '开通过会员的企业，会员到期后已发布的公开档案继续可访问');
    assert.equal((await get(`/trace/${token}/passport`)).status, 200);
    await app.sql("UPDATE companies SET plan_expires_at=DATE_ADD(NOW(),INTERVAL 10 DAY) WHERE id=?", [companyId]);
    assert.equal((await get(`/trace/${token}`)).status, 200);
    await app.sql("UPDATE companies SET plan_code='trial' WHERE id=?", [companyId]);
    await app.sql("UPDATE companies SET status='banned' WHERE id=?", [companyId]);
    assert.equal((await get(`/trace/${token}`)).status, 404, '被封禁的企业对外视同不存在');
    await app.sql("UPDATE companies SET status='active',plan_expires_at=DATE_ADD(NOW(),INTERVAL 7 DAY) WHERE id=?", [companyId]);
  });

  await t.test('合规字段包视图：只下发公开字段', async () => {
    const passport = await get(`/trace/${token}/passport`);
    assert.equal(passport.status, 200, JSON.stringify(passport.body));
    assert.equal(passport.body.fields.model, 'PUB-2000');
    assert.equal('batchNo' in passport.body.fields, false, '非公开字段不下发');
    assert.equal(typeof passport.body.coverage, 'object');
    assert.equal(Array.isArray(passport.body.verifications), true);
    assert.equal('recycledTargets' in passport.body, true);
    assert.equal((await get('/trace/not-a-token/passport')).status, 404);
  });

  await t.test('短链接数据', async () => {
    const created = await issueTrace(app, { ...ctx, productId: product.id, traceValue: 'B-SHORT-01' });
    const traceId = created.body.id;
    const path = `/short-link/${companyId}/${product.id}/${traceId}`;
    assert.equal((await get(path)).status, 404, '未开启短链接时视为不存在');
    const enabled = await app.request('PUT', `/api/traces/${traceId}/short-link`, { ...ctx, body: { enabled: true } });
    assert.equal(enabled.status, 200, JSON.stringify(enabled.body));
    const data = await get(path);
    assert.equal(data.status, 200);
    assert.equal(data.body.trace.token, created.body.token);
    assert.equal(data.body.trace.shortLink.url, `https://trace.example.test/t/${companyId}/${product.id}/${traceId}`);
    assert.equal(data.body.product.id, Number(product.id));
    assert.equal((await viewsOf(created.body.token)), 1, '访问量记在它指向的普通二维码上');
    assert.equal((await get(`/short-link/${companyId}/${product.id}/99999999`)).status, 404);
    assert.equal((await get(`/short-link/99999999/${product.id}/${traceId}`)).status, 404);
    assert.equal((await get(`/short-link/${companyId}/99999999/${traceId}`)).status, 404, '产品与二维码不匹配');
    await app.request('PUT', `/api/traces/${traceId}/short-link`, { ...ctx, body: { enabled: false } });
    assert.equal((await get(path)).status, 404, '关闭后立即失效');
  });

  await t.test('企业编码查询：白名单字段与审计留痕', async () => {
    await app.sql("UPDATE companies SET national_code='CN99001',credit_code='91440300MAPUB0001',phone='0755-12345678' WHERE id=?", [companyId]);
    const lookup = (body) => post('/enterprise/lookup', body);
    assert.equal((await lookup({ type: 'other', value: 'CN99001' })).status, 400);
    assert.equal((await lookup({ type: 'national', value: '' })).status, 400);
    assert.equal((await lookup({ type: 'national', value: 'x'.repeat(101) })).status, 400);
    const miss = await lookup({ type: 'national', value: 'CN00000' });
    assert.equal(miss.status, 404);
    assert.match(miss.body.message, /未查询到/);
    const hit = await lookup({ type: 'NATIONAL', value: ' cn99001 ' });
    assert.equal(hit.status, 200, JSON.stringify(hit.body));
    assert.equal(hit.body.type, 'national');
    assert.equal(hit.body.company.name.length > 0, true);
    assert.equal(hit.body.company.phone, '0755-12345678', '公开电话对外可见');
    assert.equal('email' in hit.body.company, false, '企业邮箱不在公开白名单内');
    assert.equal('created_by' in hit.body.company, false);
    assert.equal('plan_code' in hit.body.company, false, '套餐等内部字段不下发');
    assert.equal('show_bank_account' in hit.body.company, false);
    const byCredit = await lookup({ type: 'credit', value: '91440300mapub0001' });
    assert.equal(byCredit.status, 200, '统一社会信用代码不区分大小写');
    // 审计只记录通过参数校验的查询：未命中与命中都记录，且只存哈希
    const logs = await app.sql('SELECT lookup_type,lookup_value_hash,hit,company_id FROM enterprise_lookup_logs ORDER BY id');
    assert.equal(logs.length, 3, '未命中与命中都记录，参数不合法的不记录');
    assert.equal(logs[1].hit, 1);
    assert.equal(Number(logs[1].company_id), Number(companyId));
    assert.equal(logs[1].lookup_type, 'national');
    assert.equal(logs[2].lookup_type, 'credit');
    assert.equal(logs[0].hit, 0);
    assert.equal(logs[0].company_id, null);
    assert.notEqual(logs[1].lookup_value_hash, 'CN99001', '只存哈希，不存查询原文');
    assert.equal(logs[1].lookup_value_hash.length, 64);
  });

  await t.test('号段验真：只给结论，不下发区间', async () => {
    const range = await app.request('POST', '/api/serial-ranges', { ...ctx, body: { productId: product.id, batteryType: 'LI', batchNo: 'BPUB01', prefix: 'A', startNo: '1', endNo: '100' } });
    assert.equal(range.status, 201, JSON.stringify(range.body));
    const verify = (code) => post('/verify/serial', { code });
    assert.equal((await verify('LI-CN99001-BPUB01')).status, 400, '缺少流水号');
    assert.equal((await verify('XX-CN99001-BPUB01-A1')).status, 400, '电池类型不合法');
    assert.equal((await verify('LI-CN00000-BPUB01-A1')).status, 404, '企业编码不存在');
    const inside = await verify('LI-CN99001-BPUB01-A000050');
    assert.equal(inside.status, 200, JSON.stringify(inside.body));
    assert.equal(inside.body.matched, true);
    assert.match(inside.body.message, /有效号段内/);
    assert.deepEqual(Object.keys(inside.body).sort(), ['matched', 'message'], '命中也不下发区间边界');
    const lower = await verify(' li-cn99001-bpub01-a50 ');
    assert.equal(lower.body.matched, true, '编码不区分大小写，前导零不影响数值化');
    assert.equal((await verify('LI-CN99001-BPUB01-A000150')).body.matched, false, '超出区间');
    assert.equal((await verify('LI-CN99001-BPUB01-B000050')).body.matched, false, '前缀不同不算命中');
    assert.equal((await verify('LI-CN99001-BPUB02-A000050')).body.matched, false, '批次不同');
    await app.sql("UPDATE companies SET plan_expires_at=DATE_SUB(NOW(),INTERVAL 400 DAY) WHERE id=?", [companyId]);
    assert.equal((await verify('LI-CN99001-BPUB01-A000050')).status, 403, '试用到期后暂停号段验真');
    await app.sql("UPDATE companies SET plan_code='yearly' WHERE id=?", [companyId]);
    assert.equal((await verify('LI-CN99001-BPUB01-A000050')).body.matched, true, '会员到期不影响号段验真');
    await app.sql("UPDATE companies SET plan_code='trial' WHERE id=?", [companyId]);
    await app.sql("UPDATE companies SET plan_expires_at=DATE_ADD(NOW(),INTERVAL 7 DAY) WHERE id=?", [companyId]);
    await app.request('PUT', `/api/serial-ranges/${range.body.id}/void`, { ...ctx, body: {} });
    assert.equal((await verify('LI-CN99001-BPUB01-A000050')).body.matched, false, '作废的号段不再命中');
  });

  await t.test('企业目录：只列主动公开且状态正常的企业', async () => {
    const second = await app.createWorkspace();
    const setListed = (cid, tokenValue, listed) => app.request('PUT', `/api/companies/${cid}/directory`, { token: tokenValue, body: { directoryListed: listed } });
    await app.sql('UPDATE companies SET brand=?,website=? WHERE id=?', ['公开品牌', 'https://brand.example.com', companyId]);
    assert.equal((await setListed(companyId, owner.token, true)).status, 200);
    await new Promise((resolve) => setTimeout(resolve, 1100));
    assert.equal((await setListed(second.companyId, second.owner.token, true)).status, 200);
    const third = await app.createWorkspace();

    const listed = await get('/directory');
    assert.equal(listed.status, 200);
    assert.equal(listed.body.sort, 'listedAt');
    const ids = listed.body.items.map((item) => Number(item.id));
    assert.equal(ids.length, 2);
    assert.equal(ids.includes(Number(third.companyId)), false, '未开启目录的企业不出现');
    assert.equal(ids[0], Number(second.companyId), '默认按公开时间倒序');
    assert.equal(Number(listed.body.total), 2);
    const mine = listed.body.items.find((item) => Number(item.id) === Number(companyId));
    assert.equal(mine.brand, '公开品牌');
    assert.equal(typeof mine.productCount, 'number');
    assert.match(mine.listedAt, /^\d{4}-\d{2}-\d{2}$/);
    for (const key of ['email', 'phone', 'credit_code', 'plan_code', 'created_by', 'lead_recipient_id', 'bankAccount']) {
      assert.equal(key in mine, false, `目录不下发 ${key}`);
    }
    const byName = await get('/directory?sort=name');
    assert.equal(byName.body.sort, 'name');
    assert.equal(byName.body.items.length, 2);
    const names = byName.body.items.map((item) => item.name);
    assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN')), '按名称排序');
    assert.equal((await get('/directory?sort=popular')).body.sort, 'listedAt', '未知排序方式回落');

    await app.sql("UPDATE companies SET status='banned' WHERE id=?", [second.companyId]);
    assert.equal((await get('/directory')).body.items.length, 1, '被封禁的企业退出目录');
    await app.sql("UPDATE companies SET status='active',plan_expires_at=DATE_SUB(NOW(),INTERVAL 400 DAY) WHERE id=?", [second.companyId]);
    assert.equal((await get('/directory')).body.items.length, 1, '试用到期的企业退出公开目录');
    await app.sql("UPDATE companies SET plan_code='three_year' WHERE id=?", [second.companyId]);
    assert.equal((await get('/directory')).body.items.length, 2, '开通过会员的企业到期后仍在公开目录中');
    await app.sql("UPDATE companies SET plan_expires_at=DATE_ADD(NOW(),INTERVAL 7 DAY) WHERE id=?", [second.companyId]);
    await setListed(second.companyId, second.owner.token, false);
    assert.equal((await get('/directory')).body.items.length, 1, '关闭后立即退出');
  });

  await t.test('信息总览标签：产品选定版式后下发，按这张二维码所属的产品取版式', async () => {
    const trace = await issueTrace(app, { ...ctx, productId: product.id, traceValue: 'B-LBL-01' });
    assert.equal((await get(`/trace/${trace.body.token}/label`)).status, 404, '产品还没有选择要展示的标签版式');
    const elements = [
      { id: 'qr1', type: 'qrcode', x: 10, y: 10, width: 80, height: 80, qrMode: 'trace', traceType: 'batch' },
      { id: 't1', type: 'text', x: 100, y: 20, width: 120, text: '{产品型号} {批次号}', fontSize: 12 },
    ];
    const shown = await app.request('POST', '/api/labels', { ...ctx, body: { name: '总览标签', widthMm: 50.5, heightMm: 30, elements } });
    assert.equal(shown.status, 201, JSON.stringify(shown.body));
    // 产品编辑页打开「在信息总览展示标签」并选择版式：保存后立即生效，不需要重新发布
    const choose = (labelTemplateId) => app.request('PUT', `/api/products/${product.id}`, { ...ctx, body: { productName: '公开页电池', model: 'PUB-2000', labelTemplateId } });
    const picked = await choose(shown.body.id);
    assert.equal(picked.status, 200, JSON.stringify(picked.body));
    assert.equal((await get(`/trace/${token}`)).body.labelOverview, true, '公开档案提示信息总览里要展示标签');
    // 公开页数据里不带后台设置；后台预览（产品列表、管理员审核）没有表单值，必须在数据顶层拿到要渲染的版式 id
    assert.equal(Boolean((await get(`/trace/${token}`)).body.labelTemplateId), false, '普通页不下发后台的版式设置（只告知是否展示）');
    const companyPreview = await app.request('GET', `/api/products/preview?productId=${product.id}`, { ...ctx });
    assert.equal(companyPreview.status, 200, JSON.stringify(companyPreview.body));
    assert.equal(companyPreview.body.labelOverview, true);
    assert.equal(companyPreview.body.labelTemplateId, shown.body.id, '产品列表的发布效果预览要带出版式 id');
    assert.equal(companyPreview.body.product.labelTemplateId, undefined, '版式 id 不放进产品数据');
    // 管理员审核预览：以超级管理员身份调用
    const root = await insertUser(app, { email: uniqueEmail('root'), name: '审核预览管理员', superuser: true });
    const rootLogin = await loginUser(app, root.email, root.password);
    assert.equal(rootLogin.status, 200, JSON.stringify(rootLogin.body));
    const adminPreview = await app.request('GET', `/api/admin/products/${product.id}/preview`, { token: rootLogin.body.token, companyId });
    assert.equal(adminPreview.status, 200, JSON.stringify(adminPreview.body));
    assert.equal(adminPreview.body.labelTemplateId, shown.body.id, '管理员审核预览同样带出版式 id');
    const label = await get(`/trace/${trace.body.token}/label`);
    assert.equal(label.status, 200, JSON.stringify(label.body));
    assert.equal(label.body.widthMm, 50.5);
    assert.equal(label.body.heightMm, 30);
    assert.equal(label.body.elements.length, 2);
    assert.equal(label.body.values['{产品型号}'], 'PUB-2000');
    assert.equal(label.body.values['{批次号}'], 'B-LBL-01', '批次维度的二维码按它自己的追溯值展示');
    assert.equal(label.body.traceUrlById[1], `https://trace.example.test/trace/${trace.body.token}`);
    assert.equal(label.body.traceIdByType.batch, 1, '按这张二维码的维度提供「产品追溯链接」');
    // 关闭开关（不传版式）后不再展示；请求里不带这个字段时保持原有设置
    assert.equal((await choose(null)).status, 200);
    assert.equal((await get(`/trace/${trace.body.token}/label`)).status, 404, '关闭后不再下发标签');
    assert.equal((await get(`/trace/${token}`)).body.labelOverview, false);
    assert.equal((await choose(shown.body.id)).status, 200);
    const kept = await app.request('PUT', `/api/products/${product.id}`, { ...ctx, body: { productName: '公开页电池', model: 'PUB-2000' } });
    assert.equal(kept.status, 200, JSON.stringify(kept.body));
    assert.equal((await get(`/trace/${trace.body.token}/label`)).status, 200, '不涉及标签的保存不清掉已选的版式');
    assert.equal((await get(`/trace/not-a-token/label`)).status, 404);
    // 版式被删除后：已保存的版式 id 不再有效，公开页与后台预览都不展示标签
    const removed = await app.request('DELETE', `/api/labels/${shown.body.id}`, { ...ctx });
    assert.equal(removed.status, 200, JSON.stringify(removed.body));
    assert.equal((await get(`/trace/${token}`)).body.labelOverview, false);
    const afterRemove = await app.request('GET', `/api/products/preview?productId=${product.id}`, { ...ctx });
    assert.equal(afterRemove.body.labelOverview, false);
    assert.equal(afterRemove.body.labelTemplateId, null);
  });

  let attachmentId;
  let viewOnlyId;
  let otherProductId;
  await t.test('附件：上传并发布后可公开预览 / 下载', async () => {
    const upload = (name, fields = {}, content = pdfBytes()) => {
      const data = new FormData();
      Object.entries(fields).forEach(([key, value]) => data.append(key, String(value)));
      data.append('file', new Blob([content], { type: 'application/pdf' }), name);
      return app.request('POST', `/api/products/${product.id}/attachments`, { ...ctx, body: data });
    };
    const first = await upload('运输鉴定报告.pdf', { displayName: '运输鉴定报告', reportNo: 'UN38.3-01', downloadable: 'true' });
    assert.equal(first.status, 201, JSON.stringify(first.body));
    attachmentId = first.body.id;
    const second = await upload('内部记录.pdf', { displayName: '仅在线预览', downloadable: 'false' });
    assert.equal(second.status, 201);
    viewOnlyId = second.body.id;
    // 附件在发布之后才上传：公开页以发布快照为准，需再发布一次
    assert.equal((await get(`/trace/${token}/attachments/${attachmentId}/view`)).status, 404, '未随版本发布的附件不对外提供');
    const published = await app.request('POST', `/api/products/${product.id}/publish`, { ...ctx, body: {} });
    assert.equal(published.status, 200, JSON.stringify(published.body));

    const data = await get(`/trace/${token}`);
    const publicAttachment = data.body.attachments.find((item) => Number(item.id) === Number(attachmentId));
    assert.equal(publicAttachment.displayName, '运输鉴定报告');
    assert.equal(publicAttachment.viewUrl, `/api/public/trace/${token}/attachments/${attachmentId}/view`);
    assert.equal(publicAttachment.downloadUrl, `/api/public/trace/${token}/attachments/${attachmentId}/download`);
    assert.equal('url' in publicAttachment, false, '对象存储地址不下发');
    const viewOnly = data.body.attachments.find((item) => Number(item.id) === Number(viewOnlyId));
    assert.equal(viewOnly.downloadable, false);
    assert.equal('downloadUrl' in viewOnly, false, '仅在线预览的附件不出现下载入口');

    // viewUrl / downloadUrl 是完整的同源路径（已含 /api/public），公开页直接使用，不再拼前缀
    const view = await app.request('GET', publicAttachment.viewUrl);
    assert.equal(view.status, 200, JSON.stringify(view.body));
    assert.match(view.headers.get('content-type'), /application\/pdf/);
    assert.match(view.headers.get('content-disposition'), /^inline/);
    assert.equal(view.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(view.buffer.equals(pdfBytes()), '文件内容原样下发');
    const download = await app.request('GET', publicAttachment.downloadUrl);
    assert.equal(download.status, 200, JSON.stringify(download.body));
    assert.match(download.headers.get('content-disposition'), /^attachment/);
    assert.ok(download.buffer.equals(pdfBytes()));
    const viewOnlyView = await get(`/trace/${token}/attachments/${viewOnlyId}/view`);
    assert.equal(viewOnlyView.status, 200, JSON.stringify(viewOnlyView.body));
    assert.equal((await get(`/trace/${token}/attachments/${viewOnlyId}/download`)).status, 403, '仅在线预览：手动改地址也不能下载');
    assert.match((await get(`/trace/${token}/attachments/${viewOnlyId}/download`)).body.message, /不提供下载/);
    assert.equal((await get(`/trace/${token}/attachments/99999999/view`)).status, 404);
    assert.equal((await get(`/trace/not-a-token/attachments/${attachmentId}/view`)).status, 404);
    const other = await createProduct(app, { ...ctx, productName: '另一款', model: 'PUB-2001', batchNo: 'BPUB02' });
    otherProductId = other.id;
    const otherToken = (await app.sql('SELECT token FROM traces WHERE product_id=? ORDER BY id LIMIT 1', [other.id]))[0].token;
    assert.equal((await get(`/trace/${otherToken}/attachments/${attachmentId}/view`)).status, 404, '附件不在该产品的发布快照里');
  });

  await t.test('预览链接：签名校验', async () => {
    const list = await app.request('GET', `/api/products/${product.id}/attachments`, ctx);
    const row = list.body.find((item) => Number(item.id) === Number(attachmentId));
    assert.match(row.viewUrl, /^\/api\/public\/preview\/attachments\/\d+\/view\?pid=\d+&exp=\d+&sig=/);
    const view = await app.request('GET', row.viewUrl);
    assert.equal(view.status, 200);
    assert.ok(view.buffer.equals(pdfBytes()));
    assert.equal((await app.request('GET', row.downloadUrl)).status, 200);
    const tampered = row.viewUrl.replace(/sig=[^&]+/, 'sig=deadbeef');
    const rejected = await app.request('GET', tampered);
    assert.equal(rejected.status, 403, '签名不符');
    assert.match(rejected.body.message, /已失效/);
    // 签名绑定了产品与动作：改动任何一项都验签失败，不区分「产品不存在」与「签名不符」，避免被用来探测附件归属
    assert.equal((await app.request('GET', row.viewUrl.replace(/pid=\d+/, 'pid=99999999'))).status, 403, '签名绑定了产品');
    assert.equal((await app.request('GET', row.viewUrl.replace(/exp=\d+/, 'exp=1'))).status, 403, '过期链接');
    const viewOnlyRow = list.body.find((item) => Number(item.id) === Number(viewOnlyId));
    assert.equal('downloadUrl' in viewOnlyRow, false, '仅在线预览的附件不给下载签名');
    assert.equal((await app.request('GET', viewOnlyRow.viewUrl.replace('/view?', '/download?'))).status, 403, '签名绑定了动作：查看签名不能用于下载');
    assert.equal((await app.request('GET', `/api/public/preview/attachments/${attachmentId}/view?pid=abc&exp=1&sig=x`)).status, 404);
  });

  await t.test('公开页单独分享：企业分享密码为凭据', async () => {
    const shareBase = `/products/${product.id}/attachments/${attachmentId}`;
    assert.equal((await get(`${shareBase}/share`)).status, 200, '公开页不需要登录');
    const none = await get(`${shareBase}/share`);
    assert.equal(none.body.passwordRequired, false);
    assert.equal(none.body.passwordMissing, true, '企业没设置分享密码：公开页不允许分享');
    assert.equal(none.body.shareEnabled, false);
    assert.equal(none.body.sharePath, null, '链接要输入密码后才返回');
    const locked = await post(`${shareBase}/share/unlock`, { password: 'whatever' });
    assert.equal(locked.status, 403);
    assert.match(locked.body.message, /尚未设置分享密码/);
    assert.equal((await app.request('PUT', `/api/public${shareBase}/share`, { body: { password: 'whatever', enabled: true } })).status, 403);

    assert.equal((await app.request('PUT', `/api/companies/${companyId}/share-password`, { ...ctx, body: { password: 'share123' } })).status, 200);
    const required = await get(`${shareBase}/share`);
    assert.equal(required.body.passwordRequired, true);
    assert.equal(required.body.passwordMissing, false);
    assert.equal((await post(`${shareBase}/share/unlock`, {})).status, 400, '请输入密码');
    const wrong = await post(`${shareBase}/share/unlock`, { password: 'wrong-pass' });
    assert.equal(wrong.status, 400);
    assert.match(wrong.body.message, /不正确，还可尝试 \d+ 次/);
    const unlocked = await post(`${shareBase}/share/unlock`, { password: 'share123' });
    assert.equal(unlocked.status, 200);
    assert.equal(unlocked.body.shareEnabled, false);
    assert.equal(unlocked.body.sharePath, null, '还没有链接');

    const enabled = await app.request('PUT', `/api/public${shareBase}/share`, { body: { password: 'share123', enabled: true } });
    assert.equal(enabled.status, 200, JSON.stringify(enabled.body));
    const shareToken = enabled.body.shareToken;
    assert.match(shareToken, /^[A-Za-z0-9_-]{24}$/);
    assert.equal(enabled.body.sharePath, `/share/${shareToken}`);
    const again = await app.request('PUT', `/api/public${shareBase}/share`, { body: { password: 'share123', enabled: true } });
    assert.equal(again.body.shareToken, shareToken, '重复开启不换链接');
    assert.equal((await get(`${shareBase}/share`)).body.shareEnabled, true);
    const unlockedAgain = await post(`${shareBase}/share/unlock`, { password: 'share123' });
    assert.equal(unlockedAgain.body.sharePath, `/share/${shareToken}`);

    const info = await get(`/share/${shareToken}`);
    assert.equal(info.status, 200, JSON.stringify(info.body));
    assert.equal(info.body.displayName, '运输鉴定报告');
    assert.equal(info.body.companyName.length > 0, true);
    assert.equal(info.body.viewUrl, `/api/public/share/${shareToken}/view`);
    assert.equal(info.body.downloadUrl, `/api/public/share/${shareToken}/download`);
    assert.equal('storageKey' in info.body, false);
    const view = await get(`/share/${shareToken}/view`);
    assert.equal(view.status, 200);
    assert.ok(view.buffer.equals(pdfBytes()));
    assert.equal((await get(`/share/${shareToken}/download`)).status, 200);
    assert.equal((await get('/share/not-a-share-token')).status, 404, '格式不对的令牌');
    assert.equal((await get(`/share/${'A'.repeat(24)}`)).status, 404, '不存在的令牌');

    const disabled = await app.request('PUT', `/api/public${shareBase}/share`, { body: { password: 'share123', enabled: false } });
    assert.equal(disabled.body.sharePath, null);
    assert.match(disabled.body.message, /已关闭/);
    assert.equal((await get(`/share/${shareToken}`)).status, 404, '关闭后链接立即失效');
    assert.equal((await get(`/share/${shareToken}/view`)).status, 404);
    assert.equal((await get(`/products/${product.id}/attachments/99999999/share`)).status, 404);
    assert.equal((await get(`/products/99999999/attachments/${attachmentId}/share`)).status, 404);
    assert.equal((await get(`/products/abc/attachments/${attachmentId}/share`)).status, 404);
    assert.equal((await post(`/products/${otherProductId}/attachments/${attachmentId}/share/unlock`, { password: 'share123' })).status, 404, '附件不属于该产品');

    // 仅在线预览的附件：分享页有查看没有下载
    const viewOnlyShare = await app.request('PUT', `/api/public/products/${product.id}/attachments/${viewOnlyId}/share`, { body: { password: 'share123', enabled: true } });
    const viewOnlyToken = viewOnlyShare.body.shareToken;
    const viewOnlyInfo = await get(`/share/${viewOnlyToken}`);
    assert.equal('downloadUrl' in viewOnlyInfo.body, false);
    assert.equal((await get(`/share/${viewOnlyToken}/view`)).status, 200);
    assert.equal((await get(`/share/${viewOnlyToken}/download`)).status, 403, '手动改地址也不能下载');
  });

  await t.test('官网咨询、示例线索、产品页咨询', async () => {
    const contact = (body) => post('/contact', body);
    assert.equal((await contact({ contact: '13800000000' })).status, 400, '公司名称必填');
    assert.equal((await contact({ company: '甲公司' })).status, 400, '联系方式必填');
    const honeypot = await contact({ company: '机器人', contact: 'bot@example.com', website: 'http://spam' });
    assert.equal(honeypot.status, 201, '蜜罐字段填写时表面成功');
    assert.equal((await app.sql("SELECT COUNT(*) AS total FROM system_leads WHERE company_name='机器人'"))[0].total, 0, '但不落库');
    const contactOk = await contact({ company: '甲公司', contact: 'buy@example.com', message: '想了解套餐', plan: 'yearly', paymentMethod: 'wechat' });
    assert.equal(contactOk.status, 201, JSON.stringify(contactOk.body));
    assert.ok(contactOk.body.id);
    const contactRow = (await app.sql('SELECT * FROM system_leads WHERE id=?', [contactOk.body.id]))[0];
    assert.equal(contactRow.source, 'contact');
    assert.equal(contactRow.plan_code, 'yearly');
    assert.equal(contactRow.payment_method, 'wechat');
    assert.equal(contactRow.contact, 'buy@example.com');
    assert.ok(contactRow.email_sent_at, '未配置 SMTP 时开发模式视为已发送并记录时间');
    const plain = await contact({ company: '乙公司', contact: '021-12345678', plan: 'vip', paymentMethod: 'bitcoin' });
    assert.equal(plain.status, 201);
    const plainRow = (await app.sql('SELECT plan_code,payment_method FROM system_leads WHERE id=?', [plain.body.id]))[0];
    assert.equal(plainRow.plan_code, 'trial', '未知套餐回落为试用');
    assert.equal(plainRow.payment_method, null, '未知支付方式不记录');

    // 线索类接口（官网咨询 / 示例线索 / 产品页咨询）共用同一个按 IP 的限流器（10 分钟 5 次），在验证之前计数。
    // 这里用独立 IP 把线索与上面的官网咨询分开计数；调用次数按顺序安排：前 5 次进入业务校验，第 6 次被限流
    const leadIp = { 'x-forwarded-for': '203.0.113.10' };
    const demo = (body) => post('/demo/leads', body, leadIp);
    const lead = (body) => post(`/trace/${token}/leads`, body, leadIp);
    assert.equal((await lead({ name: '钱七', email: 'bad' })).status, 400, '邮箱格式不合法');
    // 产品页咨询：发给企业的线索接收账号（未设置时为企业创建人）
    const leadOk = await lead({ name: '钱七', email: 'qian@example.com', phone: '13700000000', companyName: '钱氏', message: '这个型号还有货吗' });
    assert.equal(leadOk.status, 201, JSON.stringify(leadOk.body));
    assert.equal(typeof leadOk.body.emailSent, 'boolean');
    const leadRow = (await app.sql('SELECT * FROM consultation_leads WHERE id=?', [leadOk.body.id]))[0];
    assert.equal(Number(leadRow.company_id), Number(companyId));
    assert.equal(Number(leadRow.product_id), Number(product.id));
    assert.equal(leadRow.recipient_email, owner.email, '默认发给企业创建人');
    await app.request('PUT', `/api/companies/${companyId}/lead-recipient`, { ...ctx, body: { userId: admin.id } });
    const leadTwo = await lead({ name: '孙八', email: 'sun@example.com' });
    assert.equal(leadTwo.status, 201);
    assert.equal((await app.sql('SELECT recipient_email FROM consultation_leads WHERE id=?', [leadTwo.body.id]))[0].recipient_email, admin.email, '改派后发给线索接收账号');
    const ownerLeads = await app.request('GET', `/api/companies/${companyId}/leads`, ctx);
    assert.equal(ownerLeads.body.total, 2);
    assert.equal((await app.request('GET', `/api/companies/${companyId}/leads`, { token: member.token, companyId })).status, 403, '线索仍只有有权限的成员能看');

    assert.equal((await demo({ name: '赵六', email: 'zhao@example.com', phone: '电话号码' })).status, 400, '电话只能是数字、-、+、空格和括号');
    assert.equal((await demo({ email: 'zhao@example.com' })).status, 400, '联系人姓名必填');
    const limited = await demo({ name: '赵六', email: 'zhao@example.com' });
    assert.equal(limited.status, 429, '同一 IP 10 分钟内第 6 次提交被限流');
    assert.match(limited.body.message, /频繁/);
    assert.equal((await app.sql("SELECT COUNT(*) AS total FROM system_leads WHERE source='demo'"))[0].total, 0, '被限流的提交不落库');
    // 换一个 IP 不受影响
    const demoOk = await post('/demo/leads', { name: '赵六', email: 'Zhao@Example.com', phone: '+86 138 0000 0000', companyName: '赵氏电源', message: '想看 Demo' }, { 'x-forwarded-for': '203.0.113.11' });
    assert.equal(demoOk.status, 201, JSON.stringify(demoOk.body));
    assert.equal(demoOk.body.emailSent, true);
    const demoRow = (await app.sql('SELECT * FROM system_leads WHERE id=?', [demoOk.body.id]))[0];
    assert.equal(demoRow.source, 'demo');
    assert.equal(demoRow.contact, 'zhao@example.com', '邮箱统一小写');
    assert.equal(demoRow.contact_name, '赵六');
  });

  await t.test('公开声明文件：随发布快照对外', async () => {
    const signature = await app.request('POST', `/api/companies/${companyId}/doc/signatures`, { ...ctx, body: { name: '张工', title: '质量负责人', signature: SIGNATURE } });
    assert.equal(signature.status, 201, JSON.stringify(signature.body));
    const withDoc = await createProduct(app, { ...ctx, productName: '带声明文件', model: 'PUB-DOC', batchNo: 'BPUB03', docEnabled: true, docSignatureId: signature.body.id });
    const docToken = (await app.sql('SELECT token FROM traces WHERE product_id=? ORDER BY id LIMIT 1', [withDoc.id]))[0].token;
    const noDoc = await get(`/doc/${token}`);
    assert.equal(noDoc.status, 404, `未开启声明文件的产品：${noDoc.status} ${JSON.stringify(noDoc.body).slice(0, 200)}`);
    assert.equal((await get('/doc/not-a-token')).status, 404);
    const doc = await get(`/doc/${docToken}`);
    assert.equal(doc.status, 200, JSON.stringify(doc.body));
    assert.equal(doc.body.docNo, `DC${companyId}-PUB-DOC`);
    assert.equal(doc.body.product.model, 'PUB-DOC');
    assert.equal(doc.body.signature.signerName, '张工');
    assert.equal(doc.body.signature.title, '质量负责人');
    assert.equal(doc.body.signature.image, SIGNATURE);
    assert.equal(doc.body.manufacturer.name.length > 0, true);
    await app.sql("UPDATE products SET status='draft' WHERE id=?", [withDoc.id]);
    assert.equal((await get(`/doc/${docToken}`)).status, 200, '后台编辑中（草稿）不影响已公开的声明文件');
    assert.equal((await app.request('POST', `/api/products/${withDoc.id}/unpublish`, { ...ctx, body: {} })).status, 200);
    assert.equal((await get(`/doc/${docToken}`)).status, 404, '下架后声明文件不可访问');
    assert.equal((await app.request('POST', `/api/products/${withDoc.id}/publish`, { ...ctx, body: {} })).status, 200);
    assert.equal((await get(`/doc/${docToken}`)).status, 200);
    // 开关取产品当前行：后台关闭后不用重新发布，公开入口立即关闭
    await app.sql('UPDATE products SET doc_enabled=0 WHERE id=?', [withDoc.id]);
    assert.equal((await get(`/doc/${docToken}`)).status, 404);
  });
});

