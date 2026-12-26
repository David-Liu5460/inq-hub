/**
 * 接口测试基础设施：在独立的临时数据库上启动一个真实的 HTTP 服务，用真实请求逐个调用接口。
 *
 * 为什么不用「模拟数据库」：接口里的问题（漏写变量、SQL 列名写错、权限中间件挂错、状态码不对）
 * 只有 SQL 真正执行、中间件真正串起来时才会暴露。这里每个测试文件建一个自己的库，跑完即删，互不干扰。
 *
 * 需要本机有 MySQL（与线上同为 8.x）。连接参数可用环境变量覆盖：
 *   API_TEST_DB_HOST / API_TEST_DB_PORT / API_TEST_DB_USER / API_TEST_DB_PASSWORD
 * 连不上时测试会跳过，并在输出里醒目提示——跳过不等于通过，上线前必须看到接口测试实际执行。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import crypto from 'node:crypto';
import net from 'node:net';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const DB = {
  host: process.env.API_TEST_DB_HOST || '127.0.0.1',
  port: Number(process.env.API_TEST_DB_PORT || 3306),
  user: process.env.API_TEST_DB_USER || 'root',
  password: process.env.API_TEST_DB_PASSWORD || '',
};

export const PASSWORD = 'Test1234abcd';

/** 邮箱验证码在库里的存法：SHA-256（与服务端 utils.hashToken 一致）。 */
const codeHash = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');

/** 唯一邮箱后缀：多个测试文件并行时不会撞到「邮箱已注册」。 */
export const uniqueEmail = (prefix) => `${prefix}.${process.pid}.${Math.random().toString(36).slice(2, 8)}@example.com`;

/** 发起一次 HTTP 请求并把响应整理成好断言的形式。 */
async function sendRequest(baseUrl, method, pathname, options = {}) {
  const { token, cookie, companyId, body, headers = {}, timeoutMs = 60_000 } = options;
  const merged = { ...headers };
  if (token) merged.authorization = `Bearer ${token}`;
  if (cookie) merged.cookie = cookie;
  if (companyId) merged['x-company-id'] = String(companyId);
  let payload;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) { merged['content-type'] = 'application/json'; payload = JSON.stringify(body); }
  const response = await fetch(`${baseUrl}${pathname}`, { method, headers: merged, body: payload, signal: AbortSignal.timeout(timeoutMs) });
  const buffer = Buffer.from(await response.arrayBuffer());
  const contentType = response.headers.get('content-type') || '';
  let parsed = null;
  if (/json/i.test(contentType)) parsed = JSON.parse(buffer.toString('utf8') || 'null');
  else if (/text\//i.test(contentType) || /xml/i.test(contentType)) parsed = buffer.toString('utf8');
  // 覆盖率记录：把实际请求到的接口路径落盘，供 scripts/api-coverage.js 比对「还有哪些接口没被测过」
  if (process.env.API_COVERAGE_FILE) {
    fs.appendFileSync(process.env.API_COVERAGE_FILE, `${JSON.stringify({ method, path: pathname })}\n`);
  }
  return { status: response.status, headers: response.headers, body: parsed, buffer };
}

/**
 * 启动测试服务。用法：
 *   before(async () => { app = await startApiServer(); });
 *   after(async () => { await app?.stop(); });
 * 本机没有 MySQL 时返回 null，调用方的测试用例应当跳过。
 */
