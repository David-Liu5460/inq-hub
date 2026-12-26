import axios from 'axios';
import { message } from 'antd';

const api = axios.create({ baseURL: '/api', timeout: 60000, withCredentials: true });

// 登录态改由 HttpOnly Cookie 承载后，清理旧版留在本地存储里的明文令牌。
// 该模块也会被打进 SSR 包在 Node 里执行（没有 localStorage），必须限定浏览器环境。
if (typeof window !== 'undefined') {
  ['bp_token', 'bp_impersonator_token'].forEach((key) => localStorage.removeItem(key));
}

const readCookie = (name) => {
  const hit = document.cookie.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  if (!hit) return '';
  try { return decodeURIComponent(hit.slice(name.length + 1)); } catch { return ''; }
};

api.interceptors.request.use((config) => {
  // 登录态在 HttpOnly Cookie 里随同源请求自动携带，脚本读不到令牌；
  // 写请求附带 CSRF 双提交令牌（可读 Cookie 与请求头一致才通过）
  const csrf = readCookie('bp_csrf');
  if (csrf) config.headers['x-csrf-token'] = csrf;
  const companyId = localStorage.getItem('bp_company');
  if (companyId) config.headers['x-company-id'] = companyId;
  return config;
});

// 最近一次服务端响应分配的 Trace-ID：前端行为日志带上它，就能与触发它的请求串进同一条链路
let lastTraceId = '';

api.interceptors.response.use((response) => {
  const traceId = response.headers?.['x-trace-id'];
  if (traceId) lastTraceId = traceId;
  return response.data;
}, (error) => {
  const data = error.response?.data;
  if (error.response?.status === 401 && !error.config.url.includes('/auth/login')) {
    window.dispatchEvent(new Event('bp:unauthorized'));
  }
  if (!error.config.silent) message.error(data?.message || (error.code === 'ECONNABORTED' ? '请求超时，请重试' : '网络连接失败'));
  return Promise.reject(Object.assign(error, { friendlyMessage: data?.message, details: data?.details }));
});

/**
 * 上报前端行为日志（如点击「根据化学体系填充材料」、放弃未保存修改、页面异常）。
 * 失败静默，绝不影响业务交互；带上最近一次 Trace-ID 便于在日志页按链路还原操作前后经过。
 */
export function reportClientEvent(event, messageText = '', detail = {}) {
  if (typeof window === 'undefined') return;
  const headers = lastTraceId ? { 'x-trace-id': lastTraceId } : {};
  void api.post('/client-logs', { events: [{ event, message: messageText, detail }] }, { silent: true, timeout: 8000, headers }).catch(() => {});
}

/**
 * 下载文件（Excel、模板等）。不用上面的 axios 实例：出错时响应体是 JSON 而不是文件，
 * 这里把服务端给出的原因读出来提示（例如「二维码图片超过单次导出上限」），避免把错误说明存成一个打不开的文件。
 */
export async function downloadFile(url, filename) {
  const companyId = localStorage.getItem('bp_company');
  const response = await fetch(`/api${url}`, { headers: companyId ? { 'x-company-id': companyId } : {} });
  if (!response.ok) {
    let reason = `下载失败（${response.status}），请稍后重试`;
    try { reason = (await response.json()).message || reason; } catch { /* 错误体不是 JSON 时用默认提示 */ }
    message.error(reason);
    throw new Error(reason);
  }
  const blob = await response.blob();
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = href;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(href);
}

export default api;
