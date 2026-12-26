/**
 * 系统级接口：超管远程日志、备份恢复、AI 客户端接入（MCP）、声明文件签名库在产品路径下的入口。
 * 重点验证：
 * - 远程日志与备份只对超级管理员开放，恢复数据更是只有主超级管理员可以；七牛没配置时给出明确提示而不是报服务器异常；
 * - 日志查询的各种筛选条件生效、每页最多 10 条、按时间倒序，Trace-ID 能把一次请求的链路串起来；
 * - MCP 只接受后台创建的访问令牌（登录态不行），未加购高级功能的企业连不上；工具列表与工具调用走真实 HTTP 回调产品接口；
 *   只读令牌调用修改类工具被拒绝。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { addMember, createProduct, insertUser, loginUser, setupApi, uniqueEmail } from './helpers/apiServer.js';

const ROOT_EMAIL = 'root-admin@example.com';
const PREMIUM = '2099-12-31 00:00:00';
const SIGNATURE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

async function tokenOf(app, user) {
  const response = await loginUser(app, user.email);
  if (response.status !== 200) throw new Error(`登录失败：${response.status} ${JSON.stringify(response.body)}`);
  return response.body.token;
}

/** 日志文件名按本地日期生成，与服务端 remoteLogs.js 的 dateTag 保持一致。 */
const dateTag = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/** MCP 的响应可能是 JSON，也可能是 SSE（每个 data: 行一条 JSON-RPC 消息）。 */
const rpcOf = (response) => {
  if (response.body && typeof response.body === 'object') return response.body;
  const line = String(response.body || '').split('\n').find((item) => item.startsWith('data:'));
  return line ? JSON.parse(line.slice(5).trim()) : null;
};