export async function startApiServer({ translateEndpoint = '' } = {}) {
  // 需要验证「翻译真的执行了」的用例可以指向本机的假引擎；只接受回环地址，测试仍然不会访问外网
  let fakeTranslate = null;
  if (translateEndpoint) {
    const url = new URL(translateEndpoint);
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) throw new Error('测试用翻译引擎地址必须是本机回环地址');
    fakeTranslate = { providers: 'aliyun', key: 'test-key', endpoint: url.origin };
  }
  let admin;
  try {
    // schema.sql 里是多条建表语句，需要允许一次执行多条
    admin = await mysql.createConnection({ ...DB, connectTimeout: 4000, multipleStatements: true });
  } catch {
    console.warn('\n[接口测试] 未执行：连不上本机 MySQL（127.0.0.1:3306，可用 API_TEST_DB_* 环境变量指定）。本次没有验证任何接口。\n');
    return null;
  }

  const dbName = `bq_api_${process.pid}_${Date.now().toString(36)}`;
  await admin.query(`CREATE DATABASE \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await admin.query(`USE \`${dbName}\``);
  await admin.query(fs.readFileSync(path.join(serverDir, 'database/schema.sql'), 'utf8'));

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bq-api-'));
  // 先占一个空闲端口再加载应用：MCP 端点在模块加载时就按 PORT 拼好内部回调地址，
  // 监听端口与它不一致时，AI 客户端的工具调用会打到别的端口上
  const port = await new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const chosen = probe.address().port;
      probe.close(() => resolve(chosen));
    });
  });
  Object.assign(process.env, {
    NODE_ENV: 'test',
    PORT: String(port),
    DB_HOST: DB.host, DB_PORT: String(DB.port), DB_USER: DB.user, DB_PASSWORD: DB.password, DB_NAME: dbName,
    // 接口测试一分钟内发出的请求远超按 IP 的额度，关闭限流（仅测试进程）
    RATE_LIMIT_MAX: '0',
    LOG_DIR: path.join(tmpDir, 'logs'),
    UPLOAD_DIR: path.join(tmpDir, 'uploads'),
    MAINTENANCE_FILE: path.join(tmpDir, 'no-maintenance-flag'),
    STORAGE_DRIVER: 'local',
    // 测试不向任何外部服务发请求：翻译引擎、邮件、对象存储的密钥一律清空
    //（本机 server/.env 里可能配了真实密钥，dotenv 不覆盖已存在的环境变量，所以这里先置空）
    TRANSLATE_PROVIDERS: fakeTranslate?.providers || '',
    DASHSCOPE_API_KEY: '',
    ALIYUN_MT_ACCESS_KEY_ID: fakeTranslate?.key || '',
    ALIYUN_MT_ACCESS_KEY_SECRET: fakeTranslate?.key || '',
    ALIYUN_MT_ENDPOINT: fakeTranslate?.endpoint || 'https://mt.aliyuncs.com',
    SMTP_HOST: '',
    QINIU_ACCESS_KEY: '',
    QINIU_SECRET_KEY: '',
    BACKUP_QINIU_ACCESS_KEY: '',
    BACKUP_QINIU_SECRET_KEY: '',
    BACKUP_ENABLED: 'false',
    SUPER_ADMIN_EMAIL: 'root-admin@example.com',
    APP_URL: 'https://trace.example.test',
  });

  // 配置在模块加载时读取环境变量，所以必须在上面的环境变量就位后再加载
  const { createApp } = await import('../../src/app.js');
  const { pool } = await import('../../src/db.js');
  // 先关连接再停服务：否则 keep-alive 的空闲连接会让 server.close 一直等
  const server = await new Promise((resolve) => {
    const listening = createApp().listen(port, '127.0.0.1', () => resolve(listening));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const request = (method, pathname, options) => sendRequest(baseUrl, method, pathname, options);
  const sql = async (text, params = []) => (await pool.execute(text, params))[0];
  const instance = { baseUrl, dbName, request, sql };
  instance.createWorkspace = (options) => createWorkspace(instance, options);
  instance.stop = async () => {
    // 先等在途的后台翻译结束：新建、发布产品、保存企业合规配置都会触发它，连接池关掉后它还在跑就会报「Pool is closed」
    for (let i = 0; i < 100; i += 1) {
      const [rows] = await admin.query(`SELECT
        (SELECT COUNT(*) FROM products WHERE translation_status IN ('pending','running'))
        + (SELECT COUNT(*) FROM company_compliance_profiles WHERE translation_status IN ('pending','running')) AS pending`);
      if (!Number(rows[0].pending)) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
    await admin.query(`DROP DATABASE IF EXISTS \`${dbName}\``);
    await admin.end();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  };
  return instance;
}

/** 直接在库里建一个账号（比走注册接口快，适合批量造成员）。 */
export async function insertUser(app, { email, name = '测试用户', password = PASSWORD, superuser = false }) {
  const bcrypt = (await import('bcryptjs')).default;
  const result = await app.sql('INSERT INTO users(email,password_hash,name,is_superuser) VALUES(?,?,?,?)',
    [email, await bcrypt.hash(password, 4), name, superuser ? 1 : 0]);
  return { id: result.insertId, email, password };
}

/** 走注册接口创建账号：验证码直接写入数据表（测试不发邮件）。 */
export async function registerUser(app, { email, name = '测试用户', password = PASSWORD, extra = {} }) {
  await app.sql('INSERT INTO email_codes(email,purpose,code_hash,expires_at) VALUES(?,?,?,DATE_ADD(NOW(),INTERVAL 10 MINUTE))',
    [email, 'register', codeHash('246810')]);
  return app.request('POST', '/api/auth/register', { body: { email, name, password, code: '246810', ...extra } });
}

/** 登录并返回响应（同时验证登录接口本身没有坏）。 */
export function loginUser(app, email, password = PASSWORD) {
  return app.request('POST', '/api/auth/login', { body: { email, password } });
}

async function loginToken(app, user) {
  const response = await loginUser(app, user.email, user.password);
  if (response.status !== 200) throw new Error(`登录失败：${response.status} ${JSON.stringify(response.body)}`);
  return response.body.token;
}

/** 走接口创建企业，创建人即 owner。 */
export function createCompany(app, token, name = '接口测试企业') {
  return app.request('POST', '/api/companies', { token, body: { name } });
}

/** 把账号加为企业成员（直写成员表，邀请流程本身在 companies 的测试里单独验证）。 */
export async function addMember(app, companyId, user, role = 'member', permissions = []) {
  await app.sql('INSERT INTO memberships(company_id,user_id,role,permissions) VALUES(?,?,?,?)',
    [companyId, user.id, role, JSON.stringify(permissions)]);
  return { ...user, token: await loginToken(app, user) };
}

/** 新建主产品；管理员或有发布权限且订阅有效的成员会自动发布首版并生成型号二维码。失败时直接抛错。 */
export async function createProduct(app, { token, companyId, ...body }) {
  const response = await app.request('POST', '/api/products', { token, companyId, body });
  if (response.status !== 201) throw new Error(`新建产品失败：${response.status} ${JSON.stringify(response.body)}`);
  return response.body;
}

/** 生成一张二维码（批次 / 客户单号 / 型号维度）。 */
export function issueTrace(app, { token, companyId, productId, type = 'batch', traceValue }) {
  return app.request('POST', '/api/traces', { token, companyId, body: { productId, type, traceValue } });
}

/** 一个现成的环境：创建人 + 管理员 + 普通成员 + 企业，返回各自的令牌。 */
export async function createWorkspace(app, { permissions = [], premiumExpiresAt = null, planExpiresAt = null } = {}) {
  const owner = await insertUser(app, { email: uniqueEmail('owner') });
  const ownerToken = await loginToken(app, owner);
  const created = await createCompany(app, ownerToken, `接口测试企业${Date.now().toString(36).toUpperCase()}`);
  if (created.status !== 201) throw new Error(`创建企业失败：${created.status} ${JSON.stringify(created.body)}`);
  const companyId = created.body.id;
  const admin = await addMember(app, companyId, await insertUser(app, { email: uniqueEmail('admin') }), 'admin');
  const member = await addMember(app, companyId, await insertUser(app, { email: uniqueEmail('member') }), 'member', permissions);
  if (premiumExpiresAt !== null || planExpiresAt !== null) {
    await app.sql('UPDATE companies SET premium_expires_at=COALESCE(?,premium_expires_at),plan_expires_at=COALESCE(?,plan_expires_at) WHERE id=?',
      [premiumExpiresAt, planExpiresAt, companyId]);
  }
  return { companyId, owner: { ...owner, token: ownerToken }, admin, member };
}

/** 测试文件共用：启动服务、连不上数据库时跳过。 */
export async function setupApi(t, options = {}) {
  const app = await startApiServer(options);
  if (!app) {
    t.skip('本机没有 MySQL，接口测试未执行');
    return null;
  }
  t.after(() => app.stop());
  return app;
}
