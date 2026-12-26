import { LANGUAGE_CODES } from '../../../shared/languages.js';

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const escapeJson = (value) => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

/**
 * 从 URL 显式参数选择公开页支持的语言。
 * 公开页默认英语（主要面向海外客户），不再跟随浏览器 Accept-Language；
 * 官网首页与 FAQ 固定中文。
 */
export function resolvePublicLanguage(requested) {
  const normalized = String(requested || '').trim().toLowerCase().split(';')[0].split('-')[0].replace('nb', 'no').replace('nn', 'no');
  if (LANGUAGE_CODES.includes(normalized)) return normalized;
  return 'en';
}

/**
 * SSR 页面文案。公开追溯页默认英语，仅 ?lang=zh 时使用中文；
 * 其余 24 种语言与公开页字典一致，回退英文。
 * 首页与 FAQ 固定中文，因此 zh.home / zh.faq 是实际生效项。
 */
const SEO_COPY = {
  zh: {
    siteName: '硬蚂电池追溯查询服务平台',
    keywords: '欧盟电池二维码,一池一码,电池二维码,电池追溯,欧盟电池追溯,电池身份证,欧盟电池法规,电池数字护照,数字护照,电池法规二维码',
    home: {
      title: '欧盟电池二维码_一池一码电池追溯_数字护照｜硬蚂电池追溯查询服务平台',
      description: '硬蚂提供欧盟电池二维码与一池一码电池追溯服务，为每颗电池建立符合欧盟电池法规的数字护照与电池身份证，一池一码生成可扫码查验的电池追溯二维码。支持 26 语言数字档案、检测报告有效期提醒与访问统计，新注册企业可免费试用 7 天。',
    },
    faq: {
      title: '常见问题｜欧盟电池二维码_一池一码电池追溯｜硬蚂电池追溯查询服务平台',
      description: '解答欧盟电池二维码、一池一码、电池追溯、电池身份证数字护照，以及 26 种语言、直接发布、追溯二维码、报告提醒、免费试用、套餐续期与数据安全等常见问题。',
    },
    demo: {
      title: '示例电池数字护照｜欧盟电池二维码_一池一码电池追溯示例｜硬蚂电池追溯查询服务平台',
      description: '扫码查看一池一码电池追溯与电池身份证的数字档案示例，包含电池身份、规格、材料、安全回收和检测报告，体验欧盟电池二维码的扫码效果。',
    },
    unavailable: {
      title: '追溯信息不可用｜硬蚂电池追溯查询服务平台',
      description: '该电池追溯信息不存在、尚未发布或已关闭公开访问。',
    },
    subscriptionExpired: {
      title: '企业服务已到期，需要开通或续费｜硬蚂电池追溯查询服务平台',
      description: '该企业的试用或会员服务已到期，需要开通或续费才可以继续访问公开档案与电池追溯信息。',
    },
    trace: ({ productName, model, companyName }) => ({
      title: `${productName} ${model}｜${companyName}电池数字护照`,
      description: `基于一池一码的${companyName}${productName}（${model}）电池追溯数字档案与电池身份证，包含电池身份、规格参数、材料组成、安全回收与公开检测报告，满足欧盟电池追溯要求。`,
    }),
  },
  en: {
    siteName: 'Inmark Battery Trace',
    keywords: 'one battery one code,battery traceability,EU battery traceability,battery digital passport,battery identity,EU battery regulation,QR code traceability,digital product passport',
    home: {
      title: 'One Battery One Code | EU Battery Traceability & Battery Passport | Inmark Battery Trace',
      description: 'One battery, one code. Inmark provides EU battery traceability and digital battery identity for every cell: 26-language digital records, QR traceability, test report reminders and visit analytics. New companies get a 7-day free trial.',
    },
    faq: {
      title: 'FAQ | Battery Traceability & EU Battery Passport | Inmark Battery Trace',
      description: 'Answers about one battery one code, battery traceability, EU battery traceability and digital battery identity, plus 26 languages, instant publishing, traceability QR codes, report reminders, free trials and data security.',
    },
    demo: {
      title: 'Sample Battery Digital Passport | Inmark Battery Trace',
      description: 'Scan to explore a one-battery-one-code battery traceability and digital battery identity sample, with battery identity, specifications, materials, safe recycling and test reports.',
    },
    unavailable: {
      title: 'Trace Record Unavailable | Inmark Battery Trace',
      description: 'This battery traceability record does not exist, has not been published, or is no longer publicly available.',
    },
    subscriptionExpired: {
      title: 'Subscription Expired | Inmark Battery Trace',
      description: 'This company subscription has expired. Renew the plan to keep accessing this battery passport and traceability record.',
    },
    trace: ({ productName, model, companyName }) => ({
      title: `${productName} ${model} | ${companyName} Battery Digital Passport`,
      description: `One-battery-one-code battery traceability and digital battery identity published by ${companyName} for ${productName} (${model}), covering battery identity, specifications, materials, safe recycling and public test reports for EU battery traceability.`,
    }),
  },
};

/** 按首屏语言取 SEO 文案，非中英语言统一回退英文。 */
export function getSeoCopy(language) {
  return SEO_COPY[language] || SEO_COPY.en;
}

/** 生成 canonical、Open Graph、Twitter Card 与结构化数据标签。 */
export function createSeoHead({ title, description, url, robots = 'index,follow', type = 'website', image = '', siteName = SEO_COPY.zh.siteName, keywords = '', jsonLd = null }) {
  const tags = [
    ...(keywords ? [`<meta name="keywords" content="${escapeHtml(keywords)}" />`] : []),
    `<meta name="robots" content="${escapeHtml(robots)}" />`,
    `<link rel="canonical" href="${escapeHtml(url)}" />`,
    `<meta property="og:site_name" content="${escapeHtml(siteName)}" />`,
    `<meta property="og:title" content="${escapeHtml(title)}" />`,
    `<meta property="og:description" content="${escapeHtml(description)}" />`,
    `<meta property="og:type" content="${escapeHtml(type)}" />`,
    `<meta property="og:url" content="${escapeHtml(url)}" />`,
    `<meta name="twitter:title" content="${escapeHtml(title)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(description)}" />`,
    '<meta name="twitter:card" content="summary" />',
  ];
  if (image) tags.push(`<meta property="og:image" content="${escapeHtml(image)}" />`);
  if (jsonLd) tags.push(`<script type="application/ld+json">${escapeJson(jsonLd)}</script>`);
  return tags.join('\n    ');
}

/** 将 SSR 正文、动态 head 和非执行 JSON 状态注入 Vite HTML 模板。 */
export function renderSsrHtml(template, { appHtml = '', title, description, language = 'zh', head = '', state = null }) {
  let html = template.replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeHtml(title)}</title>`);
  html = html.replace(/<meta name="description"[^>]*>/, `<meta name="description" content="${escapeHtml(description)}" />`);
  html = html.replace(/<html lang="[^"]*">/, `<html lang="${escapeHtml(language)}">`);
  html = html.replace('<!--ssr-head-->', head);
  html = html.replace('<!--ssr-outlet-->', appHtml);
  const stateTag = state ? `<script id="ssr-state" type="application/json">${escapeJson(state)}</script>` : '';
  return html.replace('<!--ssr-state-->', stateTag);
}
