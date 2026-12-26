import test from 'node:test';
import assert from 'node:assert/strict';
import { config } from '../src/config.js';
import { HttpError } from '../src/utils.js';
import {
  domainSettingsByCompanyId, invalidateDomainCache, isPlatformHost, isPrivateAddress,
  normalizeCustomDomain, shortLinkOriginOf, traceOriginOf, verifyCustomDomainForwarding,
} from '../src/services/customDomains.js';
import { serializeShortLink } from '../src/services/shortLinks.js';
import { issueTracesWithQuery } from '../src/services/traceIssuer.js';

const appHost = new URL(config.appUrl).hostname;
const platformBase = config.shortLinkOrigin || config.appUrl;

/** 按企业返回企业域名两列的模拟查询。 */
function mockCompany(row) {
  const calls = [];
  const executor = async (sql, params) => {
    calls.push({ sql, params });
    if (sql.startsWith('SELECT custom_domain,custom_domain_verified_at FROM companies')) return row ? [row] : [];
    if (sql.startsWith('SELECT * FROM products')) {
      return [{ id: 9, company_id: params[1], model: 'M-1', status: 'draft', published_payload: null }];
    }
    return [];
  };
  return { executor, calls };
}

const verifiedRow = { custom_domain: 'trace.example.com', custom_domain_verified_at: '2026-12-10 10:00:00' };

test('企业域名规范为小写主机名：允许粘贴完整地址，空值表示清除', () => {
  assert.equal(normalizeCustomDomain(' Trace.Example.com '), 'trace.example.com');
  assert.equal(normalizeCustomDomain('https://trace.example.com/'), 'trace.example.com');
  assert.equal(normalizeCustomDomain('https://trace.example.com/some/path?x=1'), 'trace.example.com');
  assert.equal(normalizeCustomDomain('trace.example.com.'), 'trace.example.com');
  assert.equal(normalizeCustomDomain(''), null);
  assert.equal(normalizeCustomDomain(null), null);
});

test('企业域名拒绝非法主机名、IP、单层名称与平台自己的域名', () => {
  const invalid = (value) => assert.throws(() => normalizeCustomDomain(value), (error) => error instanceof HttpError && error.status === 400);
  invalid('trace'); // 没有二级域名
  invalid('-trace.example.com');
  invalid('trace.example.123'); // 一级域名不能是纯数字
  invalid('trace_example.com');
  invalid('http://trace.example.com'); // 只接受 https
  invalid('ftp://trace.example.com');
  invalid('47.107.172.60');
  invalid('localhost');
  invalid(`battery.${appHost.split('.').slice(-2).join('.')}`);
  invalid('not-a-domain');
  assert.ok(isPlatformHost(appHost));
  assert.ok(isPlatformHost(`www.${appHost.split('.').slice(-2).join('.')}`));
  assert.ok(!isPlatformHost('trace.example.com'));
});

test('内网、回环、链路本地与保留地址不能作为企业域名的验证目标', () => {
  for (const address of ['10.0.0.8', '127.0.0.1', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '::1', '::', 'fc00::1', 'fe80::1', '::ffff:10.0.0.1', 'fd12::1']) {
    assert.equal(isPrivateAddress(address), true, address);
  }
  for (const address of ['47.107.172.60', '8.8.8.8', '2400:3200::1', '2606:4700::6810:85e5']) {
    assert.equal(isPrivateAddress(address), false, address);
  }
  assert.equal(isPrivateAddress('not-an-ip'), true);
});

test('追溯与短链接的域名：已验证企业域名优先，未验证或未设置时用平台域名', () => {
  assert.equal(traceOriginOf(verifiedRow), 'https://trace.example.com');
  assert.equal(shortLinkOriginOf(verifiedRow), 'https://trace.example.com');
  // 只保存未验证：不启用，避免域名写错时新印的二维码打不开
  const pending = { custom_domain: 'trace.example.com', custom_domain_verified_at: null };
  assert.equal(traceOriginOf(pending), config.appUrl);
  assert.equal(shortLinkOriginOf(pending), platformBase);
  assert.equal(traceOriginOf({}), config.appUrl);
  assert.equal(shortLinkOriginOf(null), platformBase);
  assert.equal(serializeShortLink({ id: 7, product_id: 345, short_link_enabled: 1 }, 12, shortLinkOriginOf(verifiedRow)).shortUrl, 'https://trace.example.com/t/12/345/7');
});

