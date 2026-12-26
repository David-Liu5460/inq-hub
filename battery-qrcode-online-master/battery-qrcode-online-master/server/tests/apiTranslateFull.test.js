/**
 * 列表「主动翻译」全量重翻：用本地假翻译引擎走真实链路（接口 → 后台队列 → 引擎调用 → 落库 → 公开快照）。
 * 覆盖：已有译文照样重翻、英文人工译文保留、没译出的字段保留旧译文、附件中文文件名翻译成英文展示名、
 * 展示名同步进公开快照、没有可翻译内容时的提示。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { BACKGROUND_TRANSLATE_TARGETS } from '../../shared/autoTranslate.js';
import { createProduct, setupApi } from './helpers/apiServer.js';

const pdfBytes = () => Buffer.concat([Buffer.from('%PDF-1.4\n%âãÏÓ\n'), Buffer.alloc(64, 0x20)]);
const delay = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** 假引擎：把每段连续中文替换成「EN+字数」，其余字符原样保留。 */
const fakeTranslate = (text) => String(text).replace(/[\u3400-\u9fff]+/g, (run) => `EN${run.length}`);

test('列表主动翻译：全量重翻并翻译附件文件名', async (t) => {
  const calls = [];
  const engine = http.createServer((req, res) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      const params = new URLSearchParams(body);
      calls.push({ target: params.get('TargetLanguage'), format: params.get('FormatType'), text: params.get('SourceText') });
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ Code: 200, Data: { Translated: fakeTranslate(params.get('SourceText')) } }));
    });
  });
  await new Promise((resolve) => { engine.listen(0, '127.0.0.1', resolve); });
  t.after(() => { engine.closeAllConnections?.(); engine.close(); });

  // 测试服务默认清空翻译引擎配置（不访问外网）；这里显式指向上面启动的本机假引擎
  const app = await setupApi(t, { translateEndpoint: `http://127.0.0.1:${engine.address().port}` });
  if (!app) return;
  const { companyId, owner, member } = await app.createWorkspace();
  const ctx = { token: owner.token, companyId };
  const detail = async (productId) => (await app.request('GET', `/api/products/${productId}`, ctx)).body;
  const waitForTranslation = async (productId) => {
    for (let round = 0; round < 200; round += 1) {
      const data = await detail(productId);
      if (!['pending', 'running'].includes(data.translationStatus)) return data;
      await delay(250);
    }
    throw new Error('后台翻译未在规定时间内结束');
  };

  const product = await createProduct(app, { ...ctx, productName: '全量重翻测试电芯', model: `FULL-${Date.now()}`, batchNo: 'B-FULL-01' });
  const productId = product.id;
  // 新建产品自带一次「只补英文」的后台任务：等它结束，再布置「已有部分译文」的现场
  let data = await waitForTranslation(productId);
  assert.equal(data.translationStatus, 'done', JSON.stringify(data));
  assert.equal(data.translations?.en?.productName, 'EN8', '新建后的后台任务补齐英文');

  await t.test('已有译文的产品：其余语言全部重翻，英文人工译文保留', async () => {
    await app.sql('UPDATE products SET translations=? WHERE id=?', [JSON.stringify({
      en: { productName: 'Manual Cell Name' },
      de: { productName: 'OLD-DE' },
      fr: { productName: 'OLD-FR' },
    }), productId]);
    const before = calls.length;
    const started = await app.request('POST', `/api/products/${productId}/translate`, { ...ctx, body: {} });
    assert.equal(started.status, 200, JSON.stringify(started.body));
    assert.equal(started.body.queued, true);
    assert.match(started.body.message, /重新翻译其余 24 种语言/);
    assert.doesNotMatch(started.body.message, /需重新发布/, '刚发布且没有未发布修改的产品，译文自动同步进公开页');

    data = await waitForTranslation(productId);
    assert.ok(data.translationStatus === 'done', `全量重翻失败：${data.translationError}`);
    assert.equal(data.translationTotal, BACKGROUND_TRANSLATE_TARGETS.length);
    const translations = data.translations;
    for (const code of BACKGROUND_TRANSLATE_TARGETS) {
      assert.equal(translations[code]?.productName, 'EN8', `${code} 的产品名按当前中文重新翻译`);
    }
    assert.notEqual(translations.de.productName, 'OLD-DE', '德文已有译文照样被重新翻译的结果覆盖');
    assert.notEqual(translations.fr.productName, 'OLD-FR', '法文已有译文照样被重新翻译的结果覆盖');
    assert.equal(translations.en.productName, 'Manual Cell Name', '英文人工译文保留');
    // 同一段中文翻成同一语言会命中跨产品翻译缓存，这里不再按引擎调用次数断言；
    // 「已有译文被新结果覆盖」本身已经证明没有因为「已有译文」而跳过
    assert.equal(calls.slice(before).some((call) => call.text === 'Manual Cell Name'), false, '英文人工译文不会被送去重翻');
  });

  await t.test('附件的中文文件名翻译成英文展示名，并同步进公开页快照', async () => {
    const form = new FormData();
    form.append('displayName', 'UN38.3 运输鉴定报告.pdf');
    form.append('downloadable', 'true');
    form.append('file', new Blob([pdfBytes()], { type: 'application/pdf' }), 'UN38.3 运输鉴定报告.pdf');
    const uploaded = await app.request('POST', `/api/products/${productId}/attachments`, { ...ctx, body: form });
    assert.equal(uploaded.status, 201, JSON.stringify(uploaded.body));
    // 上传后产品有未发布修改：重新发布，让附件进入公开快照
    const published = await app.request('POST', `/api/products/${productId}/publish`, { ...ctx, body: { description: '加入认证文件' } });
    assert.equal(published.status, 200, JSON.stringify(published.body));
    const [beforeRow] = await app.sql('SELECT review_status,display_name_en FROM products p JOIN attachments a ON a.product_id=p.id WHERE p.id=?', [productId]);
    assert.equal(beforeRow.review_status, 'approved');
    assert.equal(beforeRow.display_name_en, null, '上传时没有填英文展示名');

    const started = await app.request('POST', `/api/products/${productId}/translate`, { ...ctx, body: {} });
    assert.equal(started.status, 200);
    data = await waitForTranslation(productId);
    assert.ok(data.translationStatus === 'done', `后台补英文失败：${data.translationError}`);

    const attachments = (await app.request('GET', `/api/products/${productId}/attachments`, ctx)).body;
    assert.equal(attachments[0].displayNameEn, 'UN38.3 EN6.pdf', '文件扩展名原样保留，中文名译成英文');
    const [row] = await app.sql('SELECT review_status,published_payload FROM products WHERE id=?', [productId]);
    assert.equal(row.review_status, 'approved', '机器生成的展示名不算人工修改，不需要重新发布');
    const payload = JSON.parse(row.published_payload);
    assert.equal(payload.attachments[0].displayNameEn, 'UN38.3 EN6.pdf', '公开快照里的文件名同步更新');
    // 公开页英文环境下发翻译后的文件名
    const [trace] = await app.sql('SELECT token FROM traces WHERE product_id=? AND deleted_at IS NULL LIMIT 1', [productId]);
    const page = await app.request('GET', `/api/public/trace/${trace.token}`);
    assert.equal(page.status, 200, JSON.stringify(page.body));
    assert.equal(page.body.attachments[0].displayNameEn, 'UN38.3 EN6.pdf');
  });

  await t.test('纯英文命名的附件不重复翻译；再次点击仍然全量重翻', async () => {
    const again = await app.request('POST', `/api/products/${productId}/translate`, { ...ctx, body: {} });
    assert.equal(again.status, 200, JSON.stringify(again.body));
    data = await waitForTranslation(productId);
    assert.ok(data.translationStatus === 'done', `全量重翻失败：${data.translationError}`);
    const attachments = (await app.request('GET', `/api/products/${productId}/attachments`, ctx)).body;
    assert.equal(attachments[0].displayNameEn, 'UN38.3 EN6.pdf', '文件名已不含中文：保持原样，不会越翻越乱');
    for (const code of BACKGROUND_TRANSLATE_TARGETS) {
      assert.equal(data.translations[code]?.productName, 'EN8', `${code} 的产品字段照样重翻`);
    }
  });

  await t.test('没有任何可翻译内容时给出提示；没有编辑权限的成员不能触发', async () => {
    const empty = await createProduct(app, { ...ctx, productName: '待清空', model: `EMPTY-${Date.now()}` });
    await waitForTranslation(empty.id);
    await app.sql("UPDATE products SET product_name='' WHERE id=?", [empty.id]);
    const refused = await app.request('POST', `/api/products/${empty.id}/translate`, { ...ctx, body: {} });
    assert.equal(refused.status, 400, JSON.stringify(refused.body));
    assert.match(refused.body.message, /暂无可翻译的中文内容/);
    const denied = await app.request('POST', `/api/products/${empty.id}/translate`, { token: member.token, companyId, body: {} });
    assert.equal(denied.status, 403, '没有编辑权限的成员不能触发');
  });

  await t.test('翻译全部子产品：各子产品按自己的内容全量重翻，主产品不受影响', async () => {
    // 新建一个主产品作为「主产品」，名下添加两个子产品；子产品的译文是添加当时复制的，之后各自独立
    const parent = await createProduct(app, { ...ctx, productName: '整族翻译测试电池组', model: `FAM-${Date.now()}`, batchNo: 'BFAM01' });
    const parentId = parent.id;
    const first = await app.request('POST', `/api/products/${parentId}/children`, { ...ctx, body: { internalName: '客户甲' } });
    const second = await app.request('POST', `/api/products/${parentId}/children`, { ...ctx, body: { internalName: '客户乙' } });
    assert.equal(first.status, 201, JSON.stringify(first.body));
    assert.equal(second.status, 201, JSON.stringify(second.body));
    const childIds = [first.body.id, second.body.id];
    // 第三个子产品没有任何中文内容：翻译全部时被跳过，不占用队列
    const blank = await app.request('POST', `/api/products/${parentId}/children`, { ...ctx, body: { internalName: '空白子产品' } });
    const blankId = blank.body.id;
    for (const id of [parentId, ...childIds, blankId]) await waitForTranslation(id);
    await app.sql("UPDATE products SET product_name='' WHERE id=?", [blankId]);
    // 给一个子产品留一份过期的译文：全量重翻后应被新结果覆盖
    await app.sql('UPDATE products SET translations=? WHERE id=?', [JSON.stringify({ en: { productName: 'Manual Child Name' }, de: { productName: 'STALE-DE' } }), childIds[0]]);
    const parentBefore = (await detail(parentId)).translations;

    // 展开面板接口给每个子产品带上了「语言翻译」列需要的状态
    const family = await app.request('GET', `/api/products/${parentId}/family`, ctx);
    const [childRow] = family.body.children;
    assert.equal(typeof childRow.translationStatus, 'string');
    assert.ok(Array.isArray(childRow.translatedLanguages), '已翻译语言列表');
    assert.equal(childRow.translatedLanguages.includes('de'), true, '过期译文也算已有译文的语言');
    assert.equal(typeof childRow.incompleteLanguages, 'number');

    // 权限与边界
    assert.equal((await app.request('POST', `/api/products/${parentId}/children/translate`, { token: member.token, companyId, body: {} })).status, 403, '没有编辑权限的成员不能触发');
    assert.equal((await app.request('POST', '/api/products/99999999/children/translate', { ...ctx, body: {} })).status, 404);
    const lonely = await createProduct(app, { ...ctx, productName: '没有子产品', model: `LONELY-${Date.now()}` });
    const noChild = await app.request('POST', `/api/products/${lonely.id}/children/translate`, { ...ctx, body: {} });
    assert.equal(noChild.status, 400, JSON.stringify(noChild.body));
    assert.match(noChild.body.message, /暂无子产品/);

    const started = await app.request('POST', `/api/products/${parentId}/children/translate`, { ...ctx, body: {} });
    assert.equal(started.status, 200, JSON.stringify(started.body));
    assert.equal(started.body.queued, 2);
    assert.equal(started.body.skipped, 1);
    assert.equal(started.body.total, 3);
    assert.match(started.body.message, /已为 2 个子产品加入后台翻译队列/);
    assert.match(started.body.message, /1 个暂无可翻译内容的子产品已跳过/);
    assert.match(started.body.message, /自动更新公开页/, '子产品刚创建、没有未发布修改');

    for (const id of childIds) {
      const child = await waitForTranslation(id);
      assert.ok(child.translationStatus === 'done', `子产品全量重翻失败：${child.translationError}`);
      assert.equal(child.translationTotal, BACKGROUND_TRANSLATE_TARGETS.length);
      for (const code of BACKGROUND_TRANSLATE_TARGETS) {
        assert.equal(child.translations[code]?.productName, fakeTranslate('整族翻译测试电池组'), `${code} 的产品名按子产品自己的中文重新翻译`);
      }
    }
    // 英文只补空缺：第一个子产品的人工英文译文保留；第二个子产品没有人工英文，仍是添加时补齐的英文
    assert.equal((await detail(childIds[0])).translations.en.productName, 'Manual Child Name', '英文人工译文保留');
    const childAfter = (await detail(childIds[0])).translations;
    assert.notEqual(childAfter.de.productName, 'STALE-DE', '过期的译文被重新翻译的结果覆盖');
    // 主产品与空白子产品都不在本次范围内：翻译状态没有变化
    assert.deepEqual((await detail(parentId)).translations, parentBefore);
    assert.notEqual((await detail(blankId)).translationStatus, 'running');
    // 名下子产品全都没有可翻译内容时给出提示，不排队
    await app.request('POST', `/api/products/${lonely.id}/children`, { ...ctx, body: { internalName: '空白子产品' } });
    const blankChild = (await app.request('GET', `/api/products/${lonely.id}/family`, ctx)).body.children[0];
    await waitForTranslation(blankChild.id);
    await app.sql("UPDATE products SET product_name='' WHERE id=?", [blankChild.id]);
    const allSkipped = await app.request('POST', `/api/products/${lonely.id}/children/translate`, { ...ctx, body: {} });
    assert.equal(allSkipped.status, 400, JSON.stringify(allSkipped.body));
    assert.match(allSkipped.body.message, /子产品暂无可翻译的中文内容/);
  });
});
