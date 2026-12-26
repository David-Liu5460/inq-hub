/**
 * 短链接域名：单独跑一个进程，先设置环境变量再加载配置。
 * 本地开发时短域名指向线上，所以不配置时短链接必须沿用 APP_URL，不能写死短域名。
 */
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.SHORT_LINK_ORIGIN = 'https://b.inmark-tech.com///';
process.env.APP_URL = 'https://battery.inmark-tech.com';
const { shortLinkUrl } = await import('../src/services/shortLinks.js');

test('配置了短链接域名：短链接使用短域名，结尾斜杠会被去掉', () => {
  assert.equal(shortLinkUrl(1, 2, 22), 'https://b.inmark-tech.com/t/1/2/22');
});