test('按企业取链接域名：结果短暂缓存，企业域名变更后立即失效', async () => {
  const companyId = 987654;
  invalidateDomainCache(companyId);
  const first = mockCompany(verifiedRow);
  assert.equal((await domainSettingsByCompanyId(first.executor, companyId)).traceOrigin, 'https://trace.example.com');
  await domainSettingsByCompanyId(first.executor, companyId);
  assert.equal(first.calls.length, 1, '缓存有效期内不重复查库');
  // 改成未验证的新域名后清缓存：链接回到平台域名
  invalidateDomainCache(companyId);
  const changed = mockCompany({ custom_domain: 'new.example.com', custom_domain_verified_at: null });
  const settings = await domainSettingsByCompanyId(changed.executor, companyId);
  assert.equal(settings.customDomain, null);
  assert.equal(settings.traceOrigin, config.appUrl);
  assert.equal(settings.shortLinkOrigin, platformBase);
  invalidateDomainCache(companyId);
});

test('签发二维码时链接使用已验证的企业域名，平台域名下的同一追溯码仍可用', async () => {
  const companyId = 987655;
  invalidateDomainCache(companyId);
  const { executor } = mockCompany(verifiedRow);
  const result = await issueTracesWithQuery(executor, { companyId, userId: 5, entries: [{ productId: 9, type: 'model' }] });
  assert.equal(result.created.length, 1);
  assert.equal(result.created[0].url, `https://trace.example.com/trace/${result.created[0].token}`);
  invalidateDomainCache(companyId);
});

test('验证企业域名：令牌经企业域名回到平台即通过', async () => {
  const ok = await verifyCustomDomainForwarding('trace.example.com', 'token-12345678', {
    lookup: async () => [{ address: '47.107.172.60', family: 4 }],
    fetchImpl: async (url) => {
      assert.equal(url, 'https://trace.example.com/api/public/custom-domain-ping?token=token-12345678');
      return { ok: true, json: async () => ({ service: 'battery-qrcode-online', token: 'token-12345678' }) };
    },
  });
  assert.equal(ok.ok, true);
});

test('验证企业域名失败时给出可操作的原因，且不访问内网地址', async () => {
  let fetched = 0;
  const options = {
    lookup: async () => { throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' }); },
    fetchImpl: async () => { fetched += 1; return { ok: true }; },
  };
  assert.match((await verifyCustomDomainForwarding('none.example.com', 'token-12345678', options)).reason, /域名解析失败/);

  options.lookup = async () => [{ address: '192.168.1.20', family: 4 }];
  assert.match((await verifyCustomDomainForwarding('trace.example.com', 'token-12345678', options)).reason, /内网/);
  assert.equal(fetched, 0, '解析到内网地址时不发请求');

  options.lookup = async () => [{ address: '47.107.172.60', family: 4 }];
  options.fetchImpl = async () => ({ ok: true, json: async () => ({ service: 'other-site' }) });
  assert.match((await verifyCustomDomainForwarding('trace.example.com', 'token-12345678', options)).reason, /不是本平台/);

  options.fetchImpl = async () => { throw new Error('fetch failed'); };
  assert.match((await verifyCustomDomainForwarding('trace.example.com', 'token-12345678', options)).reason, /无法通过该域名访问本平台/);

  options.fetchImpl = async () => {
    throw Object.assign(new Error('fetch failed'), { cause: Object.assign(new Error('x509'), { code: 'DEPTH_ZERO_SELF_SIGNED_CERT' }) });
  };
  assert.match((await verifyCustomDomainForwarding('trace.example.com', 'token-12345678', options)).reason, /证书/);
});
