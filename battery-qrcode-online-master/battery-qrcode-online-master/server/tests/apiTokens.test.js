import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allowedTokenScopes, apiTokenRouteDecision, canManageApiTokens, checkTokenRateLimit, decryptApiToken, encryptApiToken, forceDraftOnCreate,
  generateApiToken, hashApiToken, isApiToken, maxTokenScope, TOKEN_RATE_LIMIT, updateApiTokenScope,
  API_TOKEN_EXPIRY_DAYS, API_TOKEN_EXPIRY_LABELS, resumeApiToken, updateApiTokenExpiry,
} from '../src/services/apiTokens.js';
import { matchLogEntry } from '../src/services/remoteLogs.js';
import { PREMIUM_FEATURES } from '../../shared/premium.js';
import {
  buildProductCreateBody, buildProductSaveBody, diffProductFields, MCP_MAX_CHANGES, mcpConnectionInfo, runProductCreates,
  runProductPublish, runProductTranslates, runProductUpdates,
} from '../src/services/mcpServer.js';
import { logEvent } from '../src/services/auditLog.js';

const detail = {
  id: 5, model: 'T11W', productName: 'SOLAR', batchNo: '', cycleLife: '500 次',
  category: '便携式电池 / Portable battery', extinguishingAgents: ['水'], hazardousSubstances: [{ name: '六价铬', result: '在限值内' }],
  lockVersion: 3, templateId: 2, translations: { en: { productName: 'SOLAR' } }, inheritedFields: ['safetyWarnings'],
};

test('访问令牌：生成格式、哈希稳定、只认 bpat_ 前缀的 48 位十六进制', () => {
  const token = generateApiToken();
  assert.match(token, /^bpat_[a-f0-9]{48}$/);
  assert.equal(isApiToken(token), true);
  assert.equal(isApiToken('bpat_abc'), false);
  assert.equal(isApiToken('eyJhbGciOi.x.y'), false);
  assert.equal(hashApiToken(token), hashApiToken(token));
  assert.notEqual(hashApiToken(token), hashApiToken(generateApiToken()));
});

test('访问令牌白名单：只放行产品查询 / 新建 / 修改 / 翻译 / 发布 / 回滚，删除、下架、附件、企业设置一律拒绝', () => {
  assert.equal(apiTokenRouteDecision('GET', '/api/products?keyword=T11W'.split('?')[0], 'read'), null);
  assert.equal(apiTokenRouteDecision('GET', '/api/products/5', 'read'), null);
  assert.equal(apiTokenRouteDecision('GET', '/api/products/5/revisions', 'read'), null);
  assert.equal(apiTokenRouteDecision('GET', '/api/companies', 'read'), null);
  assert.equal(apiTokenRouteDecision('PUT', '/api/products/5', 'write'), null);
  assert.equal(apiTokenRouteDecision('POST', '/api/products/5/revisions/9/restore', 'write'), null);
  assert.equal(apiTokenRouteDecision('POST', '/api/products', 'write'), null);
  assert.equal(apiTokenRouteDecision('POST', '/api/products/5/translate', 'write'), null);
  // MCP 端点本身（只读令牌也能接入，能不能改由各工具判断）
  for (const method of ['POST', 'GET', 'DELETE']) assert.equal(apiTokenRouteDecision(method, '/mcp', 'read'), null);
  // 权限三级递进
  assert.equal(apiTokenRouteDecision('PUT', '/api/products/5', 'read'), 'scope:write');
  assert.equal(apiTokenRouteDecision('POST', '/api/products/5/revisions/9/restore', 'read'), 'scope:write');
  assert.equal(apiTokenRouteDecision('POST', '/api/products', 'read'), 'scope:write');
  assert.equal(apiTokenRouteDecision('POST', '/api/products/5/translate', 'read'), 'scope:write');
  assert.equal(apiTokenRouteDecision('POST', '/api/products/5/publish', 'write'), 'scope:publish');
  assert.equal(apiTokenRouteDecision('POST', '/api/products/publish-batch', 'write'), 'scope:publish');
  assert.equal(apiTokenRouteDecision('POST', '/api/products/5/publish', 'publish'), null);
  assert.equal(apiTokenRouteDecision('POST', '/api/products/publish-batch', 'publish'), null);
  // 发布级令牌包含可修改与只读权限
  assert.equal(apiTokenRouteDecision('PUT', '/api/products/5', 'publish'), null);
  assert.equal(apiTokenRouteDecision('GET', '/api/products/5', 'publish'), null);
  // 不在白名单：删除、下架、回滚发布、复制、导入、附件、成员、令牌管理本身
  for (const [method, path] of [
    ['DELETE', '/api/products/5'], ['POST', '/api/products/5/unpublish'], ['POST', '/api/products/5/rollback'],
    ['POST', '/api/products/5/copy'], ['POST', '/api/products/import'], ['POST', '/api/products/repair-translations'],
    ['POST', '/api/products/5/children'], ['GET', '/api/products/5/attachments'], ['GET', '/api/companies/3/members'],
    ['POST', '/api/companies/3/api-tokens'], ['POST', '/api/products/5/revisions/9'], ['PUT', '/api/products/5/anything'],
  ]) {
    assert.equal(apiTokenRouteDecision(method, path, 'publish'), 'route', `${method} ${path} 应被拒绝`);
  }
});

