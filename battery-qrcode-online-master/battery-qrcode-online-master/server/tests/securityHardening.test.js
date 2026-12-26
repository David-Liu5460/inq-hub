import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { cleanRichText, cleanSectionContent, isOwnAssetUrl, sanitizeProductSections } from '../src/services/richText.js';
import { createLoginGuard } from '../src/services/loginGuard.js';
import { config } from '../src/config.js';
import { parseCookies, csrfDecision, isTokenRevoked, signToken, authenticateImpersonation, CSRF_COOKIE, CSRF_HEADER } from '../src/middleware/auth.js';

const configPath = fileURLToPath(new URL('../src/config.js', import.meta.url));
/** 用生产环境变量在子进程里加载 config，返回是否拒绝启动。 */
const refusedWithSecret = (secret) => {
  try {
    execFileSync(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify(configPath)})`], {
      env: { ...process.env, NODE_ENV: 'production', JWT_SECRET: secret, DOTENV_CONFIG_PATH: '/nonexistent' },
      stdio: 'pipe',
    });
    return false;
  } catch { return true; }
};

test('富文本清洗：脚本、事件属性、javascript: 链接、data: 图片、任意样式一律被去掉，正常排版保留', () => {
  // 把示例域名临时设为自家存储域名，图片才允许保留（见下一个用例）
  const previous = config.storage.domain;
  config.storage.domain = 'https://img.example';
  try {
  const dirty = '<p style="color:#ff0000;position:fixed;inset:0" onclick="alert(1)" class="ql-align-center">Hi<script>alert(1)</script>'
    + '<a href="javascript:alert(1)">x</a><a href="https://a.b" target="_blank">ok</a><img src="data:image/svg+xml,<svg onload=alert(1)>">'
    + '<img src="https://img.example/a.png" onerror="alert(1)" width="10"><iframe src="https://evil"></iframe></p>';
  const clean = cleanRichText(dirty);
  assert.doesNotMatch(clean, /script|onclick|onerror|javascript:|data:|iframe|position:fixed|inset/i);
  assert.match(clean, /color:#ff0000/i, '白名单内样式保留');
  assert.match(clean, /ql-align-center/);
  assert.match(clean, /href="https:\/\/a.b"/);
  assert.match(clean, /rel="noopener noreferrer"/, '外链强制 noopener');
  assert.match(clean, /src="https:\/\/img.example\/a.png"/);
  assert.equal(cleanRichText('   '), null);
  assert.equal(cleanRichText('<script>alert(1)</script>'), null, '全是脚本的内容清洗后不剩任何标签');
  } finally { config.storage.domain = previous; }
});

test('图片只允许自家存储域名 / 站点域名 / 同站路径，其它外部地址入库时拒绝、输出侧与译文剔除', () => {
  const previous = { domain: config.storage.domain, appUrl: config.appUrl };
  config.storage.domain = 'https://cdn.topfar-battery.com';
  config.appUrl = 'https://battery.inmark-tech.com';
  try {
    assert.equal(isOwnAssetUrl('https://cdn.topfar-battery.com/battery-qrcode/3/a.png'), true, '自家 CDN');
    assert.equal(isOwnAssetUrl('https://battery.inmark-tech.com/uploads/a.png'), true, '站点自身');
    assert.equal(isOwnAssetUrl('/uploads/battery-qrcode/3/a.png'), true, '同站相对路径');
    assert.equal(isOwnAssetUrl('https://img.example.com/a.png'), false, '第三方图床');
    assert.equal(isOwnAssetUrl('http://cdn.topfar-battery.com/a.png'), false, '非 https');
    assert.equal(isOwnAssetUrl('//cdn.topfar-battery.com/a.png'), false, '协议相对地址');
    assert.equal(isOwnAssetUrl('https://cdn.topfar-battery.com.evil.io/a.png'), false, '伪装子域');
    assert.equal(isOwnAssetUrl('https://evil.io/#https://cdn.topfar-battery.com/x.png'), false, '把自家域名放进片段');
    assert.equal(isOwnAssetUrl('https://user@cdn.topfar-battery.com@evil.io/a.png'), false, ' userinfo 伪装');
    assert.equal(isOwnAssetUrl(''), false);
    // 入库：富文本、轮播图片、逐项图标里的外部图片一律 400
    assert.throws(() => cleanRichText('<p>x</p><img src="https://img.example.com/a.png">'), /本平台上传的图片/);
    assert.throws(() => cleanSectionContent({ mode: 'carousel', images: ['/uploads/a.png', 'https://img.example.com/b.png'], texts: [] }), /轮播图片/);
    assert.throws(() => cleanSectionContent({ mode: 'list', items: [{ icon: { url: 'https://img.example.com/i.png' }, text: 'x' }] }), /逐项图标/);
    assert.equal(cleanRichText('<p>x</p><img src="https://cdn.topfar-battery.com/a.png">'), '<p>x</p><img src="https://cdn.topfar-battery.com/a.png" />');
    // 剔除模式（译文 / 输出侧）：外部图片变空节点，正文保留
    assert.equal(cleanRichText('<p>x</p><img src="https://img.example.com/a.png">', { externalImage: 'drop' }), '<p>x</p><span></span>', '外部图片替换为空节点，正文保留');
  } finally { Object.assign(config.storage, { domain: previous.domain }); config.appUrl = previous.appUrl; }
});

test('输出侧兜底同时剔除轮播图片 / 逐项图标里的外部地址', () => {
  const previous = config.storage.domain;
  config.storage.domain = 'https://cdn.topfar-battery.com';
  try {
    const product = {
      wasteManagement: { mode: 'carousel', html: '', images: ['/uploads/a.png', 'https://img.example.com/b.png'], texts: ['t'] },
      safetyWarnings: { mode: 'list', html: '', images: [], items: [{ icon: { url: 'https://cdn.topfar-battery.com/i.png' }, text: 'a' }, { icon: { url: 'https://evil.io/i.png' }, text: 'b' }] },
    };
    sanitizeProductSections(product);
    assert.deepEqual(product.wasteManagement.images, ['/uploads/a.png']);
    assert.deepEqual(product.safetyWarnings.items.map((item) => item.icon), [{ url: 'https://cdn.topfar-battery.com/i.png' }, null]);
  } finally { config.storage.domain = previous; }
});

test('输出侧兜底：下发前再清洗板块富文本（原文 + 各语言译文），不受历史快照 / 改库 / 翻译残留影响', () => {
  const product = {
    productName: 'x',
    safetyWarnings: { mode: 'html', html: '<p>ok</p><img src=x onerror=alert(1)>', items: [], images: [] },
    complianceStatement: { mode: 'list', html: '<a href="javascript:alert(1)">bad</a>', items: [{ text: 'a' }] },
    translations: {
      en: { safetyWarnings: { mode: 'html', html: '<script>alert(1)</script><p>fine</p>', items: [] } },
      de: { safetyWarnings: null, complianceStatement: 'not-an-object' },
    },
  };
  assert.equal(sanitizeProductSections(product), product, '就地修改并返回原对象');
  // 相对地址 x 不以 / 开头，不算自家资产，输出侧同样剔除
  assert.equal(product.safetyWarnings.html, '<p>ok</p><span></span>');
  assert.match(product.complianceStatement.html, /^<a [^>]*>bad<\/a>$/);
  assert.doesNotMatch(product.complianceStatement.html, /href/, 'javascript: 链接的 href 被移除');
  assert.equal(product.translations.en.safetyWarnings.html, '<p>fine</p>');
  assert.equal(product.translations.de.safetyWarnings, null);
  assert.equal(product.translations.de.complianceStatement, 'not-an-object');
  assert.equal(product.productName, 'x', '非板块字段不动');
  assert.equal(sanitizeProductSections(null), null);
  assert.deepEqual(sanitizeProductSections({ translations: null }), { translations: null });
});

test('登录守卫：连续失败达上限后锁定，成功登录清零，锁定到期自动解锁，空账号名不计数', () => {
  const guard = createLoginGuard({ maxFailures: 3, lockMs: 60 });
  for (let i = 0; i < 2; i += 1) { assert.equal(guard.assertNotLocked('a@b.c'), true); guard.recordFailure('a@b.c'); }
  // 中间成功登录一次，计数清零，不会误锁
  guard.reset('a@b.c');
  guard.recordFailure('a@b.c');
  assert.equal(guard.assertNotLocked('a@b.c'), true);
  guard.recordFailure('a@b.c');
  guard.recordFailure('a@b.c');
  assert.equal(guard.assertNotLocked('a@b.c'), false, '第三次失败后锁定');
  assert.equal(guard.assertNotLocked('other@b.c'), true, '只锁该账号');
  guard.recordFailure('');
  assert.equal(guard.size(), 1, '空账号名不占条目');
  return new Promise((resolve) => setTimeout(() => {
    assert.equal(guard.assertNotLocked('a@b.c'), true, '锁定期满自动解锁');
    resolve();
  }, 80));
});

test('登录守卫：条目超过上限时淘汰未锁定条目，避免被刷不同账号名撑爆内存', () => {
  const guard = createLoginGuard({ maxFailures: 2, lockMs: 60_000, maxEntries: 5 });
  guard.recordFailure('locked@x');
  guard.recordFailure('locked@x');
  for (let i = 0; i < 10; i += 1) guard.recordFailure(`u${i}@x`);
  assert.equal(guard.assertNotLocked('locked@x'), false, '锁定中的条目保留');
  assert.ok(guard.size() <= 5, `size=${guard.size()}`);
});

test('生产环境 JWT 密钥缺失 / 过短 / 示例值时拒绝启动，足够长的随机串放行', () => {
  for (const secret of ['', 'short', 'development-only-secret-change-me', 'please-change-to-a-long-random-secret']) {
    assert.equal(refusedWithSecret(secret), true, `应拒绝：${JSON.stringify(secret)}`);
  }
  assert.equal(refusedWithSecret('k'.repeat(64)), false, '64 位随机串应放行');
});

test('Cookie 解析：多值、编码、缺值、非法转义都能安全处理', () => {
  assert.deepEqual(parseCookies('a=1; bp_token=abc.def.ghi; bp_csrf=tok%20en'), { a: '1', bp_token: 'abc.def.ghi', bp_csrf: 'tok en' });
  assert.deepEqual(parseCookies(''), {});
  assert.deepEqual(parseCookies('novalue; =x; bad=%E0%A4%A'), { bad: '%E0%A4%A' });
});

test('CSRF 判定：仅 Cookie 会话的写请求需要双提交令牌，Authorization 头与读请求不要求', () => {
  assert.equal(csrfDecision({ method: 'POST', authVia: 'header' }), true, 'Bearer 头不受 CSRF 影响');
  assert.equal(csrfDecision({ method: 'GET', authVia: 'cookie' }), true, '读请求不要求');
  assert.equal(csrfDecision({ method: 'POST', authVia: 'cookie', csrfCookie: 'abc', csrfHeader: 'abc' }), true, '双提交一致');
  assert.equal(csrfDecision({ method: 'POST', authVia: 'cookie', csrfCookie: 'abc', csrfHeader: 'other' }), false, '不一致拒绝');
  assert.equal(csrfDecision({ method: 'DELETE', authVia: 'cookie' }), false, '缺少令牌拒绝');
  assert.equal(csrfDecision({ method: 'PUT', authVia: 'cookie', csrfCookie: '', csrfHeader: '' }), false, '两边都空不算通过');
  assert.equal(csrfDecision({ method: 'PATCH', authVia: 'cookie', csrfCookie: 'abc', csrfHeader: 'abc' }), true, 'PATCH 双提交一致也放行');
  assert.equal(csrfDecision({ method: 'patch', authVia: 'cookie', csrfCookie: 'abc', csrfHeader: 'abc' }), true, '方法名大小写无关');
});

test('令牌吊销：签发时间早于失效起始时间的令牌被拒绝，同秒及之后签发的放行', () => {
  // 数据库驱动返回的是按本机时区解释的 Date，NOW() 也是同一时区，这里直接用 Date 对象避免时区歧义
  const invalidBefore = new Date(2026, 11, 3, 10, 0, 0);
  const base = Math.floor(invalidBefore.getTime() / 1000);
  assert.equal(isTokenRevoked(base - 1, invalidBefore), true, '早于');
  assert.equal(isTokenRevoked(base, invalidBefore), false, '同一秒不算被吊销');
  assert.equal(isTokenRevoked(base + 1, invalidBefore), false, '晚于');
  assert.equal(isTokenRevoked(1, null), false, '未设置则不限制');
  assert.equal(isTokenRevoked(undefined, invalidBefore), false, '载荷缺 iat 不误杀');
});

test("免登令牌带 impBy，普通登录令牌不带", async () => {
  const jwt = (await import('jsonwebtoken')).default;
  const plain = jwt.verify(signToken({ id: 7, email: 'a@b.c', name: 'A' }, ), config.jwtSecret);
  assert.equal(plain.sub, '7'); assert.equal(plain.impBy, undefined);
  const imp = jwt.verify(signToken({ id: 9, email: 'x@y.z', name: 'X' }, { impBy: 1 }), config.jwtSecret);
  assert.equal(imp.sub, '9'); assert.equal(imp.impBy, 1);
});

test('退出免登只认管理员发起的免登令牌，Cookie 会话下同样要求 CSRF 双提交', async () => {
  // 不查库：这一步只看令牌本身，被免登的账号即使已封禁也能换回管理员身份
  const impToken = signToken({ id: 9, email: 'x@y.z', name: 'X' }, { impBy: 1 });
  const plainToken = signToken({ id: 7, email: 'a@b.c', name: 'A' });
  // asyncHandler 把错误交给 next(error)，正常时调用 next()
  const run = (req) => new Promise((resolve, reject) => authenticateImpersonation(
    { method: 'POST', ...req }, {}, (error) => (error ? reject(error) : resolve('next'))));
  const cookie = (token, csrf) => ({ headers: { cookie: `bp_token=${token}; bp_csrf=${csrf}` } });

  await assert.rejects(run({ headers: {} }), (error) => error.status === 401, '没有登录态');
  await assert.rejects(run(cookie('not-a-jwt', 'c')), (error) => error.status === 401, '令牌无效');
  await assert.rejects(run(cookie(plainToken, 'c')), (error) => error.status === 400, '普通登录令牌不是免登身份');
  await assert.rejects(run({ headers: { cookie: `bp_token=${impToken}` } }), (error) => error.status === 403, 'Cookie 会话缺少 CSRF 令牌');
  const forged = await run({ headers: { ...cookie(impToken, 'c').headers, [CSRF_HEADER]: 'other' } }).catch((error) => error.status);
  assert.equal(forged, 403, 'CSRF 令牌不一致');
  const passed = { authPayload: null };
  await authenticateImpersonation(
    { method: 'POST', headers: { ...cookie(impToken, 'c').headers, [CSRF_HEADER]: 'c' } },
    {}, () => { passed.authPayload = true; }, (error) => { throw error; });
  assert.equal(passed.authPayload, true, '免登令牌 + 双提交一致时放行');
  // Authorization 头方式不依赖 Cookie
  await authenticateImpersonation(
    { method: 'POST', headers: { authorization: `Bearer ${impToken}` } }, {}, () => { passed.header = true; }, (error) => { throw error; });
  assert.equal(passed.header, true);
  assert.equal(CSRF_COOKIE, 'bp_csrf');
});
