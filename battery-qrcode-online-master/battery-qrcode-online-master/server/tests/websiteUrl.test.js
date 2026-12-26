import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeWebsiteInput, normalizeWebsiteUrl } from '../../shared/websiteUrl.js';

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

test('企业网站缺失协议头时自动使用 https', () => {
  assert.equal(normalizeWebsiteUrl('qisheng-battery.com'), 'https://qisheng-battery.com');
  assert.equal(normalizeWebsiteUrl(' www.qisheng-battery.com/about?from=qr '), 'https://www.qisheng-battery.com/about?from=qr');
  assert.equal(normalizeWebsiteUrl('//qisheng-battery.com'), 'https://qisheng-battery.com');
});

test('企业网站保留合法的 http(s) 地址', () => {
  assert.equal(normalizeWebsiteUrl('http://qisheng-battery.com'), 'http://qisheng-battery.com');
  assert.equal(normalizeWebsiteUrl('https://qisheng-battery.com/'), 'https://qisheng-battery.com');
  assert.equal(normalizeWebsiteUrl('https://qisheng-battery.com/products#battery'), 'https://qisheng-battery.com/products#battery');
});

test('企业网站拒绝非 HTTP(S) 或不合法地址', () => {
  assert.equal(normalizeWebsiteUrl('javascript:alert(1)'), '');
  assert.equal(normalizeWebsiteUrl('ftp://qisheng-battery.com'), '');
  assert.equal(normalizeWebsiteUrl('mailto:info@example.com'), '');
  assert.equal(normalizeWebsiteUrl('https://user:pass@qisheng-battery.com'), '');
  assert.equal(normalizeWebsiteUrl('https://qisheng battery.com'), '');
  assert.throws(() => normalizeWebsiteInput('javascript:alert(1)', HttpError), /企业网站地址无效/);
  assert.equal(normalizeWebsiteInput('', HttpError), null);
});

test('企业网站拒绝纯数字与站内词，允许域名带端口与 localhost', () => {
  // new URL 会把 https://123 解析成 0.0.0.123，纯数字不应被当成企业网站
  assert.equal(normalizeWebsiteUrl('123'), '');
  assert.equal(normalizeWebsiteUrl('trace'), '');
  assert.equal(normalizeWebsiteUrl('example.com:8080/path'), 'https://example.com:8080/path');
  assert.equal(normalizeWebsiteUrl('localhost:3000'), 'https://localhost:3000');
});
