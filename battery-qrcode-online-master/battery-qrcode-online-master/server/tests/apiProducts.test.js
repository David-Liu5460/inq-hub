/**
 * 产品模块接口：列表与筛选、编辑与并发冲突、修订历史、发布 / 下架 / 回退公开版本、复制、子产品、
 * Excel 导入、翻译入口的参数校验、附件全流程，以及订阅到期后的只读限制。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { createProduct, setupApi } from './helpers/apiServer.js';

const stamp = () => Date.now() + Math.floor(Math.random() * 1000);
const pdfBytes = () => Buffer.concat([Buffer.from('%PDF-1.4\n%âãÏÓ\n'), Buffer.alloc(64, 0x20)]);

test('产品模块接口', async (t) => {
  const app = await setupApi(t);
  if (!app) return;
  const { companyId, owner, admin, member } = await app.createWorkspace();
  const ctx = { token: owner.token, companyId };
  const stamp0 = stamp();
  const product = await createProduct(app, { ...ctx, productName: '产品测试电池', model: `PD-${stamp0}`, batchNo: 'B-PD-01', customerOrderNo: 'PO-PD-01' });
  const productId = product.id;

  await t.test('产品列表：主列表只有顶层产品，支持关键字、状态、父产品筛选与分页', async () => {
    const list = await app.request('GET', `/api/products?keyword=${encodeURIComponent(`PD-${stamp0}`)}`, ctx);
    assert.equal(list.status, 200);
    assert.equal(list.body.total, 1);
    const row = list.body.items[0];
    assert.equal(Number(row.id), Number(productId));
    assert.equal(row.childCount, 0);
    assert.equal(row.traceCount, 1, '自动发布的型号码');
    assert.equal(row.hasPublishedVersion, true);
    assert.equal(row.status, 'published');
    assert.equal(row.publishedPayload, undefined, '列表不下发整份公开快照');

    assert.equal((await app.request('GET', '/api/products?statuses=deleted', ctx)).body.total, 0);
    assert.ok((await app.request('GET', `/api/products?statuses=published,pending&page=1&pageSize=1`, ctx)).body.items.length >= 1);
    assert.equal((await app.request('GET', '/api/products?parentId=abc', ctx)).status, 400);
    assert.equal((await app.request('GET', '/api/products/abc', ctx)).status, 400, '产品编号必须是正整数');
  });

  await t.test('二维码用的产品选项与新建页预览基座', async () => {
    const options = await app.request('GET', '/api/products/options', ctx);
    assert.equal(options.status, 200);
    const hit = options.body.find((item) => Number(item.id) === Number(productId));
    assert.match(hit.displayName, new RegExp(`PD-${stamp0}`));
    const base = await app.request('GET', '/api/products/preview', ctx);
    assert.equal(base.status, 200, JSON.stringify(base.body));
    const preview = await app.request('GET', `/api/products/preview?productId=${productId}`, ctx);
    assert.equal(preview.status, 200);
    assert.equal((await app.request('GET', '/api/products/preview?productId=abc', ctx)).status, 400);
  });

  let copiedId;
  await t.test('复制产品：必须换型号，副本是草稿', async () => {
    assert.equal((await app.request('POST', `/api/products/${productId}/copy`, { ...ctx, body: { productName: '副本' } })).status, 400);
    const sameModel = await app.request('POST', `/api/products/${productId}/copy`, { ...ctx, body: { model: `pd-${stamp0}` } });
    assert.equal(sameModel.status, 409, '同型号（忽略大小写）不能复制成主产品');
    assert.ok(sameModel.body.details.duplicateModel.productId);
    const copied = await app.request('POST', `/api/products/${productId}/copy`, { ...ctx, body: { model: `PD-COPY-${stamp()}`, productName: '产品测试电池 副本' } });
    assert.equal(copied.status, 201, JSON.stringify(copied.body));
    copiedId = copied.body.id;
    const detail = await app.request('GET', `/api/products/${copiedId}`, ctx);
    assert.equal(detail.body.status, 'draft', '副本不自动发布');
    assert.equal(detail.body.batchNo, 'B-PD-01', '其它内容随复制带过去');
  });

  let attachedChildId;
  await t.test('子产品：添加、候选列表、把已有主产品转为子产品', async () => {
    const child = await app.request('POST', `/api/products/${productId}/children`, { ...ctx, body: { internalName: '客户 B' } });
    assert.equal(child.status, 201, JSON.stringify(child.body));
    assert.equal((await app.request('POST', `/api/products/${child.body.id}/children`, { ...ctx, body: { internalName: '孙子' } })).status, 400, '子产品下不能再加子产品');

    const standalone = await createProduct(app, { ...ctx, productName: '待关联产品', model: `PD-FREE-${stamp()}` });
    const candidates = await app.request('GET', `/api/products/${productId}/children/candidates`, ctx);
    assert.equal(candidates.status, 200);
    assert.ok(candidates.body.items.some((item) => Number(item.id) === Number(standalone.id)), '其它顶层产品可被关联');
    assert.ok(!candidates.body.items.some((item) => Number(item.id) === Number(productId)), '自己不在候选里');

    const attached = await app.request('POST', `/api/products/${productId}/children/attach`, { ...ctx, body: { productIds: [standalone.id] } });
    assert.equal(attached.status, 200, JSON.stringify(attached.body));
    assert.equal(attached.body.directCount, 1);
    attachedChildId = standalone.id;
    assert.equal((await app.request('GET', '/api/products', ctx)).body.items.some((item) => Number(item.id) === Number(standalone.id)), false, '转为子产品后不再出现在主列表');
    assert.equal((await app.request('GET', `/api/products?parentId=${productId}`, ctx)).body.items.some((item) => Number(item.id) === Number(standalone.id)), true);
    const family = await app.request('GET', `/api/products/${productId}/family`, ctx);
    assert.equal(family.body.children.length, 2);
    assert.equal((await app.request('GET', '/api/products/99999999/family', ctx)).status, 404);
    assert.equal((await app.request('POST', `/api/products/${productId}/children/attach`, { ...ctx, body: { productIds: [] } })).status, 400);
  });

  await t.test('编辑产品：保存后标记有未发布修改；版本号不一致时拒绝并返回远端内容', async () => {
    const detail = await app.request('GET', `/api/products/${productId}`, ctx);
    const lockVersion = detail.body.lockVersion;
    const stale = await app.request('PUT', `/api/products/${productId}`, { ...ctx, body: { productName: '产品测试电池', model: `PD-${stamp0}`, lockVersion: lockVersion - 1 || 999 } });
    assert.equal(stale.status, 409);
    assert.equal(stale.body.details.conflict, true);
    assert.equal(stale.body.details.latest.lockVersion, lockVersion);
    assert.ok(Array.isArray(stale.body.details.changedFields));

    const saved = await app.request('PUT', `/api/products/${productId}`, { ...ctx, body: { productName: '产品测试电池（已修改）', model: `PD-${stamp0}`, lockVersion } });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.lockVersion, lockVersion + 1);
    assert.ok(saved.body.changedFields.includes('productName'));
    assert.match(saved.body.message, /重新发布/);
    const list = await app.request('GET', `/api/products?keyword=PD-${stamp0}`, ctx);
    assert.equal(list.body.items[0].reviewStatus, 'unreviewed', '已发布产品被修改后标记为未审核');

    assert.equal((await app.request('PUT', `/api/products/${productId}`, { token: member.token, companyId, body: { productName: 'x', model: 'y' } })).status, 403);
    assert.equal((await app.request('PUT', `/api/products/${productId}`, { ...ctx, body: { productName: '', model: '' } })).status, 400);
    assert.equal((await app.request('PUT', '/api/products/99999999', { ...ctx, body: { productName: 'x', model: 'y' } })).status, 404);
  });

  await t.test('修订历史：最多保留 20 个版本，标出当前版本；回退后新版本记录来源版本', async () => {
    const first = await app.request('GET', `/api/products/${productId}/revisions`, ctx);
    assert.equal(first.status, 200);
    assert.equal(first.body.maxCount, 20);
    assert.ok(first.body.items.length >= 1);
    assert.equal(first.body.items[0].source, 'save');
    assert.equal(first.body.items[0].isCurrent, true, '最新一条快照是当前版本');
    assert.equal(first.body.items[0].restoredFromVersion, null);
    const countBefore = first.body.items.length;
    const lockBefore = first.body.currentVersionNo;

    // 回退到当前版本：内容一致，不写入、不递增版本号
    const noop = await app.request('POST', `/api/products/${productId}/revisions/${first.body.items[0].id}/restore`, { ...ctx, body: {} });
    assert.equal(noop.status, 200, JSON.stringify(noop.body));
    assert.equal(noop.body.unchanged, true);
    assert.equal(noop.body.lockVersion, lockBefore);
    assert.equal((await app.request('GET', `/api/products/${productId}/revisions`, ctx)).body.items.length, countBefore, '无变化时不新增版本');

    // 再保存一次，形成「上一个版本 → 当前版本」
    const savedAgain = await app.request('PUT', `/api/products/${productId}`, { ...ctx, body: { productName: '产品测试电池（第二次修改）', model: `PD-${stamp0}`, lockVersion: lockBefore } });
    assert.equal(savedAgain.status, 200, JSON.stringify(savedAgain.body));
    const two = await app.request('GET', `/api/products/${productId}/revisions`, ctx);
    assert.equal(two.body.items.length, countBefore + 1);
    const current = two.body.items[0];
    const previous = two.body.items[1];
    assert.equal(current.isCurrent, true);
    assert.equal(current.versionNo, savedAgain.body.lockVersion);
    assert.equal(previous.isCurrent, false);

    // 回退到上一个版本：当前变为新版本，并记录内容回退自哪个版本
    const restored = await app.request('POST', `/api/products/${productId}/revisions/${previous.id}/restore`, { ...ctx, body: {} });
    assert.equal(restored.status, 200, JSON.stringify(restored.body));
    assert.match(restored.body.message, new RegExp(`回退到版本 ${previous.versionNo} 的内容，当前为版本 ${restored.body.lockVersion}`));
    const detail = await app.request('GET', `/api/products/${productId}`, ctx);
    assert.equal(detail.body.productName, '产品测试电池（已修改）', '回滚到上一次保存的内容');
    assert.equal(detail.body.lockVersion, restored.body.lockVersion);
    const after = await app.request('GET', `/api/products/${productId}/revisions`, ctx);
    assert.equal(after.body.items[0].source, 'restore');
    assert.equal(after.body.items[0].isCurrent, true, '回退产生的新版本是当前版本');
    assert.equal(after.body.items[0].restoredFromVersion, previous.versionNo, '记录来源版本号');
    assert.equal(after.body.items[0].versionNo, restored.body.lockVersion);
    assert.equal(after.body.items[1].id, current.id, '回退前的内容保留为上一个版本，可再次回退');
    assert.equal((await app.request('POST', `/api/products/${productId}/revisions/99999999/restore`, { ...ctx, body: {} })).status, 404);

    // 连续保存超过上限：只保留最近 20 个版本，最旧的被淘汰
    const put = async (name) => {
      const latest = (await app.request('GET', `/api/products/${productId}`, ctx)).body.lockVersion;
      const res = await app.request('PUT', `/api/products/${productId}`, { ...ctx, body: { productName: name, model: `PD-${stamp0}`, lockVersion: latest } });
      assert.equal(res.status, 200, JSON.stringify(res.body));
    };
    for (let i = 1; i <= 22; i += 1) await put(`版本上限测试 ${i}`);
    const capped = await app.request('GET', `/api/products/${productId}/revisions`, ctx);
    assert.equal(capped.body.items.length, 20, '只保留最近 20 个版本');
    assert.ok(capped.body.items.every((item, index, all) => index === 0 || all[index - 1].versionNo > item.versionNo), '按版本号从新到旧排列');
    await put('产品测试电池（已修改）');
  });

  let traceId;
  await t.test('发布：生成新版本，重复发布被拒绝，下架后公开版本关闭', async () => {
    const published = await app.request('POST', `/api/products/${productId}/publish`, { ...ctx, body: { description: '接口测试发布' } });
    assert.equal(published.status, 200, JSON.stringify(published.body));
    assert.equal(Number(published.body.versionNo), 2, '第二版');
    const again = await app.request('POST', `/api/products/${productId}/publish`, { ...ctx, body: {} });
    assert.equal(again.status, 400, '没有未发布修改时不能再发布');
    const versions = await app.request('GET', `/api/products/${productId}/versions`, ctx);
    assert.equal(versions.status, 200);
    assert.equal(Number(versions.body.currentVersionNo), 2);
    assert.ok(versions.body.items.length >= 1);
    assert.equal((await app.request('GET', `/api/products/${productId}/versions`, { token: member.token, companyId })).status, 403);

    const rolled = await app.request('POST', `/api/products/${productId}/rollback`, { ...ctx, body: { versionNo: 1 } });
    assert.equal(rolled.status, 200, JSON.stringify(rolled.body));
    assert.equal(Number((await app.request('GET', `/api/products/${productId}/versions`, ctx)).body.currentVersionNo), 1);
    assert.equal((await app.request('POST', `/api/products/${productId}/rollback`, { ...ctx, body: { versionNo: 2 } })).status, 400, '不能回退到当前版本之后的版本');
    assert.equal((await app.request('POST', `/api/products/${productId}/rollback`, { ...ctx, body: { versionNo: 99 } })).status, 400);

    const unpublished = await app.request('POST', `/api/products/${productId}/unpublish`, { ...ctx, body: {} });
    assert.equal(unpublished.status, 200);
    assert.equal((await app.request('POST', `/api/products/${productId}/unpublish`, { ...ctx, body: {} })).status, 400, '没有公开版本时不能下架');
    assert.equal((await app.request('POST', '/api/products/99999999/unpublish', { ...ctx, body: {} })).status, 400);
  });

  await t.test('批量发布：草稿被发布、已是最新版的被跳过、不存在的报 404', async () => {
    assert.equal((await app.request('POST', '/api/products/publish-batch', { ...ctx, body: { productIds: [] } })).status, 400);
    assert.equal((await app.request('POST', '/api/products/publish-batch', { ...ctx, body: { productIds: Array.from({ length: 101 }, (_, i) => i + 1) } })).status, 400);
    assert.equal((await app.request('POST', '/api/products/publish-batch', { ...ctx, body: { productIds: [copiedId, 99999999] } })).status, 404);
    const result = await app.request('POST', '/api/products/publish-batch', { ...ctx, body: { productIds: [productId, copiedId] } });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.equal(result.body.published.length, 2, '下架的产品与草稿副本都被发布');
    const again = await app.request('POST', '/api/products/publish-batch', { ...ctx, body: { productIds: [productId, copiedId] } });
    assert.equal(again.body.skipped.length, 2, '已发布且无修改的跳过');
    assert.equal((await app.request('POST', '/api/products/publish-batch', { token: member.token, companyId, body: { productIds: [copiedId] } })).status, 403);
  });

  await t.test('回收站：删除主产品连同子产品，恢复主产品时子产品一并回来', async () => {
    const temp = await createProduct(app, { ...ctx, productName: '待删除产品', model: `PD-DEL-${stamp()}` });
    const child = await app.request('POST', `/api/products/${temp.id}/children`, { ...ctx, body: { internalName: '待删除子产品' } });
    assert.equal((await app.request('DELETE', `/api/products/${temp.id}`, { token: member.token, companyId })).status, 403);
    const removed = await app.request('DELETE', `/api/products/${temp.id}`, { ...ctx, body: {} });
    assert.equal(removed.status, 200);
    assert.equal((await app.request('GET', `/api/products/${temp.id}`, ctx)).status, 404);
    assert.equal((await app.request('DELETE', `/api/products/${temp.id}`, { ...ctx, body: {} })).status, 404);
    assert.equal((await app.request('POST', `/api/products/${child.body.id}/restore`, { ...ctx, body: {} })).status, 400, '主产品还在回收站时不能单独恢复子产品');
    assert.ok((await app.request('GET', '/api/products?statuses=deleted', ctx)).body.items.some((item) => Number(item.id) === Number(temp.id)));
    const restored = await app.request('POST', `/api/products/${temp.id}/restore`, { token: admin.token, companyId, body: {} });
    assert.equal(restored.status, 200);
    assert.equal((await app.request('GET', `/api/products/${child.body.id}`, ctx)).status, 200, '子产品随主产品一起恢复');

    // 单独删除子产品，再单独恢复
    assert.equal((await app.request('DELETE', `/api/products/${child.body.id}`, { ...ctx, body: {} })).status, 200);
    assert.equal((await app.request('GET', `/api/products/${child.body.id}`, ctx)).status, 404);
    assert.equal((await app.request('POST', `/api/products/${child.body.id}/restore`, { ...ctx, body: {} })).status, 200);
    assert.equal((await app.request('POST', '/api/products/99999999/restore', { ...ctx, body: {} })).status, 404);
  });

  await t.test('Excel 导入：必须选模板，重复型号整单拒绝，正常数据导入为草稿', async () => {
    const template = await app.request('POST', '/api/templates', { ...ctx, body: { name: `导入模板-${stamp()}`, payload: { productName: 'x', model: 'x', chemistry: '磷酸铁锂', category: '储能电池' } } });
    const templateId = template.body.id;
    const file = await app.request('GET', '/api/products/import/template', ctx);
    assert.equal(file.status, 200);
    assert.match(file.headers.get('content-type'), /spreadsheetml/);

    const form = (rows) => {
      const workbook = new ExcelJS.Workbook();
      return workbook.xlsx.load(file.buffer).then(async (book) => {
        const sheet = book.getWorksheet('产品信息');
        const columns = {};
        sheet.getRow(1).eachCell((cell, column) => { columns[String(cell.value)] = column; });
        rows.forEach((row, index) => {
          sheet.getRow(index + 2).getCell(columns['产品名称*']).value = row[0];
          sheet.getRow(index + 2).getCell(columns['型号*']).value = row[1];
          sheet.getRow(index + 2).getCell(columns['批次号']).value = row[2];
        });
        const data = new FormData();
        data.append('templateId', String(templateId));
        data.append('file', new Blob([await book.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'products.xlsx');
        return data;
      });
    };

    assert.equal((await app.request('POST', '/api/products/import', { ...ctx, body: { templateId } })).status, 400, '没有文件');
    const noTemplate = new FormData();
    noTemplate.append('file', new Blob([file.buffer]), 'products.xlsx');
    assert.equal((await app.request('POST', '/api/products/import', { ...ctx, body: noTemplate })).status, 400, '没有选模板');
    const wrongTemplate = new FormData();
    wrongTemplate.append('templateId', '99999999');
    wrongTemplate.append('file', new Blob([file.buffer]), 'products.xlsx');
    assert.equal((await app.request('POST', '/api/products/import', { ...ctx, body: wrongTemplate })).status, 404);

    const modelA = `PD-IMP-A-${stamp()}`;
    const repeatedInFile = await app.request('POST', '/api/products/import', { ...ctx, body: await form([['甲', modelA, 'B1'], ['乙', modelA, 'B2']]) });
    assert.equal(repeatedInFile.status, 400, '文件内型号重复');
    assert.ok(repeatedInFile.body.details.some((line) => /Excel 中型号/.test(line)), JSON.stringify(repeatedInFile.body));

    const imported = await app.request('POST', '/api/products/import', { ...ctx, body: await form([['甲', modelA, 'B1'], ['乙', `PD-IMP-B-${stamp()}`, 'B2']]) });
    assert.equal(imported.status, 201, JSON.stringify(imported.body));
    assert.equal(imported.body.count, 2);
    const duplicated = await app.request('POST', '/api/products/import', { ...ctx, body: await form([['丁', modelA, 'B4']]) });
    assert.equal(duplicated.status, 400, '型号与已有主产品重复');
    assert.ok(duplicated.body.details.some((line) => /已存在主产品/.test(line)));
    assert.equal((await app.request('POST', '/api/products/import', { token: member.token, companyId, body: await form([['戊', `PD-IMP-${stamp()}`, 'B5']]) })).status, 403);
  });

  await t.test('翻译入口：参数校验；未配置翻译服务时给出明确提示', async () => {
    const plan = await app.request('POST', '/api/products/translate', { ...ctx, body: { fields: { productName: '产品测试电池' }, targetLanguages: ['en'], existing: {} } });
    assert.equal(plan.status, 202, JSON.stringify(plan.body));
    const task = await app.request('GET', `/api/products/translate/${plan.body.taskId}`, ctx);
    assert.equal(task.status, 200);
    assert.ok(['queued', 'running', 'done', 'failed'].includes(task.body.status), JSON.stringify(task.body));
    assert.equal((await app.request('GET', '/api/products/translate/not-exists', ctx)).status, 404);
    assert.equal((await app.request('POST', '/api/products/translate', { ...ctx, body: { fields: {}, targetLanguages: ['en'] } })).status, 400);

    assert.equal((await app.request('POST', '/api/products/translate-text', { ...ctx, body: { texts: [], targetLanguage: 'en' } })).status, 400);
    assert.equal((await app.request('POST', '/api/products/translate-text', { ...ctx, body: { texts: ['中文'], targetLanguage: 'xx' } })).status, 400);
    const same = await app.request('POST', '/api/products/translate-text', { ...ctx, body: { texts: ['中文'], targetLanguage: 'zh' } });
    assert.deepEqual(same.body.translations, ['中文'], '目标就是中文时原样返回');
    const untranslated = await app.request('POST', '/api/products/translate-text', { ...ctx, body: { texts: ['中文'], targetLanguage: 'en' } });
    assert.equal(untranslated.status, 503, '测试环境没有配置翻译服务');

    const fill = await app.request('POST', `/api/products/${productId}/translate`, { ...ctx, body: {} });
    assert.equal(fill.status, 200, JSON.stringify(fill.body));
    assert.equal((await app.request('POST', `/api/products/${productId}/translate`, { token: member.token, companyId, body: {} })).status, 403);
  });

  await t.test('批量纠错翻译：仅 SVIP 企业的管理员可用', async () => {
    // 套餐限制先于参数校验：试用企业即使参数不对，返回的也是「不可用」
    assert.equal((await app.request('POST', '/api/products/repair-translations', { ...ctx, body: { productIds: [] } })).status, 403, '试用企业不可用');
    await app.sql("UPDATE companies SET plan_code='lifetime_free' WHERE id=?", [companyId]);
    assert.equal((await app.request('POST', '/api/products/repair-translations', { ...ctx, body: { productIds: [] } })).status, 400);
    assert.equal((await app.request('POST', '/api/products/repair-translations', { token: member.token, companyId, body: { productIds: [productId] } })).status, 403, '普通成员不可用');
    assert.equal((await app.request('POST', '/api/products/repair-translations', { ...ctx, body: { productIds: [99999999] } })).status, 404);
    const repaired = await app.request('POST', '/api/products/repair-translations', { token: admin.token, companyId, body: { productIds: [productId] } });
    assert.equal(repaired.status, 202, JSON.stringify(repaired.body));
  });

  let attachmentId;
  let docAttachmentId;
  await t.test('附件：上传、列表、改信息、有效期提醒、英文展示名', async () => {
    const upload = (body, name = '检测报告.pdf', content = pdfBytes(), type = 'application/pdf') => {
      const data = new FormData();
      Object.entries(body).forEach(([key, value]) => data.append(key, String(value)));
      data.append('file', new Blob([content], { type }), name);
      return app.request('POST', `/api/products/${productId}/attachments`, { ...ctx, body: data });
    };
    const noFile = new FormData();
    noFile.append('displayName', '没有文件');
    assert.equal((await app.request('POST', `/api/products/${productId}/attachments`, { ...ctx, body: noFile })).status, 400, '没有文件');
    const notPdf = new FormData();
    notPdf.append('file', new Blob([Buffer.from('hello')], { type: 'text/plain' }), '报告.pdf');
    assert.equal((await app.request('POST', `/api/products/${productId}/attachments`, { ...ctx, body: notPdf })).status, 400, '扩展名是 pdf 但内容不是 PDF');
    assert.equal((await app.request('POST', '/api/products/99999999/attachments', { ...ctx, body: await (async () => { const f = new FormData(); f.append('file', new Blob([pdfBytes()]), 'a.pdf'); return f; })() })).status, 404);

    const uploaded = await upload({ displayName: '运输鉴定报告', reportNo: 'RPT-001', validUntil: '2020-01-01', downloadable: 'true', reportType: 'report' });
    assert.equal(uploaded.status, 201, JSON.stringify(uploaded.body));
    attachmentId = uploaded.body.id;
    const doc = await upload({ reportType: 'doc', displayName: '符合性声明' });
    assert.equal(doc.status, 201, JSON.stringify(doc.body));
    docAttachmentId = doc.body.id;

    const list = await app.request('GET', `/api/products/${productId}/attachments`, ctx);
    assert.equal(list.status, 200);
    assert.equal(list.body.length, 2);
    assert.equal(Number(list.body.find((item) => Number(item.id) === Number(attachmentId)).downloadable), 1);
    const uploadedRow = list.body.find((item) => Number(item.id) === Number(attachmentId));
    assert.match(uploadedRow.viewUrl, /^\/api\/public\/preview\/attachments\/\d+\/view\?pid=\d+&exp=\d+&sig=/, '预览地址走同源代理并带签名');
    assert.equal((await app.request('GET', '/api/products/99999999/attachments', ctx)).status, 404);

    const expiring = await app.request('GET', '/api/products/attachments-expiring?days=36500', ctx);
    assert.equal(expiring.status, 200);
    const hit = expiring.body.items.find((item) => Number(item.id) === Number(attachmentId));
    assert.equal(hit.expired, true);
    assert.equal(hit.daysLeft < 0, true);
    assert.equal(expiring.body.days, 365, '天数上限 365');

    const updated = await app.request('PUT', `/api/products/${productId}/attachments/${attachmentId}`, { ...ctx, body: { displayName: '运输鉴定报告（新）', reportNo: 'RPT-002', validUntil: '2099-12-31', downloadable: false } });
    assert.equal(updated.status, 200, JSON.stringify(updated.body));
    const after = (await app.request('GET', `/api/products/${productId}/attachments`, ctx)).body.find((item) => Number(item.id) === Number(attachmentId));
    assert.equal(after.displayName, '运输鉴定报告（新）');
    assert.equal(Number(after.downloadable), 0);
    assert.equal((await app.request('PUT', `/api/products/${productId}/attachments/${attachmentId}`, { ...ctx, body: { reportType: 'doc' } })).status, 400, '检测报告不能改成符合性声明');
    assert.equal((await app.request('PUT', `/api/products/${productId}/attachments/99999999`, { ...ctx, body: { displayName: 'x' } })).status, 404);

    const names = await app.request('PUT', `/api/products/${productId}/attachments/display-names`, { ...ctx, body: { items: [{ id: attachmentId, displayNameEn: 'Transport Report' }] } });
    assert.equal(names.status, 200);
    assert.equal((await app.request('PUT', `/api/products/${productId}/attachments/display-names`, { ...ctx, body: { items: [] } })).status, 400);
    assert.equal((await app.request('PUT', `/api/products/${productId}/attachments/display-names`, { ...ctx, body: { items: [{ id: 99999999, displayNameEn: 'x' }] } })).status, 404);
  });

  await t.test('附件单独分享与回收站', async () => {
    const before = await app.request('GET', `/api/products/${productId}/attachments/${attachmentId}/share`, ctx);
    assert.equal(before.status, 200);
    assert.equal(before.body.shareEnabled, false);
    assert.equal(before.body.sharePath, null);
    const enabled = await app.request('PUT', `/api/products/${productId}/attachments/${attachmentId}/share`, { ...ctx, body: { enabled: true } });
    assert.equal(enabled.status, 200, JSON.stringify(enabled.body));
    assert.match(enabled.body.sharePath, /^\/share\//);
    assert.ok(enabled.body.shareToken, '开启时返回分享令牌');
    const afterEnabled = await app.request('GET', `/api/products/${productId}/attachments/${attachmentId}/share`, ctx);
    assert.equal(afterEnabled.body.shareEnabled, true);
    assert.equal(afterEnabled.body.sharePath, enabled.body.sharePath);
    const disabled = await app.request('PUT', `/api/products/${productId}/attachments/${attachmentId}/share`, { ...ctx, body: { enabled: false } });
    assert.equal(disabled.body.sharePath, null, '关闭后分享链接失效');
    assert.equal((await app.request('GET', `/api/products/${productId}/attachments/${attachmentId}/share`, ctx)).body.shareEnabled, false);
    assert.equal((await app.request('PUT', `/api/products/${productId}/attachments/${attachmentId}/share`, { token: member.token, companyId, body: { enabled: true } })).status, 403);
    assert.equal((await app.request('PUT', `/api/products/${productId}/attachments/99999999/share`, { ...ctx, body: { enabled: true } })).status, 404);

    const removed = await app.request('DELETE', `/api/products/${productId}/attachments/${attachmentId}`, { ...ctx, body: {} });
    assert.equal(removed.status, 200);
    assert.equal((await app.request('GET', `/api/products/${productId}/attachments`, ctx)).body.some((item) => Number(item.id) === Number(attachmentId)), false);
    assert.ok((await app.request('GET', `/api/products/${productId}/attachments?statuses=deleted`, ctx)).body.some((item) => Number(item.id) === Number(attachmentId)));
    assert.equal((await app.request('POST', `/api/products/${productId}/attachments/${attachmentId}/restore`, { ...ctx, body: {} })).status, 200);
    assert.equal((await app.request('POST', `/api/products/${productId}/attachments/${attachmentId}/restore`, { ...ctx, body: {} })).status, 404);

    // 回收站恢复不能绕过数量上限：符合性声明最多 2 份，占满后再恢复已删除的那份应被拒绝
    assert.equal((await app.request('DELETE', `/api/products/${productId}/attachments/${docAttachmentId}`, { ...ctx, body: {} })).status, 200);
    const uploadDoc = (name) => {
      const data = new FormData();
      data.append('reportType', 'doc');
      data.append('displayName', name);
      data.append('file', new Blob([pdfBytes()], { type: 'application/pdf' }), `${name}.pdf`);
      return app.request('POST', `/api/products/${productId}/attachments`, { ...ctx, body: data });
    };
    const extraDocIds = [];
    for (let i = 1; i <= 2; i += 1) {
      const extra = await uploadDoc(`补充声明${i}`);
      assert.equal(extra.status, 201, JSON.stringify(extra.body));
      extraDocIds.push(extra.body.id);
    }
    const blocked = await app.request('POST', `/api/products/${productId}/attachments/${docAttachmentId}/restore`, { ...ctx, body: {} });
    assert.equal(blocked.status, 409, JSON.stringify(blocked.body));
    assert.equal((await app.request('GET', `/api/products/${productId}/attachments?statuses=deleted`, ctx)).body.some((item) => Number(item.id) === Number(docAttachmentId)), true, '恢复被拒绝后仍在回收站');
    assert.equal((await app.request('POST', `/api/products/${productId}/attachments/batch-delete`, { ...ctx, body: { ids: extraDocIds } })).body.count, 2);
    assert.equal((await app.request('POST', `/api/products/${productId}/attachments/${docAttachmentId}/restore`, { ...ctx, body: {} })).status, 200, '腾出名额后可以恢复');

    assert.equal((await app.request('POST', `/api/products/${productId}/attachments/batch-delete`, { ...ctx, body: { ids: [] } })).status, 400);
    const batch = await app.request('POST', `/api/products/${productId}/attachments/batch-delete`, { ...ctx, body: { ids: [attachmentId, docAttachmentId, 99999999] } });
    assert.equal(batch.status, 200, JSON.stringify(batch.body));
    assert.equal((await app.sql('SELECT COUNT(*) AS n FROM attachments WHERE product_id=? AND deleted_at IS NULL', [productId]))[0].n, 0);
  });

  await t.test('批量导出：权限、参数校验、超过原先生成上限的二维码也全部导出', async () => {
    assert.equal((await app.request('GET', '/api/products/export', ctx)).status, 400, '没有勾选产品');
    assert.equal((await app.request('GET', `/api/products/export?ids=${productId}`, { token: member.token, companyId })).status, 403);
    assert.equal((await app.request('GET', '/api/products/export?ids=99999999', ctx)).status, 404);

    // 给子产品签 12 张批次码（早先每个产品只导出前 10 张），连同子产品一起导出应全部出现在明细里
    const values = Array.from({ length: 12 }, (_, index) => `B-MANY-${index + 1}`);
    await app.request('POST', '/api/traces/batch', { ...ctx, body: { entries: [{ productId: attachedChildId, type: 'batch', traceValues: values }] } });
    const exported = await app.request('GET', `/api/products/export?ids=${productId}`, ctx);
    assert.equal(exported.status, 200);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(exported.buffer);
    const detail = workbook.getWorksheet('二维码明细');
    const rows = detail.getRows(2, detail.rowCount - 1).map((row) => row.getCell(3).value);
    values.forEach((value) => assert.ok(rows.includes(value), `${value} 应在明细里`));
    assert.equal(detail.getImages().length, rows.length, '每一行都有自己的二维码图片');
  });

  await t.test('订阅到期：产品内容只读，查看不受影响', async () => {
    const expired = await app.createWorkspace({ planExpiresAt: '2020-01-01 00:00:00' });
    const expiredCtx = { token: expired.owner.token, companyId: expired.companyId };
    const list = await app.request('GET', '/api/products', expiredCtx);
    assert.equal(list.status, 200, '到期后仍可登录查看');
    const created = await app.request('POST', '/api/products', { ...expiredCtx, body: { productName: '到期后新建', model: `EXP-${stamp()}` } });
    assert.equal(created.status, 403);
    assert.match(created.body.message, /免费试用已到期/);
    assert.equal((await app.request('PUT', `/api/companies/${expired.companyId}`, { ...expiredCtx, body: { name: '改名' } })).status, 200, '企业资料不属于产品内容，到期后仍可修改');
  });
});
