import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// 维护标记文件路径在模块加载时确定：先指定到临时文件再动态导入
const flagFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'maintenance-')), '.maintenance');
process.env.MAINTENANCE_FILE = flagFile;

const { MAINTENANCE_FLAG, isMaintenanceOn, maintenance } = await import('../src/middleware/maintenance.js');
const { MAINTENANCE_PAGE, ERROR_PAGE } = await import('../src/services/statusPage.js');
const { errorHandler } = await import('../src/middleware/error.js');

assert.equal(MAINTENANCE_FLAG, flagFile);

function createResponse() {
  const res = {
    statusCode: 200, body: undefined, headers: {}, locals: {},
    status(code) { this.statusCode = code; return this; },
    type(value) { this.headers['Content-Type'] = value; return this; },
    set(name, value) { this.headers[name] = value; return this; },
    setHeader(name, value) { this.headers[name] = value; return this; },
    send(body) { this.body = body; return this; },
    json(body) { this.body = body; return this; },
  };
  return res;
}

function runMiddleware(handler, { method = 'GET', url = '/' }, nextHandler) {
  const req = { method, path: url.split('?')[0], originalUrl: url };
  const res = createResponse();
  let nextArgs = null;
  handler(req, res, (...args) => {
    nextArgs = args;
    // 模拟 express 把错误交给下游错误处理中间件（4 参数签名：error, req, res, next）
    if (nextHandler && args[0] instanceof Error) nextHandler(args[0], req, res, () => {});
  });
  return { res, nextArgs };
}

test.after(() => fs.rmSync(path.dirname(flagFile), { recursive: true, force: true }));

test('无标记文件时维护中间件直接放行', () => {
  fs.rmSync(flagFile, { force: true });
  assert.equal(isMaintenanceOn(), false);
  const { res, nextArgs } = runMiddleware(maintenance, { url: '/trace/abc' });
  assert.equal(nextArgs.length, 0);
  assert.equal(res.body, undefined);
});

test('维护中：健康检查放行，供发布脚本判断重启成功', () => {
  fs.writeFileSync(flagFile, '');
  assert.equal(isMaintenanceOn(), true);
  const { nextArgs, res } = runMiddleware(maintenance, { url: '/api/health' });
  assert.equal(nextArgs.length, 0);
  assert.equal(res.body, undefined);
});

test('维护中：API 返回 503 JSON 并禁止缓存', () => {
  const { res, nextArgs } = runMiddleware(maintenance, { method: 'POST', url: '/api/products?page=1' });
  assert.equal(nextArgs, null);
  assert.equal(res.statusCode, 503);
  assert.equal(res.headers['Cache-Control'], 'no-store');
  assert.equal(res.headers['Retry-After'], '60');
  assert.equal(res.body.message, '系统升级维护中，请稍后再试');
});

test('维护中：页面请求返回 503 静态「系统升级中」页，自动刷新且无首页按钮', () => {
  const { res } = runMiddleware(maintenance, { url: '/trace/abc?lang=en' });
  assert.equal(res.statusCode, 503);
  assert.equal(res.headers['Content-Type'], 'html');
  assert.equal(res.headers['Cache-Control'], 'no-store');
  assert.equal(res.body, MAINTENANCE_PAGE());
  assert.match(res.body, /系统升级中/);
  assert.match(res.body, /系统升级维护中|being upgraded/);
  assert.match(res.body, /<meta http-equiv="refresh" content="15">/);
  assert.doesNotMatch(res.body, /返回首页|刷新重试/);
  assert.doesNotMatch(res.body, /\{\{/);
});

test('错误页：页面 5xx 返回友好 HTML（刷新重试 + 返回首页），而不是 JSON', () => {
  const html = ERROR_PAGE();
  assert.match(html, /<title>页面暂时无法打开<\/title>/);
  assert.match(html, /<h1>页面暂时无法打开<\/h1>/);
  assert.match(html, /刷新重试/);
  assert.match(html, /返回首页/);
  assert.match(html, /href="\/"/);
  assert.doesNotMatch(html, /http-equiv="refresh"|\{\{/);

  const originalError = console.error;
  console.error = () => {}; // errorHandler 会打印 5xx 堆栈，测试中静音
  let res;
  try {
    ({ res } = runMiddleware((req, response, next) => next(new Error('x')), { url: '/' }, errorHandler));
  } finally {
    console.error = originalError;
  }
  assert.equal(res.statusCode, 500);
  assert.equal(res.headers['Content-Type'], 'html');
  assert.equal(res.headers['Cache-Control'], 'no-store');
  assert.equal(res.body, html);
});

test('错误页：API / 上传路径 / 非 GET 请求 / 4xx 仍返回 JSON', () => {
  const cases = [
    { url: '/api/products', method: 'GET', status: 500, json: true },
    { url: '/uploads/a.png', method: 'GET', status: 500, json: true },
    { url: '/api/auth/login', method: 'POST', status: 500, json: true },
    { url: '/', method: 'POST', status: 500, json: true },
    { url: '/trace/missing', method: 'GET', status: 404, json: true },
  ];
  const originalError = console.error;
  console.error = () => {}; // errorHandler 会打印 5xx 堆栈，测试中静音
  try {
    for (const item of cases) {
      const { res } = runMiddleware(
        (req, res, next) => next(Object.assign(new Error('x'), { status: item.status })),
        { url: item.url, method: item.method },
        errorHandler,
      );
      assert.equal(res.statusCode, item.status, `${item.method} ${item.url}`);
      assert.equal(typeof res.body, 'object', `${item.method} ${item.url}`);
      assert.equal(res.body.message, item.status >= 500 ? '服务器处理失败，请稍后重试' : 'x');
    }
  } finally {
    console.error = originalError;
  }
});