test('没有发布权限的令牌新建产品时被强制存为草稿；发布级令牌与其它接口不受影响', () => {
  const create = (scope, body = {}) => ({ method: 'POST', originalUrl: '/api/products', body });
  forceDraftOnCreate(create('write'), 'write');
  forceDraftOnCreate(create('read'), 'read');
  for (const scope of ['write', 'read']) {
    const req = create(scope, { productName: 'A', model: 'B' });
    forceDraftOnCreate(req, scope);
    assert.equal(req.body.asDraft, true, scope);
    assert.equal(req.body.model, 'B');
  }
  const publishReq = create('publish', { productName: 'A', model: 'B' });
  forceDraftOnCreate(publishReq, 'publish');
  assert.equal('asDraft' in publishReq.body, false);
  const update = { method: 'PUT', originalUrl: '/api/products/5?x=1', body: {} };
  forceDraftOnCreate(update, 'write');
  assert.equal('asDraft' in update.body, false);
});

test('令牌管理权限与权限上限：管理员默认可管理且可创建最高权限；普通成员按本人产品权限决定令牌上限', () => {
  assert.equal(canManageApiTokens('owner', []), true);
  assert.equal(canManageApiTokens('admin', []), true);
  assert.equal(canManageApiTokens('member', ['api_tokens']), true);
  assert.equal(canManageApiTokens('member', ['edit', 'publish']), false, '仅有产品权限不能管理令牌');

  assert.equal(maxTokenScope('owner', []), 'publish');
  assert.equal(maxTokenScope('admin', []), 'publish');
  assert.equal(maxTokenScope('member', ['api_tokens', 'edit', 'publish']), 'publish');
  assert.equal(maxTokenScope('member', ['api_tokens', 'edit']), 'write');
  assert.equal(maxTokenScope('member', ['api_tokens', 'publish']), 'read', '没有编辑权限时发布权限也用不上');
  assert.equal(maxTokenScope('member', ['api_tokens']), 'read');
  assert.deepEqual(allowedTokenScopes('admin'), ['read', 'write', 'publish']);
  assert.deepEqual(allowedTokenScopes('member', ['api_tokens', 'edit']), ['read', 'write']);
  assert.deepEqual(allowedTokenScopes('member', ['api_tokens']), ['read']);
});

