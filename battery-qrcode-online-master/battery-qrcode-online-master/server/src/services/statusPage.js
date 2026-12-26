import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const templateFile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../static/status.html');

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

const ICONS = {
  // lucide wrench / triangle-alert（stroke-width 在 svg 上统一指定）
  wrench: '<svg viewBox="0 0 24 24" fill="none" stroke="#2a6b3a" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>',
  alert: '<svg viewBox="0 0 24 24" fill="none" stroke="#b4541c" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>',
};

/** 系统状态页：维护中 / 服务异常。纯静态 HTML，不依赖前端构建与数据库。 */
export function renderStatusPage({ title, description, descriptionEn = '', icon = 'alert', reloadSeconds = 0, showHome = true }) {
  const template = fs.readFileSync(templateFile, 'utf8');
  const extraHead = reloadSeconds > 0 ? `<meta http-equiv="refresh" content="${Math.floor(reloadSeconds)}">` : '';
  const actions = [
    ...(reloadSeconds > 0 ? [] : [`<a class="btn primary" href="javascript:location.reload()" rel="nofollow">刷新重试</a>`]),
    ...(showHome ? ['<a class="btn secondary" href="/" rel="nofollow">返回首页</a>'] : []),
  ].join('');
  // 占位符在模板中可能出现多次（如 title 同时用于 <title> 与 <h1>），必须全局替换；
  // 用函数形式替换，避免内容里的 $& 等特殊序列被当作替换模式
  const fill = (template, name, value) => template.replaceAll(`{{${name}}}`, () => value);
  return Object.entries({
    title: escapeHtml(title),
    extraHead,
    icon: ICONS[icon] || ICONS.alert,
    description: escapeHtml(description),
    descriptionEn: escapeHtml(descriptionEn),
    actions,
  }).reduce((html, [name, value]) => fill(html, name, value), template);
}

export const MAINTENANCE_PAGE = () => renderStatusPage({
  title: '系统升级中',
  description: '平台正在进行版本升级，暂停访问，通常几分钟内完成。页面会自动刷新，升级完成后立即恢复。',
  descriptionEn: 'The platform is being upgraded and will be back shortly. This page refreshes automatically.',
  icon: 'wrench',
  reloadSeconds: 15,
  showHome: false,
});

export const ERROR_PAGE = () => renderStatusPage({
  title: '页面暂时无法打开',
  description: '页面没有正常加载出来，请刷新重试。如果反复出现，请联系平台管理员。',
  descriptionEn: 'The page failed to load. Please refresh, or contact the platform administrator if it persists.',
  icon: 'alert',
  reloadSeconds: 0,
  showHome: true,
});
