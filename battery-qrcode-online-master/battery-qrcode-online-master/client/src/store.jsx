import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import api from './api';

const AppContext = createContext(null);

export function AppProvider({ children }) {
  const [user, setUser] = useState(null);
  const [companies, setCompanies] = useState([]);
  const [company, setCompanyState] = useState(null);
  // 登录态在 HttpOnly Cookie 里，本地无法判断是否已登录，首屏一律向服务端确认
  const [loading, setLoading] = useState(true);
  const [unread, setUnread] = useState(0);
  // 管理员免登了已封禁的账号：/auth/me 返回的封禁信息（含免登标记与封禁原因），登录页据此显示封禁提示和「返回系统管理员」
  const [bannedImpersonation, setBannedImpersonation] = useState(null);

  const setCompany = useCallback((value) => {
    setCompanyState(value);
    if (value?.id) localStorage.setItem('bp_company', String(value.id));
    else localStorage.removeItem('bp_company');
  }, []);

  const loadProfile = useCallback(async () => {
    // 未登录 / 会话过期时 /auth/me 返回 401，拦截器会广播 bp:unauthorized，这里只需把状态清空
    try {
      const data = await api.get('/auth/me', { silent: true });
      setBannedImpersonation(null);
      setUser(data.user);
      setCompanies(data.companies);
      const saved = Number(localStorage.getItem('bp_company'));
      setCompany(data.companies.find((item) => item.id === saved) || data.companies[0] || null);
      api.get('/auth/notifications?pageSize=1', { silent: true })
        .then((notices) => setUnread(notices.unread))
        .catch((error) => console.warn('站内信未读数加载失败', error));
      return data.companies;
    } catch (error) {
      console.warn('用户资料加载失败', error);
      // 只有服务端确认是「管理员免登的已封禁账号」时才记下，普通登录失败仍按未登录处理
      setBannedImpersonation(error?.details?.impersonating ? error.details : null);
      setUser(null); setCompanies([]); setCompany(null);
      return [];
    } finally { setLoading(false); }
  }, [setCompany]);

  useEffect(() => { loadProfile(); }, [loadProfile]);
  useEffect(() => {
    const logout = () => { setUser(null); setCompanies([]); setCompany(null); setLoading(false); };
    window.addEventListener('bp:unauthorized', logout);
    return () => window.removeEventListener('bp:unauthorized', logout);
  }, [setCompany]);

  const login = useCallback(async (credentials) => {
    // 登录成功后服务端已通过 Set-Cookie 下发 HttpOnly 会话
    const data = await api.post('/auth/login', credentials);
    setUser(data.user);
    await loadProfile();
    return data;
  }, [loadProfile]);

  const logout = useCallback(async () => {
    // HttpOnly Cookie 只能由服务端清除；清理失败也不影响本地退出
    try { await api.post('/auth/logout', {}, { silent: true }); } catch { /* 忽略 */ }
    setUser(null); setCompanies([]); setCompany(null);
  }, [setCompany]);

  /** 退出免登、换回管理员身份（服务端按免登令牌里的管理员标识重新签发登录态），并回到系统管理。 */
  const exitImpersonation = useCallback(async () => {
    await api.post('/auth/exit-impersonation', {}, { silent: true });
    localStorage.removeItem('bp_company');
    window.location.replace('/admin');
  }, []);

  // 整页编辑场景（产品编辑抽屉等）打开时置为 true：后台布局据此自动收起主菜单，关闭后恢复
  const [focusLayout, setFocusLayout] = useState(false);
  const value = useMemo(() => ({ user, companies, company, setCompany, loading, unread, setUnread, login, logout, reload: loadProfile, bannedImpersonation, exitImpersonation, focusLayout, setFocusLayout }),
    [user, companies, company, setCompany, loading, unread, login, logout, loadProfile, bannedImpersonation, exitImpersonation, focusLayout]);
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export const useApp = () => useContext(AppContext);
// 订阅到期后产品内容只读，写类权限在前端一并收敛，避免按钮可点却被后端拒绝。
// leads / members / profile 属于查看与账号设置，不受影响。
const writePermissions = new Set(['edit', 'publish', 'delete']);
export const can = (company, permission) => company
  && !(company.subscriptionExpired && writePermissions.has(permission))
  && (['owner', 'admin'].includes(company.role) || company.permissions?.includes(permission));