test('已发放令牌可改权限：明文不变即时生效，相同权限不写库，越权/吊销/过期令牌拒绝', async () => {
  const updates = [];
  const executor = (row) => async (sql) => {
    if (sql.startsWith('SELECT')) return row ? [row] : [];
    if (sql.startsWith('UPDATE')) { updates.push(sql); return { affectedRows: 1 }; }
    return [];
  };
  const row = { id: 5, name: 'WorkBuddy', scope: 'read', revoked_at: null, expired: 0 };
  const result = await updateApiTokenScope(5, 1, 2, 'write', executor(row));
  assert.deepEqual(result, { id: 5, name: 'WorkBuddy', previousScope: 'read', scope: 'write', unchanged: false });
  assert.equal(updates.length, 1);
  assert.match(updates[0], /UPDATE api_tokens SET scope=\?/);

  updates.length = 0;
  const same = await updateApiTokenScope(5, 1, 2, 'write', executor({ ...row, scope: 'write' }));
  assert.equal(same.unchanged, true);
  assert.equal(updates.length, 0, '相同权限不应写库');

  await assert.rejects(() => updateApiTokenScope(5, 1, 2, 'admin', executor(row)), /权限无效/);
  await assert.rejects(() => updateApiTokenScope(5, 1, 2, 'write', executor({ ...row, revoked_at: '2026-01-01' })), /已暂停/);
  await assert.rejects(() => updateApiTokenScope(5, 1, 2, 'write', executor({ ...row, expired: 1 })), /已过期/);
  await assert.rejects(() => updateApiTokenScope(5, 1, 2, 'write', executor(null)), /不存在/);
});

test('有效期档位：1 天临时 / 1 周 / 1 个月 / 3 个月 / 1 年 / 永久有效', () => {
  assert.deepEqual(API_TOKEN_EXPIRY_DAYS, [1, 7, 30, 90, 365, 0]);
  assert.equal(API_TOKEN_EXPIRY_LABELS[1], '1 天（临时使用）');
  assert.equal(API_TOKEN_EXPIRY_LABELS[7], '1 周');
  assert.equal(API_TOKEN_EXPIRY_LABELS[30], '1 个月');
  assert.equal(API_TOKEN_EXPIRY_LABELS[90], '3 个月');
  assert.equal(API_TOKEN_EXPIRY_LABELS[365], '1 年');
  assert.equal(API_TOKEN_EXPIRY_LABELS[0], '永久有效');
});

test('修改有效期：从当前时刻重算，永久有效写 NULL，非法档位拒绝', async () => {
  const updates = [];
  const executor = async (sql, params) => {
    if (sql.startsWith('UPDATE')) { updates.push({ sql, params }); return { affectedRows: 1 }; }
    return [{ id: 5 }];
  };
  const result = await updateApiTokenExpiry(5, 1, 2, 7, executor);
  assert.equal(result.expiresInDays, 7);
  assert.ok(result.expiresAt instanceof Date);
  assert.match(updates[0].sql, /SET expires_at=\?/);
  const forever = await updateApiTokenExpiry(5, 1, 2, 0, executor);
  assert.equal(forever.expiresAt, null);
  assert.equal(updates[1].params[0], null);
  await assert.rejects(() => updateApiTokenExpiry(5, 1, 2, 45, executor), /有效期无效/);
});

test('恢复暂停令牌：明文不变，可顺带重设有效期，过期令牌必须给新有效期', async () => {
  let selectRow = { id: 5, revoked_at: '2026-12-01 10:00:00', expired: 0 };
  const updates = [];
  const executor = async (sql, params) => {
    if (sql.startsWith('SELECT')) return [selectRow];
    updates.push({ sql, params });
    return { affectedRows: 1 };
  };
  assert.equal(await resumeApiToken(5, 1, 2, undefined, executor), true, '保留原有效期应恢复成功');
  assert.doesNotMatch(updates[0].sql, /expires_at/);
  assert.match(updates[0].sql, /revoked_at=NULL/);
  updates.length = 0;
  assert.equal(await resumeApiToken(5, 1, 2, 30, executor), true, '可同时重设有效期');
  assert.match(updates[0].sql, /expires_at=\?/);
  selectRow = { ...selectRow, expired: 1 };
  await assert.rejects(() => resumeApiToken(5, 1, 2, undefined, executor), /已过期/);
  assert.equal(await resumeApiToken(5, 1, 2, 30, executor), true, '过期令牌给新有效期可一步恢复');
  await assert.rejects(() => resumeApiToken(5, 1, 2, 45, executor), /有效期无效/);
  selectRow = { ...selectRow, expired: 0, revoked_at: null };
  await assert.rejects(() => resumeApiToken(5, 1, 2, undefined, executor), /未被暂停/);
});

