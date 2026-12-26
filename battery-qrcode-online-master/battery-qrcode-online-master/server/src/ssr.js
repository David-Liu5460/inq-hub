import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { config } from './config.js';
import { query } from './db.js';
import { HttpError } from './utils.js';
import { resolveShortLinkTrace, shortLinkUrl } from './services/shortLinks.js';
import { getPublicTraceData, traceCompanyId } from './services/publicTrace.js';
import { domainSettingsByCompanyId } from './services/customDomains.js';
import { createSeoHead, getSeoCopy, renderSsrHtml, resolvePublicLanguage } from './services/seo.js';
import { SUBSCRIPTION_PUBLIC_ACTIVE_SQL } from './services/subscriptions.js';
import { FAQ_CATEGORIES } from '../../shared/faq.js';
import { resolveProductField } from '../../shared/localizedProduct.js';

let rendererPromise;

/** 按需加载构建后的 SSR bundle，服务重启后自动使用新产物。 */
function loadRenderer(ssrEntry) {
  if (!rendererPromise) rendererPromise = import(pathToFileURL(ssrEntry).href);
  return rendererPromise;
}

function pageUrl(pathname) {
  return `${config.appUrl}${pathname}`;
}

/** 渲染首页、示例或已发布产品；无效追溯令牌返回真正的 404/noindex。 */
export async function renderPublicPage(req, res, { indexFile, ssrEntry }) {
  const template = fs.readFileSync(indexFile, 'utf8');
  const pathname = req.path === '/' ? '/' : req.path.replace(/\/$/, '');
  // 官网首页与 FAQ 固定中文；公开追溯页默认英语（仅 URL 显式指定时切换）
  const language = (pathname === '/' || pathname === '/faq') ? 'zh' : resolvePublicLanguage(req.query.lang);
  const copy = getSeoCopy(language);
  let data = null;
  let status = 200;
  let { title, description } = copy.home;
  let robots = 'index,follow';
  // 规范地址默认是主域名下的当前路径，短链接页面改成短链接本身
  let canonical = pageUrl(pathname);
  // 追溯页的规范地址：企业启用了企业域名时指向企业域名下的同一地址（平台域名下仍可访问）
  let traceCanonical = null;
  let jsonLd = {
    '@context': 'https://schema.org', '@type': 'WebSite', name: '硬蚂电池追溯查询服务平台', url: config.appUrl,
    publisher: { '@type': 'Organization', name: '硬蚂数字科技（深圳）有限公司', url: 'https://www.inmark-tech.com' },
  };

  if (pathname === '/faq') {
    ({ title, description } = copy.faq);
    jsonLd = {
      '@context': 'https://schema.org', '@type': 'FAQPage', url: pageUrl(pathname),
      mainEntity: FAQ_CATEGORIES.flatMap((category) => category.items.map((item) => ({
        '@type': 'Question', name: item.question,
        acceptedAnswer: { '@type': 'Answer', text: item.answer },
      }))),
    };
  } else if (pathname === '/demo') {
    ({ title, description } = copy.demo);
    robots = 'noindex,follow';
    jsonLd = null;
  } else if (pathname.startsWith('/trace/') || pathname.startsWith('/t/')) {
    try {
      // 只取中英 + 当前 URL 指定语言，其余语言由浏览器切换时按需请求
      let token = req.params.token;
      let shortLink = null;
      if (req.params.traceId) {
        // 短链接：找到这张普通二维码后按它渲染，地址栏保持短链接不变
        const trace = await resolveShortLinkTrace(query, req.params.companyId, req.params.productId, req.params.traceId);
        if (!trace) throw new HttpError(404, '短链接不存在或未开启');
        token = trace.token;
        const { shortLinkOrigin } = await domainSettingsByCompanyId(query, Number(req.params.companyId));
        shortLink = { companyId: Number(req.params.companyId), productId: Number(req.params.productId), traceId: Number(req.params.traceId), url: shortLinkUrl(req.params.companyId, trace.product_id, trace.id, shortLinkOrigin) };
        // 短链接页面的规范地址是短链接本身，而不是主域名下的同一路径
        canonical = shortLink.url;
        traceCanonical = canonical;
      }
      data = await getPublicTraceData(token, language);
      if (!shortLink) {
        const { traceOrigin } = await domainSettingsByCompanyId(query, await traceCompanyId(query, token));
        traceCanonical = `${traceOrigin}/trace/${token}`;
        canonical = traceCanonical;
      }
      if (shortLink) data = { ...data, trace: { ...data.trace, shortLink } };
      const { product: p, company: c } = data;
      // 标题与结构化数据跟随首屏语言：外语优先取英文产品名/企业名，避免英文页出现中文占位
      const productName = resolveProductField(p, 'productName', language) || p.productName;
      const companyName = language === 'zh' ? c.name : c.nameEn || c.name;
      ({ title, description } = copy.trace({ productName, model: p.model, companyName }));
      jsonLd = {
        '@context': 'https://schema.org', '@type': 'Product', name: productName, model: p.model,
        category: p.category || 'Battery', manufacturer: { '@type': 'Organization', name: companyName },
        url: traceCanonical || pageUrl(pathname),
      };
    } catch (error) {
      if (error.status === 403) {
        // 试用到期且未开通会员：公开档案停止访问，首屏返回续费提示且不输出产品结构化数据
        status = 403;
        ({ title, description } = copy.subscriptionExpired);
      } else if (error.status === 404) {
        status = 404;
        ({ title, description } = copy.unavailable);
      } else {
        throw error;
      }
      robots = 'noindex,nofollow';
      jsonLd = null;
    }
  }

  let appHtml = '';
  let criticalCss = '';
  if (status === 200) {
    // 服务端渲染出错时不让整个请求 500：改为输出不带首屏内容的页面外壳，由浏览器端渲染
    //（浏览器端如果同样出错，会由页面的错误边界显示提示，而不是白屏）
    try {
      const { render, criticalStyles } = await loadRenderer(ssrEntry);
      appHtml = render({ url: req.originalUrl, data, language });
      criticalCss = criticalStyles.global + (pathname === '/' || pathname === '/faq' ? criticalStyles.landing : '') + (pathname === '/faq' ? criticalStyles.faq : '');
    } catch (error) {
      console.error(`[ssr] ${req.originalUrl} 服务端渲染失败，改为浏览器端渲染：`, error);
    }
  }
  const seoHead = createSeoHead({ title, description, url: canonical, robots, type: data ? 'product' : 'website', image: data?.company?.logoUrl || '', siteName: copy.siteName, keywords: copy.keywords, jsonLd });
  const head = `${seoHead}${criticalCss ? `\n    <style data-ssr-critical>${criticalCss}</style>` : ''}`;
  const html = renderSsrHtml(template, {
    appHtml, title, description, language, head,
    state: status === 200 ? { data, language } : null,
  });
  res.status(status).set('Cache-Control', 'no-cache, no-store, must-revalidate').type('html').send(html);
}

