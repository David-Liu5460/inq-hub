import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeoHead, getSeoCopy, renderSsrHtml, resolvePublicLanguage } from '../src/services/seo.js';

const template = '<!doctype html><html lang="zh-CN"><head><meta name="description" content="old" /><title>Old</title><!--ssr-head--></head><body><div id="root"><!--ssr-outlet--></div><!--ssr-state--></body></html>';

test('公开页语言只用 URL 显式指定，默认英语，并兼容挪威语映射', () => {
  assert.equal(resolvePublicLanguage('fr-FR', 'en-US,en;q=0.8'), 'fr');
  // 未指定时默认英语（不再跟随浏览器 Accept-Language）
  assert.equal(resolvePublicLanguage('', 'en-US,en;q=0.8'), 'en');
  // 显式指定挪威语仍映射为 no
  assert.equal(resolvePublicLanguage('nb-NO'), 'no');
  assert.equal(resolvePublicLanguage('', 'unknown'), 'en');
});

test('SEO head 包含动态分享信息并转义 HTML 属性', () => {
  const head = createSeoHead({ title: '电池 <测试>', description: 'A "description"', url: 'https://example.com/trace/a?x=1&y=2', robots: 'index,follow' });
  assert.match(head, /og:title/);
  assert.match(head, /电池 &lt;测试&gt;/);
  assert.match(head, /A &quot;description&quot;/);
  assert.match(head, /x=1&amp;y=2/);
});

test('SSR 模板注入正文、动态 meta 与防脚本闭合的状态', () => {
  const html = renderSsrHtml(template, {
    appHtml: '<main>产品正文</main>', title: '产品标题', description: '产品摘要', language: 'en', head: '<meta name="robots" content="index,follow" />',
    state: { data: { productName: '</script><script>alert(1)</script>' }, language: 'en' },
  });
  assert.match(html, /<main>产品正文<\/main>/);
  assert.match(html, /<title>产品标题<\/title>/);
  assert.match(html, /<html lang="en">/);
  assert.match(html, /内容不存在|产品摘要/);
  assert.doesNotMatch(html, /<\/script><script>alert/);
  assert.match(html, /\\u003c\/script>/);
});

test('公开页 document title 默认英文，中文仅由 ?lang=zh 显式指定', () => {
  const defaultCopy = getSeoCopy(resolvePublicLanguage(''));
  assert.equal(defaultCopy.siteName, 'Inmark Battery Trace');
  assert.equal(defaultCopy.demo.title, 'Sample Battery Digital Passport | Inmark Battery Trace');
  assert.match(defaultCopy.unavailable.title, /Trace Record Unavailable/);
  assert.doesNotMatch(defaultCopy.demo.title, /[\u4e00-\u9fff]/);
  // 其它语言与公开页字典一致，回退英文
  assert.equal(getSeoCopy('de').demo.title, defaultCopy.demo.title);
  // 显式中文、官网首页与 FAQ 保持中文
  const zhCopy = getSeoCopy(resolvePublicLanguage('zh-CN'));
  assert.match(zhCopy.demo.title, /示例电池数字护照/);
  assert.equal(zhCopy.home.title, '欧盟电池二维码_一池一码电池追溯_数字护照｜硬蚂电池追溯查询服务平台');
  assert.match(zhCopy.faq.title, /常见问题/);
});

test('中文官网各页标题都带上核心关键词：欧盟、一池一码、电池二维码；首页关键词排在品牌名之前', () => {
  const { home, faq, demo, keywords } = getSeoCopy('zh');
  for (const title of [home.title, faq.title, demo.title]) {
    for (const keyword of ['欧盟', '一池一码', '电池二维码']) assert.ok(title.includes(keyword), `${title} 缺少 ${keyword}`);
  }
  // 百度等搜索引擎只展示标题前半段，核心关键词必须在前、品牌名在后
  assert.ok(home.title.indexOf('欧盟电池二维码') < home.title.indexOf('｜'));
  assert.match(home.title, /｜硬蚂电池追溯查询服务平台$/);
  for (const keyword of ['欧盟电池二维码', '一池一码', '电池二维码']) assert.ok(keywords.includes(keyword), keyword);
});

test('默认英文标题写入 <title> 且 html lang=en', () => {
  const copy = getSeoCopy(resolvePublicLanguage(''));
  const html = renderSsrHtml(template, { title: copy.demo.title, description: copy.demo.description, language: 'en' });
  assert.match(html, /<title>Sample Battery Digital Passport \| Inmark Battery Trace<\/title>/);
  assert.match(html, /<html lang="en">/);
  assert.doesNotMatch(html, /<title>[^<]*[\u4e00-\u9fff]/);
});

test('产品页标题按语言拼接本地化产品名与企业名', () => {
  const en = getSeoCopy('en').trace({ productName: 'Cell 706074', model: '706074', companyName: 'Inmark Demo' });
  assert.equal(en.title, 'Cell 706074 706074 | Inmark Demo Battery Digital Passport');
  assert.match(en.description, /published by Inmark Demo/);
  const zh = getSeoCopy('zh').trace({ productName: '电芯', model: '706074', companyName: '示例公司' });
  assert.equal(zh.title, '电芯 706074｜示例公司电池数字护照');
});

test('og:site_name 跟随页面语言，缺省保持中文站点名', () => {
  assert.match(createSeoHead({ title: 'T', description: 'D', url: 'https://example.com', siteName: getSeoCopy('en').siteName }), /og:site_name" content="Inmark Battery Trace/);
  assert.match(createSeoHead({ title: 'T', description: 'D', url: 'https://example.com' }), /og:site_name" content="硬蚂电池追溯查询服务平台/);
});

test('会员过期的 SEO 文案覆盖中英文与其它语言回退', () => {
  assert.match(getSeoCopy('zh').subscriptionExpired.title, /续费/);
  assert.match(getSeoCopy('en').subscriptionExpired.title, /Subscription Expired/);
  assert.equal(getSeoCopy('de').subscriptionExpired.title, getSeoCopy('en').subscriptionExpired.title);
});