test('访问令牌限流：窗口内超过上限返回 false，旧记录过期后恢复', () => {
  const start = 1_700_000_000_000;
  for (let index = 1; index <= TOKEN_RATE_LIMIT.limit; index += 1) assert.equal(checkTokenRateLimit(777, start + index), true);
  assert.equal(checkTokenRateLimit(777, start + TOKEN_RATE_LIMIT.limit), false);
  assert.equal(checkTokenRateLimit(777, start + TOKEN_RATE_LIMIT.windowMs + TOKEN_RATE_LIMIT.limit), true);
});

test('产品差异计算：只保留真正变化的字段，空值与空数组等价，未知字段整条拒绝', () => {
  const result = diffProductFields(detail, {
    batchNo: 'B-01', category: '  便携式电池 / Portable battery ', extinguishingAgents: [],
    hazardousSubstances: [{ result: '在限值内', name: '六价铬' }], cycleLife: '',
  });
  assert.deepEqual(result.changes.map((change) => change.field), ['batchNo', 'extinguishingAgents', 'cycleLife']);
  assert.equal(result.patch.batchNo, 'B-01');
  assert.equal(result.patch.cycleLife, null);
  assert.deepEqual(diffProductFields(detail, { productName: 'SOLAR' }).changes, []);
  assert.throws(() => diffProductFields(detail, { safetyWarnings: { mode: 'html', html: '<p>x</p>' } }), /不支持修改字段：safetyWarnings/);
  assert.throws(() => diffProductFields(detail, {}), /fields 不能为空/);
  assert.throws(() => diffProductFields(detail, { carbonFootprintKgCo2e: 'abc' }), /必须为数字/);
  assert.equal(diffProductFields(detail, { carbonFootprintKgCo2e: '12.5' }).patch.carbonFootprintKgCo2e, 12.5);
});

test('保存请求体：整体带上产品现有字段（保存接口是整体替换），带版本号与模板，改到中文才请求翻译', () => {
  const body = buildProductSaveBody(detail, { batchNo: 'B-01', cycleLife: '1000 次' });
  assert.equal(body.lockVersion, 3);
  assert.equal(body.templateId, 2);
  assert.equal(body.model, 'T11W');
  assert.deepEqual(body.translations, detail.translations);
  assert.deepEqual(body.inheritedFields, detail.inheritedFields);
  assert.equal(body.requestTranslation, true);
  assert.deepEqual(body.translationFields, ['cycleLife']);
  // 只改非翻译字段时不发起翻译
  const plain = buildProductSaveBody(detail, { batchNo: 'B-01' });
  assert.equal(plain.requestTranslation, undefined);
  assert.equal(plain.translationFields, undefined);
});

