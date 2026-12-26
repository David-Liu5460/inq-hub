import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanRichText } from '../src/services/richText.js';
import { config } from '../src/config.js';
import { attachPreviewUrls, previewAttachmentUrls, publicAttachmentUrls, signAttachment, verifyAttachment } from '../src/services/previewLinks.js';

test('富文本允许图片，但剔除脚本属性与危险协议', () => {
  // 图片只允许自家存储域名：把用例里的示例域名临时设为自家 CDN
  const previous = config.storage.domain;
  config.storage.domain = 'https://cdn.example.com';
  try {
  const cleaned = cleanRichText('<p>标识说明</p><img src="/uploads/abc.png" alt="CE 标志" width="120"><img src="javascript:alert(1)"><img src="https://cdn.example.com/b.webp" onerror="alert(1)">');
  assert.match(cleaned, /<img src="\/uploads\/abc\.png" alt="CE 标志" width="120"/);
  assert.match(cleaned, /https:\/\/cdn\.example\.com\/b\.webp/);
  assert.ok(!cleaned.includes('javascript:'));
  assert.ok(!cleaned.includes('onerror'));
  } finally { config.storage.domain = previous; }
});

test('只有图片没有文字的富文本不会被清空', () => {
  assert.equal(cleanRichText('<img src="/uploads/a.png">'), '<img src="/uploads/a.png" />');
});

test('预览附件签名：绑定产品与附件，可校验且防篡改、防过期', () => {
  const { exp, sig } = signAttachment(12, 7);
  assert.equal(verifyAttachment(12, 7, exp, sig), true);
  assert.equal(verifyAttachment(13, 7, exp, sig), false); // 换产品
  assert.equal(verifyAttachment(12, 8, exp, sig), false); // 换附件
  assert.equal(verifyAttachment(12, 7, exp, `${sig}x`), false); // 篡改签名
  assert.equal(verifyAttachment(12, 7, Date.now() - 1000, sig), false); // 已过期
});

test('预览附件签名绑定动作：查看签名不能用于下载端点，反之亦然', () => {
  const view = signAttachment(12, 7, 'view');
  const download = signAttachment(12, 7, 'download');
  assert.equal(verifyAttachment(12, 7, view.exp, view.sig, 'view'), true);
  assert.equal(verifyAttachment(12, 7, view.exp, view.sig, 'download'), false);
  assert.equal(verifyAttachment(12, 7, download.exp, download.sig, 'download'), true);
  assert.equal(verifyAttachment(12, 7, download.exp, download.sig, 'view'), false);
  assert.equal(verifyAttachment(12, 7, view.exp, view.sig, 'other'), false);
  assert.throws(() => signAttachment(12, 7, 'other'), /预览签名动作无效/);
});

test('预览附件地址带签名参数，指向同源公开代理路由', () => {
  const { viewUrl, downloadUrl } = previewAttachmentUrls(12, 7, 1);
  assert.match(viewUrl, /^\/api\/public\/preview\/attachments\/7\/view\?pid=12&exp=\d+&sig=/);
  assert.match(downloadUrl, /^\/api\/public\/preview\/attachments\/7\/download\?pid=12&exp=\d+&sig=/);
  const viewQuery = new URLSearchParams(viewUrl.split('?')[1]);
  const downloadQuery = new URLSearchParams(downloadUrl.split('?')[1]);
  assert.equal(viewQuery.get('pid'), '12');
  assert.equal(verifyAttachment(12, 7, viewQuery.get('exp'), viewQuery.get('sig'), 'view'), true);
  assert.equal(verifyAttachment(12, 7, downloadQuery.get('exp'), downloadQuery.get('sig'), 'download'), true);
  // 产品 ID / 附件 ID 篡改后签名失效
  assert.equal(verifyAttachment(13, 7, viewQuery.get('exp'), viewQuery.get('sig'), 'view'), false);
  assert.equal(verifyAttachment(12, 8, viewQuery.get('exp'), viewQuery.get('sig'), 'view'), false);
  // 把查看地址里的 /view 改成 /download，签名对不上
  assert.equal(verifyAttachment(12, 7, viewQuery.get('exp'), viewQuery.get('sig'), 'download'), false);
});

test('预览附件不允许下载时不提供下载地址', () => {
  assert.equal(previewAttachmentUrls(12, 7, 0).downloadUrl, undefined);
  assert.equal(previewAttachmentUrls(12, 7, false).downloadUrl, undefined);
  // 未显式开启时按默认「不允许下载」处理
  assert.equal(previewAttachmentUrls(12, 7).downloadUrl, undefined);
  assert.match(previewAttachmentUrls(12, 7, 1).downloadUrl, /\/download\?pid=12/);
});

test('产品详情附件统一附加同源预览地址，不暴露对象存储直链', () => {
  const result = attachPreviewUrls(12, [
    { id: 7, url: 'https://cdn.example.com/battery-qrcode/3/a.pdf', downloadable: 1 },
    { id: 8, url: 'https://cdn.example.com/battery-qrcode/3/b.pdf', originalName: '报告.pdf', downloadable: 0 },
  ]);
  assert.equal(result.length, 2);
  assert.equal(result[1].originalName, '报告.pdf');
  assert.match(result[0].viewUrl, /^\/api\/public\/preview\/attachments\/\d+\/view\?pid=12/);
  assert.match(result[0].downloadUrl, /^\/api\/public\/preview\/attachments\/\d+\/download\?pid=12/);
  // 不允许下载的附件只有在线预览地址
  assert.equal(result[1].downloadUrl, undefined);
  for (const item of result) {
    const query = new URLSearchParams(item.viewUrl.split('?')[1]);
    assert.equal(verifyAttachment(12, item.id, query.get('exp'), query.get('sig')), true);
  }
});

test('公开附件地址：不允许下载的附件只给在线预览地址', () => {
  const base = '/api/public/trace/TOKEN/attachments';
  assert.deepEqual(publicAttachmentUrls(base, 7, 1), {
    viewUrl: `${base}/7/view`,
    downloadUrl: `${base}/7/download`,
  });
  assert.deepEqual(publicAttachmentUrls(base, 7, 0), { viewUrl: `${base}/7/view` });
  assert.deepEqual(publicAttachmentUrls(base, 7, undefined), {
    viewUrl: `${base}/7/view`,
    downloadUrl: `${base}/7/download`,
  });
});
