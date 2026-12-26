import React, { useEffect, useState } from 'react';
import { Alert, Avatar, Badge, Button, Drawer, Dropdown, Layout, Menu, message, Tag, Tooltip } from 'antd';
import SelectMenu from './SelectMenu';
import PageErrorBoundary from './ErrorBoundary';
import { BarChartOutlined, BellOutlined, BookOutlined, BugOutlined, CloseOutlined, ControlOutlined, DashboardOutlined, DeploymentUnitOutlined, FileTextOutlined, HistoryOutlined, LogoutOutlined, MailOutlined, MenuFoldOutlined, MenuOutlined, MenuUnfoldOutlined, PlusOutlined, ProductOutlined, QrcodeOutlined, RobotOutlined, RollbackOutlined, SafetyCertificateOutlined, TagOutlined, TeamOutlined } from '@ant-design/icons';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { can, useApp } from '../store';
import api from '../api';
import CompanyModal from './CompanyModal';
import PlanModal from './PlanModal';
import { hasSeenPlanPopupToday, isCompanyOwner, isUnpaidCompany, markPlanPopupShown } from '../../../shared/billing.js';

const { Sider, Header, Content } = Layout;

export default function AdminLayout() {
  const { user, companies, company, setCompany, unread, logout, focusLayout } = useApp();
  // 用户自己选择的收起 / 展开；整页编辑场景的自动收起不改变它
  const [userCollapsed, setUserCollapsed] = useState(false);
  // 整页编辑场景（标签排版页、产品编辑抽屉）里，用户手动把菜单重新展开后为 true
  const [focusExpanded, setFocusExpanded] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [companyOpen, setCompanyOpen] = useState(false);
  const [planPopupOpen, setPlanPopupOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const companyAdmin = company && ['owner', 'admin'].includes(company.role);
  const superuser = Boolean(user.isSuperuser);
  // 免登身份由服务端根据令牌载荷判定（HttpOnly Cookie 下浏览器读不到令牌）
  const impersonating = Boolean(user?.impersonating);
  // 未付费企业的创建人每天首次进入工作台看一次价格方案；创建企业后的强制弹窗写入同一标记，避免连弹两次
  useEffect(() => {
    if (!company?.id || !user?.id || !isCompanyOwner(company) || !isUnpaidCompany(company)) return;
    const target = { userId: user.id, companyId: company.id };
    if (hasSeenPlanPopupToday(target)) return;
    markPlanPopupShown(target);
    setPlanPopupOpen(true);
  }, [company?.id, company?.role, company?.plan_code, company?.subscriptionExpired, user?.id]);
  const showPlanPopup = (companyId) => {
    markPlanPopupShown({ userId: user?.id, companyId });
    setPlanPopupOpen(true);
  };
  const returnToAdmin = async () => {
    // 服务端按免登令牌载荷换回管理员自己的身份，并重写 Cookie
    try {
      await api.post('/auth/exit-impersonation', {}, { silent: true });
    } catch (error) {
      message.error(error.friendlyMessage || '返回系统管理员失败，请重新登录');
      return;
    }
    localStorage.removeItem('bp_company');
    window.location.replace('/admin');
  };
  const items = [
    ...(superuser ? [
      { key: '/admin', icon: <ControlOutlined />, label: '系统管理' },
      { key: '/admin/remote-logs', icon: <BugOutlined />, label: '远程日志' },
    ] : []),
    ...(company ? [
      { key: '/dashboard', icon: <DashboardOutlined />, label: '工作台' },
      { key: '/products', icon: <ProductOutlined />, label: '产品信息' },
      { key: '/templates', icon: <FileTextOutlined />, label: '产品模板' },
      // 安全与合规的企业配置整页都需要「编辑信息」权限（接口同样限制）
      ...(can(company, 'edit') ? [{ key: '/compliance', icon: <SafetyCertificateOutlined />, label: '安全与合规' }, { key: '/doc-config', icon: <FileTextOutlined />, label: 'DoC 统一配置' }] : []),
      { key: '/labels', icon: <TagOutlined />, label: '标签管理' },
      { key: '/traces', icon: <BarChartOutlined />, label: '访问统计' },
      { key: '/serial-ranges', icon: <QrcodeOutlined />, label: '一池一码号段' },
      { key: '/dynamic-records', icon: <HistoryOutlined />, label: '使用后档案' },
      { key: '/data-transfers', icon: <SafetyCertificateOutlined />, label: '数据出境授权' },
      ...(can(company, 'leads') ? [{ key: '/leads', icon: <MailOutlined />, label: '线索收集' }] : []),
      ...(companyAdmin ? [{ key: '/members', icon: <TeamOutlined />, label: '成员与企业' }] : []),
      // AI 访问令牌：管理员默认可见，其它成员需被授予「AI 访问令牌」权限
      ...(can(company, 'api_tokens') ? [{ key: '/api-tokens', icon: <RobotOutlined />, label: 'AI 访问令牌' }] : []),
      { type: 'divider' },
      { key: '/guide', icon: <BookOutlined />, label: '使用教程' },
    ] : []),
  ];
  const selectCompany = (id) => setCompany(companies.find((item) => item.id === id));
  // 排版页是标签管理的子页面，菜单高亮仍落在「标签管理」
  const activeMenuKey = location.pathname.startsWith('/labels/') ? '/labels' : location.pathname;
  // 进入整页编辑场景（标签排版页、产品编辑抽屉）时自动收起主菜单，把宽度让给编辑区；
  // 离开后恢复用户原来的选择。在编辑场景里仍可手动重新展开
  const focusMode = focusLayout || location.pathname === '/labels/designer';
  const collapsed = focusMode ? !focusExpanded : userCollapsed;
  const toggleCollapsed = () => {
    if (focusMode) setFocusExpanded(!focusExpanded);
    else setUserCollapsed(!userCollapsed);
  };

  if (!company && !superuser) return (
    <div className="onboarding">
      <div className="brand brand-dark"><span className="brand-mark">B</span><span>硬蚂电池追溯</span></div>
      <div className="onboarding-card"><DeploymentUnitOutlined /><h1>从您的企业空间开始</h1><p>创建企业后即可维护电池产品、邀请成员并生成法规追溯二维码。</p><Button type="primary" size="large" icon={<PlusOutlined />} onClick={() => setCompanyOpen(true)}>创建企业</Button>{impersonating && <Button icon={<RollbackOutlined />} onClick={returnToAdmin}>返回系统管理员</Button>}<Button type="text" onClick={logout}>退出登录</Button></div>
      <CompanyModal open={companyOpen} onClose={() => setCompanyOpen(false)} onCreated={showPlanPopup} onboarding />
      <PlanModal open={planPopupOpen} onClose={() => setPlanPopupOpen(false)} />
    </div>
  );

  return (
    <Layout className={`admin-shell${collapsed ? ' is-collapsed' : ''}`}>
      <Sider width={236} collapsed={collapsed} collapsedWidth={76} className="admin-sider" breakpoint="lg">
        <Link to="/" className="brand" aria-label="返回首页"><span className="brand-mark">B</span>{!collapsed && <span>硬蚂电池追溯</span>}</Link>
        <div className="sider-caption">{!collapsed ? '电池法规追溯服务' : 'BP'}</div>
        <Menu theme="dark" mode="inline" selectedKeys={[activeMenuKey]} items={items} onClick={({ key }) => navigate(key)} />
        <div className="sider-foot">{!collapsed && <span>EU Battery Regulation</span>}<b>2023 / 1542</b></div>
      </Sider>
      <Layout>
        <Header className="admin-header">
          <Button className="mobile-menu-button" type="text" icon={mobileOpen ? <CloseOutlined /> : <MenuOutlined />} aria-label={mobileOpen ? '关闭导航菜单' : '打开导航菜单'} onClick={() => setMobileOpen(!mobileOpen)} />
          <Button className="desktop-menu-button" type="text" aria-label={collapsed ? '展开主菜单' : '收起主菜单'} icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />} onClick={toggleCollapsed} />
          <div className="header-spacer" />
          {impersonating && <Tooltip title="返回系统管理员"><Button className="impersonation-return" icon={<RollbackOutlined />} aria-label="返回系统管理员" onClick={returnToAdmin}><span>返回系统管理员</span></Button></Tooltip>}
          {company ? <SelectMenu className="company-select" value={company.id} onChange={selectCompany} options={companies.map((item) => ({ value: item.id, label: item.name }))} /> : <Tag color="gold" className="global-admin-tag">全局管理视图</Tag>}
          <Dropdown menu={{ items: [{ key: 'create', icon: <PlusOutlined />, label: '创建新企业', onClick: () => setCompanyOpen(true) }, { type: 'divider' }, { key: 'logout', icon: <LogoutOutlined />, label: '退出登录', onClick: logout }] }} placement="bottomRight">
            <div className="user-chip"><Avatar>{user.name?.slice(0, 1).toUpperCase()}</Avatar><span>{user.name}</span></div>
          </Dropdown>
          <Badge count={unread} size="small"><Button type="text" icon={<BellOutlined />} onClick={() => navigate('/notifications')} /></Badge>
        </Header>
        <Content className="admin-content">{company?.subscriptionExpired && <Alert type="warning" showIcon message="企业订阅已到期" description={company.plan_code && company.plan_code !== 'trial'
          ? `企业会员已于 ${String(company.plan_expires_at).replace('T', ' ').slice(0, 16)} 到期。已开通会员的企业公开档案、二维码与附件不受影响，仍可正常访问；您仍可登录查看产品，但产品信息当前为只读，不能新增或修改产品、不能发布新版本。续费后自动恢复编辑。`
          : `免费试用已于 ${String(company.plan_expires_at).replace('T', ' ').slice(0, 16)} 到期。试用到期后已发布的公开档案、二维码与附件暂停访问，扫码将看到到期提示；您仍可登录查看产品，但产品信息当前为只读，不能新增或修改产品、不能发布新版本。开通会员后公开页自动恢复，编辑权限同步恢复。`} style={{ marginBottom: 16 }} />}<PageErrorBoundary><Outlet /></PageErrorBoundary></Content>
      </Layout>
      <CompanyModal open={companyOpen} onClose={() => setCompanyOpen(false)} onCreated={showPlanPopup} />
      <PlanModal open={planPopupOpen} onClose={() => setPlanPopupOpen(false)} />
      <Drawer className="admin-mobile-drawer" title="导航菜单" placement="left" width={268} open={mobileOpen} onClose={() => setMobileOpen(false)} closeIcon={false}>
        <Menu mode="inline" selectedKeys={[activeMenuKey]} items={items} onClick={({ key }) => { setMobileOpen(false); navigate(key); }} />
      </Drawer>
    </Layout>
  );
}