test('系统级接口：远程日志、备份、MCP、签名库', async (t) => {
  const app = await setupApi(t);
  if (!app) return;
  const { companyId, owner } = await app.createWorkspace();
  const ctx = { token: owner.token, companyId };
  const superA = await insertUser(app, { email: uniqueEmail('super'), superuser: true });
  superA.token = await tokenOf(app, superA);
  const root = await insertUser(app, { email: ROOT_EMAIL, superuser: true });
  root.token = await tokenOf(app, root);

  await t.test('远程日志：权限、筛选、分页、Trace-ID 链路', async () => {
    // 测试进程不落盘日志（避免写进开发日志），这里按服务端的文件名与行格式手工准备日志文件
    const dir = process.env.LOG_DIR;
    fs.mkdirSync(dir, { recursive: true });
    const today = new Date();
    const yesterday = new Date(today.getTime() - 86400000);
    // 毫秒归零：日志行与筛选条件用的是同一时刻，边界比较才稳定
    const at = (hour, minute, second) => new Date(new Date().setHours(hour, minute, second, 0)).toISOString();
    const base = '/api/admin/remote-logs';
    const as = (token, query = '') => app.request('GET', `${base}${query}`, { token });
    for (const query of ['/list', '/files', '/trace?traceId=x']) {
      assert.equal((await app.request('GET', `${base}${query}`)).status, 401, `${query} 需要登录`);
      assert.equal((await as(owner.token, query)).status, 403, `${query} 普通企业账号不行`);
    }
    assert.equal((await as(superA.token, '/list')).status, 200, '超级管理员可查');
    assert.deepEqual((await as(superA.token, '/files')).body, { items: [] }, '还没有日志文件');

    const lines = [
      { ts: at(10, 0, 0), level: 'INFO', type: 'request', method: 'GET', path: '/api/products', status: 200, durationMs: 12, userId: 1, companyId: 1, traceId: 'trace-a', ip: '127.0.0.1' },
      { ts: at(10, 0, 1), level: 'ERROR', type: 'action', event: 'product.publish', message: '发布产品失败', userId: 1, companyId: 1, traceId: 'trace-a', userName: '张三', params: { model: 'LOG-100' } },
      { ts: at(10, 0, 2), level: 'INFO', type: 'system', message: '翻译任务完成', traceId: 'trace-b' },
      { ts: at(10, 0, 3), level: 'WARN', type: 'request', method: 'POST', path: '/api/products/9/publish', status: 403, apiTokenName: '发布用', traceId: 'trace-c' },
      { ts: yesterday.toISOString(), level: 'INFO', type: 'request', method: 'GET', path: '/api/old', status: 200, traceId: 'trace-old' },
    ];
    fs.writeFileSync(path.join(dir, `app-${dateTag(today)}.log`), lines.slice(0, 4).map((line) => `${JSON.stringify(line)}\n`).join(''));
    fs.writeFileSync(path.join(dir, `app-${dateTag(yesterday)}.log`), `${JSON.stringify(lines[4])}\n`);

    const files = await as(superA.token, '/files');
    assert.equal(files.body.items.length, 2);
    assert.equal(files.body.items[0].name, `app-${dateTag(today)}.log`, '新日期在前');
    assert.equal(files.body.items[0].date, dateTag(today));
    assert.equal(typeof files.body.items[0].size, 'number');
    assert.match(files.body.items[0].mtime, /^\d{4}-\d{2}-\d{2}T/);

    const all = await as(superA.token, '/list');
    assert.equal(all.status, 200, JSON.stringify(all.body));
    assert.equal(all.body.total, 5, '默认查全部日期');
    assert.equal(all.body.items.length, 5);
    assert.equal(all.body.pageSize, 10);
    assert.deepEqual(all.body.items.map((item) => item.traceId), ['trace-c', 'trace-b', 'trace-a', 'trace-a', 'trace-old'], '按时间倒序');

    // 组合筛选
    const count = async (query) => {
      const response = await as(superA.token, query);
      assert.equal(response.status, 200, `${query} ${JSON.stringify(response.body)}`);
      return response.body.total;
    };
    assert.equal(await count('/list?date=' + dateTag(yesterday)), 1, '按日期');
    assert.equal(await count('/list?level=ERROR'), 1);
    assert.equal(await count('/list?type=action'), 1);
    assert.equal(await count('/list?type=system'), 1);
    assert.equal(await count('/list?type=request'), 3);
    assert.equal(await count('/list?access=token'), 1, '调用方式：访问令牌');
    assert.equal(await count('/list?access=session'), 4);
    assert.equal(await count('/list?traceId=trace-a'), 2, '同一 Trace-ID 的多条');
    assert.equal(await count('/list?userId=1'), 2);
    assert.equal(await count('/list?companyId=1'), 2);
    assert.equal(await count('/list?apiPath=PRODUCTS'), 2, '路径包含匹配、不区分大小写');
    assert.equal(await count('/list?status=403'), 1);
    assert.equal(await count('/list?keyword=翻译'), 1, '关键字匹配消息正文');
    assert.equal(await count('/list?keyword=log-100'), 1, '关键字匹配参数摘要、不区分大小写');
    assert.equal(await count(`/list?from=${encodeURIComponent(at(10, 0, 2))}`), 2, '起始时间（含）');
    assert.equal(await count(`/list?to=${encodeURIComponent(at(10, 0, 2))}`), 4, '截止时间（含）');
    assert.equal(await count('/list?level=INFO&type=request&status=200'), 2, '多条件同时生效');

    for (const query of ['/list?level=DEBUG', '/list?type=other', '/list?access=cookie', '/list?date=2026/13/01', '/trace', '/trace?traceId=x&date=abc']) {
      assert.equal((await as(superA.token, query)).status, 400, `${query} 参数不合法`);
    }
    const paged = await as(superA.token, '/list?page=2&pageSize=2');
    assert.equal(paged.body.items.length, 2);
    assert.equal(paged.body.total, 5, '分页不影响总数');
    assert.equal(paged.body.page, 2);
    assert.equal(paged.body.pageSize, 2);
    assert.deepEqual(paged.body.items.map((item) => item.traceId), ['trace-a', 'trace-a'], '第二页接着第一页往下');
    assert.equal(paged.body.items[0].level, 'ERROR', '同一 Trace-ID 的两条仍按时间倒序');
    assert.equal(paged.body.items[1].path, '/api/products');
    assert.equal((await as(superA.token, '/list?pageSize=100')).body.pageSize, 10, '每页上限 10');
    const empty = await as(superA.token, '/list?page=99');
    assert.deepEqual(empty.body.items, []);
    assert.equal(empty.body.page, 99);

    const chain = await as(superA.token, '/trace?traceId=trace-a');
    assert.equal(chain.status, 200, JSON.stringify(chain.body));
    assert.equal(chain.body.items.length, 2);
    assert.equal(chain.body.items[0].type, 'request', '链路按时间升序：先有接口请求，后有动作');
    assert.equal(chain.body.items[1].event, 'product.publish');
    assert.deepEqual((await as(superA.token, '/trace?traceId=trace-a&date=' + dateTag(yesterday))).body.items, [], '限定日期后查不到');
    assert.deepEqual((await as(superA.token, '/trace?traceId=none')).body.items, []);
  });

  await t.test('备份：权限、未配置七牛时的提示、任务状态', async () => {
    const base = '/api/admin/backup';
    const call = (method, route, options) => app.request(method, `${base}${route}`, { ...options, body: method === 'POST' ? (options.body || {}) : undefined });
    for (const [method, route] of [['GET', '/list'], ['POST', '/restore'], ['GET', '/status']]) {
      assert.equal((await call(method, route, {})).status, 401, `${route} 需要登录`);
      assert.equal((await call(method, route, ctx)).status, 403, `${route} 普通企业账号不行`);
    }
    // 测试进程不配置七牛：读取与恢复都在发请求之前拦下，给出可操作的提示
    const notConfigured = await call('GET', '/list', { token: superA.token });
    assert.equal(notConfigured.status, 400, JSON.stringify(notConfigured.body));
    assert.match(notConfigured.body.message, /七牛备份配置不完整/);
    assert.match(notConfigured.body.message, /BACKUP_QINIU_BUCKET/, '提示里带上要配置的环境变量名');
    const denied = await call('POST', '/restore', { token: superA.token, body: { fullKey: 'backup/full.sql.gz' } });
    assert.equal(denied.status, 403, '恢复数据只有主超级管理员可以');
    assert.match(denied.body.message, /主超级管理员/);
    const rootDenied = await call('POST', '/restore', { token: root.token, body: { fullKey: 'backup/full.sql.gz' } });
    assert.equal(rootDenied.status, 400, '主超级管理员通过了权限，但七牛没配置');
    assert.match(rootDenied.body.message, /七牛备份配置不完整/);
    assert.deepEqual((await call('GET', '/status', { token: superA.token })).body, { task: null }, '没有进行中的恢复任务');
    assert.deepEqual((await call('GET', '/status?taskId=not-exist', { token: root.token })).body, { task: null });
  });

  await t.test('AI 客户端接入（MCP）：令牌鉴权、加购门槛、工具列表与调用', async () => {
    const mcp = (options) => app.request('POST', '/mcp', { headers: { accept: 'application/json, text/event-stream' }, ...options });
    const rpc = (id, method, params) => ({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) });
    assert.equal((await mcp({ body: rpc(1, 'tools/list') })).status, 401, '没有凭据');
    const denied = await mcp({ token: owner.token, body: rpc(1, 'tools/list') });
    assert.equal(denied.status, 403, JSON.stringify(denied.body));
    assert.match(denied.body.message, /需要访问令牌/);

    // 未加购高级功能的企业：令牌可以建，但连不上（建令牌时临时给企业加购，建完立即取消）
    const free = await app.createWorkspace();
    const freeCtx = { token: free.owner.token, companyId: free.companyId };
    await app.sql('UPDATE companies SET premium_expires_at=? WHERE id=?', [PREMIUM, free.companyId]);
    const freeToken = (await app.request('POST', `/api/companies/${free.companyId}/api-tokens`, { ...freeCtx, body: { name: '临时', scope: 'read' } })).body.token;
    await app.sql('UPDATE companies SET premium_expires_at=NULL WHERE id=?', [free.companyId]);
    const expired = await mcp({ token: freeToken, body: rpc(1, 'tools/list') });
    assert.equal(expired.status, 403, JSON.stringify(expired.body));
    assert.match(expired.body.message, /高级功能/);
    assert.match(expired.body.message, /148 元/, '提示里给出定价');

    const premium = await app.createWorkspace({ premiumExpiresAt: PREMIUM });
    const pctx = { token: premium.owner.token, companyId: premium.companyId };
    // 已加购企业的登录态同样不行：MCP 只认访问令牌
    assert.equal((await mcp({ token: premium.owner.token, body: rpc(1, 'tools/list') })).status, 403);
    const readOnly = (await app.request('POST', `/api/companies/${premium.companyId}/api-tokens`, { ...pctx, body: { name: '只读', scope: 'read' } })).body;
    const writable = (await app.request('POST', `/api/companies/${premium.companyId}/api-tokens`, { ...pctx, body: { name: '可发布', scope: 'publish' } })).body;
    const product = await createProduct(app, { ...pctx, productName: 'MCP 测试电池', model: 'MCP-100', batchNo: 'BMCP01' });
    await createProduct(app, { ...pctx, productName: '另一款', model: 'OTHER-200', batchNo: 'BOTH02' });

    // 初始化握手（无会话模式：不返回会话 ID，每个请求独立）
    const init = await mcp({ token: readOnly.token, body: rpc(1, 'initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test-client', version: '1.0.0' } }) });
    assert.equal(init.status, 200, JSON.stringify(init.body));
    const initRpc = rpcOf(init);
    assert.equal(initRpc.result.protocolVersion, '2025-03-26');
    assert.equal(initRpc.result.serverInfo.name, 'battery-qrcode');
    assert.equal(init.headers.get('mcp-session-id'), null, '无会话模式不下发会话 ID');

    const listed = await mcp({ token: readOnly.token, body: rpc(2, 'tools/list') });
    assert.equal(listed.status, 200, JSON.stringify(listed.body));
    const tools = rpcOf(listed).result.tools;
    assert.deepEqual(tools.map((tool) => tool.name).sort(), ['attach_child_products', 'create_child_products', 'create_products', 'get_product', 'list_child_products', 'list_companies', 'list_product_revisions', 'publish_products', 'restore_product_revision', 'search_products', 'translate_products', 'update_products'], '只读令牌也能看到全部工具（写工具在调用时拒绝）');
    assert.ok(tools.find((tool) => tool.name === 'search_products').inputSchema.properties.keyword, '工具带参数说明');

    const companies = await mcp({ token: readOnly.token, body: rpc(3, 'tools/call', { name: 'list_companies', arguments: {} }) });
    assert.equal(companies.status, 200);
    const companiesResult = JSON.parse(rpcOf(companies).result.content[0].text);
    assert.equal(companiesResult.companies.length, 1, '令牌绑定企业：只返回它所属的企业');
    assert.equal(Number(companiesResult.companies[0].id), Number(premium.companyId));
    assert.equal(companiesResult.companies[0].role, 'owner');

    const searched = await mcp({ token: readOnly.token, body: rpc(4, 'tools/call', { name: 'search_products', arguments: { keyword: 'MCP' } }) });
    const searchResult = JSON.parse(rpcOf(searched).result.content[0].text);
    assert.equal(searchResult.total, 1, '工具调用经内部回调真实查到了产品');
    assert.equal(searchResult.items[0].model, 'MCP-100');
    assert.equal(searchResult.items[0].productId, Number(product.id), '工具结果用 productId 标识产品（避免与子产品、二维码 ID 混淆）');

    // 只读令牌调用修改类工具：JSON-RPC 请求本身成功，结果里带错误标记，不执行修改
    const updateArgs = { changes: [{ productId: Number(product.id), fields: { productName: '改名' } }], apply: true };
    const writeDenied = await mcp({ token: readOnly.token, body: rpc(5, 'tools/call', { name: 'update_products', arguments: updateArgs }) });
    assert.equal(writeDenied.status, 200);
    const writeResult = rpcOf(writeDenied).result;
    assert.equal(writeResult.isError, true);
    assert.match(writeResult.content[0].text, /只读/);
    assert.equal((await app.request('GET', `/api/products/${product.id}`, pctx)).body.productName, 'MCP 测试电池', '产品没有被改动');
    // 可修改并发布的令牌：默认只预览不写库，apply=true 才真正保存
    const preview = rpcOf(await mcp({ token: writable.token, body: rpc(6, 'tools/call', { name: 'update_products', arguments: { ...updateArgs, apply: false } }) })).result;
    assert.notEqual(preview.isError, true, JSON.stringify(preview));
    assert.equal((await app.request('GET', `/api/products/${product.id}`, pctx)).body.productName, 'MCP 测试电池', '预览不改产品');
    const applied = rpcOf(await mcp({ token: writable.token, body: rpc(7, 'tools/call', { name: 'update_products', arguments: updateArgs }) })).result;
    assert.notEqual(applied.isError, true, JSON.stringify(applied));
    assert.equal((await app.request('GET', `/api/products/${product.id}`, pctx)).body.productName, '改名', '确认后修改生效');
    // 参数不合法 / 未知工具：SDK 把这两类错误作为「工具执行失败」返回（isError），不会执行工具本身
    const failedText = (response) => {
      const message = rpcOf(response);
      return message.error ? message.error.message : (message.result?.isError ? message.result.content[0].text : null);
    };
    const invalid = await mcp({ token: readOnly.token, body: rpc(8, 'tools/call', { name: 'update_products', arguments: { changes: [] } }) });
    assert.match(failedText(invalid), /-32602/, JSON.stringify(rpcOf(invalid)));
    const unknown = await mcp({ token: readOnly.token, body: rpc(9, 'tools/call', { name: 'delete_everything', arguments: {} }) });
    assert.match(failedText(unknown), /-32602|Unknown tool|No tool/i, '未知工具');
    // GET 在无会话模式下是一条独立的 SSE 长连接（服务端主动通知通道，状态码 200 且不会自己结束），
    // 只读响应头就断开；DELETE 在无会话模式下直接成功。鉴权照常：未登录 401、登录态 403
    const probe = async (method, options) => {
      const response = await fetch(`${app.baseUrl}/mcp`, { method, signal: AbortSignal.timeout(5000), ...options });
      const result = { status: response.status, contentType: response.headers.get('content-type') };
      await response.body?.cancel().catch(() => {});
      return result;
    };
    assert.equal((await probe('GET', { headers: { accept: 'text/event-stream' } })).status, 401);
    assert.equal((await probe('GET', { headers: { accept: 'text/event-stream', authorization: `Bearer ${premium.owner.token}` } })).status, 403);
    const stream = await probe('GET', { headers: { accept: 'text/event-stream', authorization: `Bearer ${readOnly.token}` } });
    assert.equal(stream.status, 200);
    assert.match(stream.contentType, /text\/event-stream/);
    assert.equal((await probe('DELETE', { headers: { authorization: `Bearer ${writable.token}` } })).status, 200);
    // 访问令牌只能走白名单里的方法：/mcp 只放行 POST / GET / DELETE，其它方法到不了 SDK
    const put = await probe('PUT', { headers: { authorization: `Bearer ${writable.token}`, accept: 'application/json, text/event-stream' } });
    assert.equal(put.status, 403);
    // 令牌暂停后立即失效，其它令牌不受影响
    const pause = await app.request('DELETE', `/api/companies/${premium.companyId}/api-tokens/${readOnly.item.id}`, pctx);
    assert.equal(pause.status, 200, JSON.stringify(pause.body));
    assert.equal((await mcp({ token: readOnly.token, body: rpc(7, 'tools/list') })).status, 401, '暂停的令牌不能再调用');
    assert.equal((await mcp({ token: writable.token, body: rpc(8, 'tools/list') })).status, 200);
  });

  await t.test('声明文件签名库：产品路径下的入口按当前企业操作', async () => {
    // 签名库路由同时挂在 /api/products 下：路径里的 id 不参与定位，签名始终归属请求头（x-company-id）里的企业
    const base = (route) => `/api/products/${companyId}/doc/signatures${route}`;
    const library = (statuses) => app.request('GET', `/api/companies/${companyId}/doc/signatures${statuses ? `?statuses=${statuses}` : ''}`, ctx);
    const list = async () => (await library()).body;
    const first = await app.request('POST', base(''), { ...ctx, body: { name: '张工', title: '质量负责人', signature: SIGNATURE } });
    assert.equal(first.status, 201, JSON.stringify(first.body));
    assert.equal(first.body.name, '张工');
    assert.equal(first.body.title, '质量负责人');
    assert.equal(first.body.isDefault, true, '企业的第一份签名自动成为默认');
    assert.equal(Array.isArray(await list()), true);
    assert.equal((await list()).length, 1, '新签名出现在企业签名库里');
    assert.equal((await app.request('POST', base(''), { ...ctx, body: { name: '  ' } })).status, 400);
    assert.equal((await app.request('POST', base(''), { ...ctx, body: { name: '李工' } })).status, 400, '签名图必填');

    const second = await app.request('POST', base(''), { ...ctx, body: { name: '李工', title: '厂长', signature: SIGNATURE } });
    assert.equal(second.status, 201);
    const secondId = second.body.id;
    const setDefault = await app.request('PUT', base(`/${secondId}/default`), { ...ctx, body: { isDefault: true } });
    assert.equal(setDefault.status, 200, JSON.stringify(setDefault.body));
    assert.equal(setDefault.body.isDefault, true);
    assert.equal(setDefault.body.inUse, 0);
    let items = await list();
    assert.equal(items.filter((item) => item.isDefault).length, 1, '每家企业只有一份默认签名');
    assert.equal(Number(items.find((item) => item.isDefault).id), Number(secondId));
    const unset = await app.request('PUT', base(`/${secondId}/default`), { ...ctx, body: { isDefault: false } });
    assert.equal(unset.body.isDefault, false);
    assert.equal((await list()).some((item) => item.isDefault), false, '可以不设默认签名');
    assert.equal((await app.request('PUT', base('/99999999/default'), { ...ctx, body: { isDefault: true } })).status, 404);

    // 正在被产品使用的签名不能删除；删除进回收站后可恢复
    const used = await createProduct(app, { ...ctx, productName: '带签名的产品', model: 'SIG-100', batchNo: 'BSIG01', docEnabled: true, docSignatureId: first.body.id });
    const inUse = await app.request('DELETE', base(`/${first.body.id}`), ctx);
    assert.equal(inUse.status, 400);
    assert.match(inUse.body.message, /1 个产品正在使用/);
    assert.equal((await app.request('DELETE', base(`/${secondId}`), ctx)).status, 200);
    assert.equal((await list()).some((item) => Number(item.id) === Number(secondId)), false, '回收站里的签名不在默认列表里');
    const deleted = await library('deleted');
    assert.equal(deleted.status, 200, JSON.stringify(deleted.body));
    assert.deepEqual(deleted.body.map((item) => Number(item.id)), [Number(secondId)], '筛选「已删除」能看到回收站里的签名');
    assert.equal((await app.request('DELETE', base(`/${secondId}`), ctx)).status, 404, '不能重复删除');
    assert.equal((await app.request('POST', base(`/${first.body.id}/restore`), ctx)).status, 404, '没删除的签名谈不上恢复');
    const restored = await app.request('POST', base(`/${secondId}/restore`), ctx);
    assert.equal(restored.status, 200, JSON.stringify(restored.body));
    assert.equal((await list()).some((item) => Number(item.id) === Number(secondId)), true);
    assert.ok(used.id);
    // 别的企业既看不到也改不到这份签名：对它而言就像不存在
    const stranger = await app.createWorkspace();
    const strangerCtx = { token: stranger.owner.token, companyId: stranger.companyId };
    assert.equal((await app.request('PUT', base(`/${secondId}/default`), strangerCtx)).status, 404);
    assert.equal((await app.request('POST', base(`/${secondId}/restore`), strangerCtx)).status, 404);
    assert.equal((await app.request('DELETE', base(`/${secondId}`), strangerCtx)).status, 404);
  });

  await t.test('声明文件电子章：企业共用一枚，保存、读取与取消', async () => {
    // 两个挂载路径（/api/companies 与 /api/products）操作的是同一枚企业电子章
    const call = (method, body, token = owner.token, mount = 'companies') => app.request(method, `/api/${mount}/${companyId}/doc/stamp`, { token, companyId, body });
    const stamp = `data:image/png;base64,${'iVBORw0KGgo'.repeat(20)}`;
    // 初始状态：没有电子章
    assert.equal((await call('GET')).body.stamp, '');
    assert.equal((await call('GET', undefined, owner.token, 'products')).body.stamp, '');
    // 只接受 PNG data URL；超长内容同样被拒绝
    assert.equal((await call('PUT', { stamp: 'https://example.test/stamp.png' })).status, 400);
    assert.equal((await call('PUT', { stamp: 'data:image/jpeg;base64,AAAA' })).status, 400);
    assert.equal((await call('PUT', { stamp: `data:image/png;base64,${'A'.repeat(400010)}` })).status, 400);
    // 没有编辑权限的成员不能修改
    const viewer = await addMember(app, companyId, await insertUser(app, { email: uniqueEmail('stamp-viewer') }), 'member', []);
    assert.equal((await call('PUT', { stamp }, viewer.token)).status, 403);
    assert.equal((await call('GET', undefined, viewer.token)).status, 403, '电子章只在编辑声明文件时使用，没有编辑权限的成员不可见');
    const saved = await call('PUT', { stamp });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.match(saved.body.message, /自动盖章/);
    assert.equal((await call('GET', undefined, owner.token, 'products')).body.stamp, stamp, '产品路径下读到同一枚电子章');
    assert.equal((await app.sql('SELECT doc_stamp FROM companies WHERE id=?', [companyId]))[0].doc_stamp, stamp);
    // 传空字符串取消盖章
    const cleared = await call('PUT', { stamp: '' }, owner.token, 'products');
    assert.equal(cleared.status, 200, JSON.stringify(cleared.body));
    assert.match(cleared.body.message, /取消盖章/);
    assert.equal((await call('GET')).body.stamp, '');
  });
});