/** 输出搜索引擎 robots 指令。 */
export function robotsTxt() {
  return `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /dashboard\nDisallow: /products\nDisallow: /templates\nDisallow: /traces\nDisallow: /members\nDisallow: /api/\n\nSitemap: ${config.appUrl}/sitemap.xml\n`;
}

/** 输出首页及全部有效公开产品的动态 sitemap。 */
export async function sitemapXml() {
  const rows = await query(
    `SELECT t.token,p.updated_at FROM traces t
     JOIN products p ON p.id=t.product_id AND p.status='published' AND p.deleted_at IS NULL AND t.deleted_at IS NULL
     JOIN companies c ON c.id=t.company_id AND c.status='active' AND ${SUBSCRIPTION_PUBLIC_ACTIVE_SQL} ORDER BY t.id`);
  const urls = [
    `  <url><loc>${config.appUrl}/</loc></url>`,
    `  <url><loc>${config.appUrl}/guide</loc></url>`,
    `  <url><loc>${config.appUrl}/faq</loc></url>`,
  ];
  for (const row of rows) {
    const lastmod = row.updated_at ? `<lastmod>${String(row.updated_at).slice(0, 10)}</lastmod>` : '';
    urls.push(`  <url><loc>${config.appUrl}/trace/${encodeURIComponent(row.token)}</loc>${lastmod}</url>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}