test('批量修改：默认只预览不发写请求；执行时用刚读到的版本号逐个保存，单个失败不影响其它', async () => {
  const calls = [];
  const callApi = async (request) => {
    calls.push(request);
    if (request.method === 'GET' && request.path.startsWith('/products?')) return { items: [{ id: 5, model: 'T11W' }] };
    if (request.method === 'GET') return request.path === '/products/8' ? { ...detail, id: 8, deletedAt: '2026-01-01 00:00:00' } : { ...detail, id: Number(request.path.split('/').pop()) };
    if (request.method === 'PUT' && request.path === '/products/6') throw Object.assign(new Error('该产品已被他人更新，请先确认最新内容再保存'), { details: { conflict: true, latest: { lockVersion: 9, updatedBy: '李四' } } });
    return { lockVersion: 4, translationQueued: true, message: '已保存' };
  };
  const changes = [{ model: 't11w', fields: { batchNo: 'B-01' } }, { productId: 6, fields: { batchNo: 'B-02' } }, { productId: 7, fields: { productName: 'SOLAR' } }];
  const preview = await runProductUpdates({ callApi, changes });
  assert.equal(preview.apply, false);
  assert.deepEqual(preview.results.map((item) => item.result), ['preview', 'preview', 'unchanged']);
  assert.equal(calls.some((request) => request.method !== 'GET'), false, '预览不能产生写请求');

  calls.length = 0;
  const applied = await runProductUpdates({ callApi, changes, apply: true });
  assert.deepEqual(applied.results.map((item) => item.result), ['saved', 'error', 'unchanged']);
  assert.equal(applied.results[0].lockVersion, 4);
  assert.equal(applied.results[1].conflict.updatedBy, '李四');
  const put = calls.find((request) => request.method === 'PUT');
  assert.equal(put.path, '/products/5');
  assert.equal(put.body.lockVersion, 3, '带的是执行时读到的版本号');

  const missing = await runProductUpdates({ callApi, changes: [{ model: 'NOPE', fields: { batchNo: 'x' } }] });
  assert.match(missing.results[0].message, /未找到型号/);
  const deleted = await runProductUpdates({ callApi, changes: [{ productId: 8, fields: { batchNo: 'x' } }], apply: true });
  assert.match(deleted.results[0].message, /已删除/);
  await assert.rejects(runProductUpdates({ callApi, changes: Array.from({ length: MCP_MAX_CHANGES + 1 }, () => ({ productId: 5, fields: { batchNo: 'x' } })) }), /单次最多修改/);
});

test('新建产品：请求体只含可修改字段、必填校验、默认草稿并继承企业合规板块', () => {
  const body = buildProductCreateBody({ productName: ' 太阳能充电宝 ', model: 'SPB-01', capacityMah: '20000', extinguishingAgents: ['水'], batchNo: '' });
  assert.equal(body.productName, '太阳能充电宝');
  assert.equal(body.model, 'SPB-01');
  assert.equal(body.batchNo, undefined, '空值字段不进请求体');
  assert.equal(body.asDraft, true);
  assert.ok(body.inheritedFields.includes('safetyWarnings'));
  assert.equal('id' in body, false);
  assert.throws(() => buildProductCreateBody({ model: 'X' }), /产品名称/);
  assert.throws(() => buildProductCreateBody({ productName: 'X', model: '' }), /产品型号/);
  assert.throws(() => buildProductCreateBody({ productName: 'X', model: 'M', safetyWarnings: { mode: 'html', html: '<p>x</p>' } }), /不支持修改字段/);
});

