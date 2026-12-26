// 公开档案水印：企业可开启防复制水印并自定义内容，内容留空时默认取企业中英文名称。
// 水印以 SVG 平铺背景实现，纯样式渲染，不影响页面内容与交互，也不干扰 SSR 输出。

const XML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
const escapeXml = (value) => String(value).replace(/[&<>"']/g, (char) => XML_ESCAPES[char] || char);

/** 企业水印默认内容：中文名 + 英文名，任一为空则只取另一个。 */
export function defaultWatermarkText(name, nameEn) {
  return [name, nameEn].map((item) => String(item || '').trim()).filter(Boolean).join(' ');
}

/** 生成平铺水印的 SVG（斜向排列，半透明深色，浅色背景上清晰、深色区块上不刺眼）。 */
export function buildWatermarkSvg(text, { color = '#0f2b21', opacity = 0.07, fontSize = 15 } = {}) {
  const content = escapeXml(String(text || '').trim());
  if (!content) return '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200" viewBox="0 0 300 200">`
    + `<text x="150" y="100" transform="rotate(-30 150 100)" fill="${color}" fill-opacity="${opacity}" `
    + `font-family="Inter, -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif" font-size="${fontSize}" `
    + `font-weight="600" text-anchor="middle" dominant-baseline="middle">${content}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/** 水印层的行内背景样式；未开启或无内容时返回 null。 */
export function watermarkStyle(watermark) {
  if (!watermark || !watermark.enabled) return null;
  const text = String(watermark.text || '').trim();
  if (!text) return null;
  const image = buildWatermarkSvg(text);
  return image ? { backgroundImage: `url("${image}")` } : null;
}
