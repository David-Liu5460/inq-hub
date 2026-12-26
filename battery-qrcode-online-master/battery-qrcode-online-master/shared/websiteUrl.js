/** 规范企业网站地址：缺失协议头时自动补 https://，并拦截非 HTTP(S) 链接。 */
export function normalizeWebsiteUrl(input) {
  const value = String(input ?? '').trim();
  if (!value || value.length > 500 || /\s/.test(value)) return '';

  let candidate;
  if (/^https?:\/\//i.test(value)) candidate = value;
  else if (value.startsWith('//')) candidate = `https:${value}`;
  else if (/^[a-z][a-z\d+.-]*:/i.test(value)) {
    // 非 HTTP(S) 伪协议一律拒绝；但「域名:端口」是合法裸地址，需放行
    if (!/^[a-z\d.-]+:\d+(?:[/?#]|$)/i.test(value)) return '';
    candidate = `https://${value}`;
  } else candidate = `https://${value}`;

  try {
    const url = new URL(candidate);
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password) return '';
    // hostname 必须含字母：new URL 会把 https://123 解析成 0.0.0.123，纯数字不是合法企业网站
    if (!/[a-z]/i.test(url.hostname)) return '';
    // 必须是含点的域名或 localhost，避免 trace 之类的站内词被当成外链
    if (!url.hostname.includes('.') && url.hostname !== 'localhost') return '';
    const path = url.pathname === '/' ? '' : url.pathname;
    return `${url.protocol}//${url.host}${path}${url.search}${url.hash}`;
  } catch {
    return '';
  }
}

/** 保存企业资料时使用：空值允许清空；有内容但格式非法时明确报错。 */
export function normalizeWebsiteInput(input, HttpError) {
  const raw = String(input ?? '').trim();
  if (!raw) return null;
  const website = normalizeWebsiteUrl(raw);
  if (!website) throw new HttpError(400, '企业网站地址无效，请填写有效域名或 http(s):// 开头的地址');
  return website;
}