test('批量新建：默认只预览并拦截重复型号，执行后逐个返回；新建即发布按 publish 参数决定', async () => {
  const calls = [];
  const callApi = async (request) => {
    calls.push(request);
    if (request.path.startsWith('/products?')) {
      const keyword = decodeURIComponent(request.path.split('keyword=')[1].split('&')[0]);
      return { items: keyword === 'DUP' ? [{ id: 9, model: 'DUP' }] : [] };
    }
    return { id: 100 + calls.length, autoPublished: request.body.asDraft !== true, translationQueued: true, message: 'ok' };
  };
  const products = [{ fields: { productName: 'A', model: 'NEW-1' } }, { fields: { productName: 'B', model: 'DUP' } }, { fields: { productName: 'C', model: 'NEW-2' } }];
  const preview = await runProductCreates({ callApi, products });
  assert.deepEqual(preview.results.map((item) => item.result), ['preview', 'error', 'preview']);
  assert.match(preview.results[1].message, /已存在/);
  assert.equal(calls.some((request) => request.method !== 'GET'), false, '预览不能产生写请求');
  calls.length = 0;
  const created = await runProductCreates({ callApi, products, apply: true });
  assert.deepEqual(created.results.map((item) => item.result), ['created', 'error', 'created']);
  assert.equal(created.results[0].published, false, '默认存为草稿');
  assert.equal(created.results[0].productId > 0, true);
  const posts = calls.filter((request) => request.method === 'POST');
  assert.equal(posts.length, 2);
  assert.equal(posts[0].body.asDraft, true);
  assert.equal(posts[0].body.productName, 'A');
  const published = await runProductCreates({ callApi, products: [products[0]], publish: true, apply: true });
  assert.equal(published.results[0].published, true);
  const duplicate = await runProductCreates({ callApi, products: [products[0], { fields: { productName: 'Z', model: 'new-1' } }], apply: true });
  assert.match(duplicate.results[1].message, /重复的型号/);
});

test('触发翻译：逐个产品调用翻译接口并返回排队结果，单个失败不影响其它', async () => {
  const calls = [];
  const callApi = async (request) => {
    calls.push(request);
    if (request.method === 'GET' && request.path.startsWith('/products?')) return { items: [{ id: 5, model: 'T11W' }] };
    if (request.method === 'GET') return request.path === '/products/6' ? { ...detail, id: 6 } : detail;
    if (request.path === '/products/6/translate') throw new Error('该产品正在翻译中，请稍后查看进度');
    return { queued: true, message: '已加入后台翻译队列' };
  };
  const data = await runProductTranslates({ callApi, targets: [{ productId: 5 }, { productId: 6 }, { model: 'T11W' }] });
  assert.deepEqual(data.results.map((item) => [item.result || 'ok', item.queued]), [['ok', true], ['error', undefined], ['ok', true]]);
  assert.equal(calls.filter((request) => request.method === 'POST').length, 3);
  await assert.rejects(runProductTranslates({ callApi, targets: [] }), /不能为空/);
});

test('发布：默认只预览（已是最新发布状态的跳过），执行后合并每个产品的发布结果', async () => {
  const calls = [];
  const publishedProduct = { ...detail, id: 5, status: 'published', reviewStatus: 'approved' };
  const editedProduct = { ...detail, id: 7, model: 'E1', status: 'published', reviewStatus: 'unreviewed', translationStatus: 'running' };
  const draft = { ...detail, id: 8, model: 'D1', status: 'draft', reviewStatus: 'unreviewed' };
  const callApi = async (request) => {
    calls.push(request);
    if (request.path.startsWith('/products?')) return { items: [{ id: 8, model: 'D1' }] };
    if (request.method === 'GET') return ({ '/products/5': publishedProduct, '/products/7': editedProduct, '/products/8': draft })[request.path];
    return {
      message: '发布完成：成功 1 个，失败 1 个',
      translationQueuedCount: 1,
      published: [{ id: 7, versionNo: 2, qrcodes: 0 }],
      failed: [{ id: 8, model: 'D1', message: '请先填写产品类型' }],
    };
  };
  const targets = [{ productId: 5 }, { productId: 7 }, { model: 'D1' }];
  const preview = await runProductPublish({ callApi, targets });
  assert.deepEqual(preview.results.map((item) => item.action), ['skip', 'publish', 'publish']);
  assert.equal(preview.results[1].note.includes('后台翻译'), true);
  assert.equal(calls.some((request) => request.method !== 'GET'), false, '预览不能产生写请求');
  calls.length = 0;
  const applied = await runProductPublish({ callApi, targets, apply: true });
  // 只把需要发布的两个产品提交，已发布的那个不进提交名单
  assert.deepEqual(calls.find((request) => request.method === 'POST').body.productIds, [7, 8]);
  assert.deepEqual(applied.results.map((item) => item.result), ['skipped', 'published', 'failed']);
  assert.equal(applied.results[1].versionNo, 2);
  assert.match(applied.results[2].message, /产品类型/);
  assert.equal(applied.translationQueuedCount, 1);
});

