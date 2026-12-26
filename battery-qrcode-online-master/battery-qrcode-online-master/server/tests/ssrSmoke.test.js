import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

// SSR 产物由构建生成（server/ssr/entry-server.js）。存在时做冒烟渲染：模块顶层若访问了
// localStorage / document 等浏览器全局，服务端渲染首页 / 公开页会直接 500（2026-12-03 线上事故）。
const ssrEntry = new URL('../ssr/entry-server.js', import.meta.url);
const skip = !fs.existsSync(ssrEntry) ? '未找到 SSR 产物，请先执行 npm run build' : false;

test('SSR 首页与公开页渲染不抛错（模块顶层不得访问浏览器全局）', { skip }, async () => {
  const { render } = await import(pathToFileURL(ssrEntry.pathname).href);
  for (const url of ['/', '/faq', '/demo']) {
    const html = render({ url, data: null, language: 'zh' });
    assert.ok(typeof html === 'string', url);
    assert.ok(html.length > 0, `${url} 应有渲染输出`);
  }
  const trace = render({
    url: '/trace/abc?lang=en',
    language: 'en',
    data: {
      product: {
        id: 1, productName: 'Cell', model: 'M-1', status: 'published',
        safetyWarnings: { mode: 'list', html: '', images: [], items: [{ icon: { type: 'builtin', key: 'no-fire' }, text: 'Do not burn' }] },
        complianceStatement: { mode: 'html', html: '<p>Complies</p>', images: [], items: [] },
        translations: { en: { productName: 'Cell', complianceStatement: { mode: 'html', html: '<p>Complies</p>', images: [], items: [] } } },
      },
      company: { id: 2, name: 'ACME', status: 'active' },
      attachments: [],
      trace: { token: 'abc', type: 'model', value: 'M-1' },
      consultationEnabled: false,
      labelOverview: false,
    },
  });
  assert.match(trace, /Complies/, '英文译文应出现在首屏 HTML');
});