test('MCP 连接配置：地址取站点域名；默认用环境变量占位，传入令牌时给出可直接粘贴的真实请求头', () => {
  const info = mcpConnectionInfo();
  assert.match(info.url, /\/mcp$/);
  const server = info.config.mcpServers['battery-qrcode'];
  assert.equal(server.type, 'http');
  assert.equal(server.headers.Authorization, 'Bearer ${BATTERY_MCP_TOKEN}');
  // 复制配置：mcpServers 格式、带真实令牌，整体 JSON 可直接粘贴
  const token = generateApiToken();
  const copied = JSON.parse(JSON.stringify(mcpConnectionInfo(token).config));
  assert.deepEqual(Object.keys(copied), ['mcpServers']);
  assert.equal(copied.mcpServers['battery-qrcode'].headers.Authorization, `Bearer ${token}`);
  assert.equal(copied.mcpServers['battery-qrcode'].url, info.url);
});

test('令牌加密存储：可往返解密，内容被篡改或格式不对时返回 null', () => {
  const token = generateApiToken();
  const packed = encryptApiToken(token);
  assert.notEqual(packed, token);
  assert.equal(packed.includes(token.slice(6)), false, '密文里不能出现明文');
  assert.equal(decryptApiToken(packed), token);
  assert.notEqual(encryptApiToken(token), encryptApiToken(token), '每次加密用随机 IV');
  assert.equal(decryptApiToken(`${packed.slice(0, -4)}AAAA`), null);
  assert.equal(decryptApiToken('v1:bad'), null);
  assert.equal(decryptApiToken(null), null);
});

test('日志筛选：按调用方式区分免登（访问令牌）与登录操作', () => {
  const tokenEntry = { ts: '2026-12-04T00:00:00Z', type: 'request', userId: 1, userName: '张三', apiTokenId: 9, apiTokenName: 'WorkBuddy' };
  const sessionEntry = { ts: '2026-12-04T00:00:00Z', type: 'request', userId: 1, userName: '张三' };
  const anonymous = { ts: '2026-12-04T00:00:00Z', type: 'page' };
  assert.equal(matchLogEntry(tokenEntry, { access: 'token' }), true);
  assert.equal(matchLogEntry(sessionEntry, { access: 'token' }), false);
  assert.equal(matchLogEntry(tokenEntry, { access: 'session' }), false);
  assert.equal(matchLogEntry(sessionEntry, { access: 'session' }), true);
  assert.equal(matchLogEntry(anonymous, { access: 'session' }), true, '页面访问没有令牌，算非免登');
  assert.equal(matchLogEntry(tokenEntry, {}), true);
  // 关键词可以按令牌名检索
  assert.equal(matchLogEntry(tokenEntry, { keyword: 'workbuddy' }), true);
  assert.equal(matchLogEntry(sessionEntry, { keyword: 'workbuddy' }), false);
});

test('高级功能包：MCP 列入加购权益', () => {
  assert.equal(PREMIUM_FEATURES.some((feature) => feature.includes('MCP')), true);
});

test('审计日志：通过访问令牌的调用带令牌名称，区分本人操作与 AI 代操作', () => {
  const entry = logEvent('product.save', '保存产品', { productId: 5 }, { traceId: 'abcdef123456', user: { id: 1, name: '张三' }, companyId: 3, apiToken: { id: 9, name: 'WorkBuddy' } });
  assert.equal(entry.apiTokenName, 'WorkBuddy');
  assert.equal(entry.apiTokenId, 9);
  assert.equal(entry.userName, '张三');
  const personal = logEvent('product.save', '保存产品', { productId: 5 }, { traceId: 'abcdef123456', user: { id: 1, name: '张三' } });
  assert.equal('apiTokenName' in personal, false);
});
