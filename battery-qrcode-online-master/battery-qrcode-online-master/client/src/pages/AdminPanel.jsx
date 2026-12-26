import React, { useCallback, useEffect, useState } from 'react';
import { Button, Image, Input, InputNumber, Modal, Pagination, Popover, Segmented, Space, Switch, Table, Tabs, Tag, Tooltip, message } from 'antd';
import SelectMenu from '../components/SelectMenu';
import { ApartmentOutlined, CheckCircleOutlined, ControlOutlined, CopyOutlined, CreditCardOutlined, CrownOutlined, DatabaseOutlined, DownloadOutlined, EyeOutlined, FileDoneOutlined, LinkOutlined, LockOutlined, LoginOutlined, PrinterOutlined, ProductOutlined, QrcodeOutlined, SearchOutlined, ShopOutlined, StopOutlined, TeamOutlined, WalletOutlined } from '@ant-design/icons';
import api, { downloadFile } from '../api';
import { PREMIUM_PRICE, PREMIUM_PERMANENT_INPUT, isPremiumPermanent } from '../../../shared/premium.js';
import { AGREEMENT_REVIEW_STATUS_LABELS } from '../../../shared/serviceAgreement.js';
import { useApp } from '../store';
import PasswordResetModal from '../components/PasswordResetModal';
import PlanGroupModal from '../components/PlanGroupModal';
import ProductPreviewModal from '../components/ProductPreviewModal';
import PaymentProofPanel, { PROOF_STATUS, ProofScreenshots, proofMoney, proofTime } from '../components/PaymentProofPanel';
import BackupRestorePanel from '../components/BackupRestorePanel';
import { AgreementFrame, printAgreement } from '../components/ServiceAgreementPanel';
import useStickyTab from '../utils/useStickyTab';

function usePagedData(endpoint) {
  const [data, setData] = useState({ items: [], total: 0 });
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState({ page: 1, pageSize: 10, keyword: '', status: undefined });
  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await api.get(endpoint, { params: query })); }
    finally { setLoading(false); }
  }, [endpoint, query]);
  useEffect(() => { load(); }, [load]);
  return { data, loading, query, setQuery, load };
}

function reasonAction({ title, content, okText = '确认', danger = true, requireReason = true, onSubmit }) {
  let reason = '';
  Modal.confirm({
    title,
    content: <div><p className="modal-intro">{content}</p>{requireReason && <Input.TextArea rows={3} placeholder="请填写原因（将保留在管理记录中）" onChange={(event) => { reason = event.target.value; }} />}</div>,
    okText,
    okButtonProps: { danger },
    onOk: async () => {
      if (requireReason && !reason.trim()) { message.warning('请填写原因'); return Promise.reject(); }
      await onSubmit(reason.trim());
      message.success('操作已完成');
    },
  });
}

/** 筛选栏：关键词 + 状态；extra 为状态后面追加的筛选项（如企业的服务状态）。 */
function Filters({ query, setQuery, placeholder, statusOptions, extra = null }) {
  return <div className="filter-bar"><Input allowClear prefix={<SearchOutlined />} placeholder={placeholder} value={query.keyword} onChange={(event) => setQuery({ ...query, keyword: event.target.value, page: 1 })} /><SelectMenu allowClear placeholder="全部状态" style={{ width: 150 }} value={query.status} onChange={(status) => setQuery({ ...query, status, page: 1 })} options={statusOptions} />{extra}</div>;
}

const pagination = (query, setQuery, total) => ({ current: query.page, pageSize: 10, total, showSizeChanger: false, showTotal: (value) => `共 ${value} 条`, onChange: (page) => setQuery({ ...query, page }) });
const statusOptions = [{ value: 'active', label: '正常' }, { value: 'banned', label: '已封禁' }];
// 企业「服务状态」筛选：找出快到期、已到期或还没设置套餐的企业
const PLAN_STATE_OPTIONS = [
  { value: 'active', label: '服务中' }, { value: 'expiring', label: '7 天内到期' },
  { value: 'expired', label: '已到期' }, { value: 'none', label: '未设置套餐' },
];
// 账号「加入企业」列：企业内角色
const ROLE_LABEL = { owner: '创建人', admin: '管理员', member: '成员' };
const ROLE_COLOR = { owner: 'gold', admin: 'blue', member: 'default' };
const planOptions = [
  { value: 'trial', label: '免费试用' }, { value: 'monthly', label: '包月会员 · 400 元' },
  { value: 'yearly', label: '包年会员 · 4,000 元' }, { value: 'three_year', label: '三年会员 · 10,000 元' },
  { value: 'five_year', label: '五年会员 · 12,000 元' },
  { value: 'lifetime_free', label: '永久免费（SVIP）' },
];
const premiumOptions = [
  { value: 'none', label: '未加购', description: '不开放高级功能' },
  { value: 'yearly', label: '年费', description: `${PREMIUM_PRICE} 元/年，按到期时间开通` },
  { value: 'permanent', label: '永久免费', description: '长期开通，不发送到期提醒' },
];
const planLabel = (value) => planOptions.find((item) => item.value === value)?.label || '未设置';
const money = (value) => Number(value || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const toDateTimeInput = (value) => value ? String(value).replace(' ', 'T').slice(0, 16) : '';
const formatDateTimeInput = (date) => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
function quickPlan(planCode, currentExpiry) {
  if (planCode === 'lifetime_free') return { planCode, planExpiresAt: '' };
  const now = new Date();
  const previous = currentExpiry ? new Date(currentExpiry) : null;
  const target = planCode !== 'trial' && previous > now ? previous : now;
  if (planCode === 'trial') target.setDate(target.getDate() + 7);
  else {
    const months = { monthly: 1, yearly: 12, three_year: 36, five_year: 60 }[planCode];
    const day = target.getDate();
    target.setDate(1); target.setMonth(target.getMonth() + months);
    target.setDate(Math.min(day, new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()));
  }
  return { planCode, planExpiresAt: formatDateTimeInput(target) };
}

/**
 * 以目标账号的身份进入工作台。指定 companyId 时直接进入该企业（从企业列表下钻免登）；
 * 不指定则沿用原行为，进入该账号的默认企业。当前管理员会话保留，可通过「返回系统管理员」恢复。
 */
async function enterAsAccount(targetId, companyId) {
  // 免登令牌由服务端写入 HttpOnly Cookie（载荷里带发起管理员 id），「返回系统管理员」时再换回，浏览器不再保存管理员自己的令牌
  await api.post(`/admin/users/${targetId}/impersonate`);
  if (companyId) localStorage.setItem('bp_company', String(companyId));
  else localStorage.removeItem('bp_company');
  window.location.replace('/dashboard');
}
/** 免登确认弹窗；content 可按入口说明将进入哪家企业。 */
const confirmImpersonate = ({ email, content, onOk }) => Modal.confirm({
  title: `免登账号 ${email}？`,
  content,
  okText: '确认免登',
  onOk,
});

function Users() {
  const { user } = useApp();
  const state = usePagedData('/admin/users');
  const { data, loading, query, setQuery, load } = state;
  const [impersonatingId, setImpersonatingId] = useState(null);
  const [resetTarget, setResetTarget] = useState(null);
  const impersonate = (record) => confirmImpersonate({
    email: record.email,
    content: record.status === 'banned'
      ? '该账号已被封禁。免登后看到的是它访问系统时被拒绝的封禁提示，可确认封禁已生效；点击“返回系统管理员”恢复当前管理员会话。'
      : '将以此账号的身份和权限进入工作台。免登期间可通过右上角“返回系统管理员”恢复当前管理员会话。',
    onOk: async () => {
      setImpersonatingId(record.id);
      try { await enterAsAccount(record.id); } finally { setImpersonatingId(null); }
    },
  });
  const changeStatus = (record, ban) => reasonAction({
    title: ban ? `封禁账号 ${record.email}` : `解封账号 ${record.email}`,
    content: ban ? '封禁后该账号的现有登录态会立即失效，且不能继续登录。其创建的企业不会被自动封禁。' : '解封后该账号可重新登录并访问其有效企业。',
    okText: ban ? '确认封禁' : '确认解封', danger: ban, requireReason: ban,
    onSubmit: async (reason) => { await api.put(`/admin/users/${record.id}/status`, { action: ban ? 'ban' : 'unban', reason }); load(); },
  });
  const submitReset = async (password) => {
    const result = await api.put(`/admin/users/${resetTarget.id}/password`, { password });
    message.success(result.message);
    setResetTarget(null);
    load();
  };
  // 设置 / 取消超级管理员：支持多个系统管理员；不能取消自己，也不能取消最后一位
  const toggleSuperuser = (record) => {
    const grant = !record.is_superuser;
    Modal.confirm({
      title: grant ? `将 ${record.email} 设为超级管理员？` : `取消 ${record.email} 的超级管理员身份？`,
      content: grant
        ? '超级管理员可以进入系统管理：审核付费凭证、设置企业套餐、免登普通账号、封禁账号等。请确认该账号可信。'
        : '取消后该账号立即失去系统管理权限（无需重新登录），其企业内的角色和权限不受影响。',
      okText: grant ? '确认设置' : '确认取消', okButtonProps: grant ? {} : { danger: true },
      onOk: async () => { const result = await api.put(`/admin/users/${record.id}/superuser`, { action: grant ? 'grant' : 'revoke' }); message.success(result.message); load(); },
    });
  };
  const columns = [
    { title: '账号', key: 'user', width: 250, render: (_, row) => <div className="product-cell"><b>{row.name}{Boolean(row.is_superuser) && <Tag color="gold" style={{ marginLeft: 8 }}>{row.is_root_superuser ? '主超级管理员' : '超级管理员'}</Tag>}</b><span>{row.email}</span></div> },
    { title: '手机 / 微信号', dataIndex: 'contact', width: 180, ellipsis: true, render: (value) => value || '—' },
    {
      title: '加入企业', key: 'companies', width: 280, render: (_, row) => {
        const companies = Array.isArray(row.companies) ? row.companies : [];
        if (!companies.length) return <span className="muted">未加入企业</span>;
        // 每家企业一个标签：企业名 + 企业内角色，多个企业逐行列出
        return <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
          {companies.map((item) => (
            <Tag key={item.id} color={ROLE_COLOR[item.role] || 'default'} style={{ marginInlineEnd: 0, maxWidth: '100%', display: 'inline-flex', alignItems: 'center' }} title={item.name}>
              <span style={{ display: 'inline-block', maxWidth: 190, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.name}</span>
              <span className="muted" style={{ marginLeft: 4, flex: 'none' }}>{ROLE_LABEL[item.role] || item.role}</span>
            </Tag>
          ))}
        </div>;
      },
    },
    { title: '状态', key: 'status', width: 110, render: (_, row) => <Tag color={row.status === 'active' ? 'green' : 'red'}>{row.status === 'active' ? '正常' : '已封禁'}</Tag> },
    { title: '封禁原因', dataIndex: 'ban_reason', ellipsis: true, render: (value) => value || '—' },
    { title: '注册时间', dataIndex: 'created_at', width: 160, render: (value) => String(value).replace('T', ' ').slice(0, 16) },
    { title: '操作', key: 'action', fixed: 'right', width: 180, render: (_, row) => {
      // 其他超级管理员的密码只有主超级管理员可重置（后端同样拦截）
      const canReset = !row.is_superuser || row.id === user.id || user.isRootSuperuser;
      // 封禁账号不能设为超级管理员；主超级管理员账号不能取消（后端同样拦截）
      const canToggleSuperuser = row.id !== user.id && !row.is_root_superuser && (row.is_superuser || row.status === 'active');
      // 主超级管理员账号不能被免登；其它超级管理员只有主超级管理员可以免登。已封禁的账号也可以免登，用来检查封禁效果
      const canImpersonate = row.id !== user.id && !row.is_root_superuser && (!row.is_superuser || user.isRootSuperuser);
      return <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {canReset && <Tooltip title="重置密码"><Button size="small" icon={<LockOutlined />} aria-label="重置密码" onClick={() => setResetTarget(row)} /></Tooltip>}
        {canToggleSuperuser && <Tooltip title={row.is_superuser ? '取消超级管理员' : '设为超级管理员'}>
          <Button size="small" icon={<CrownOutlined />} danger={Boolean(row.is_superuser)} aria-label={row.is_superuser ? '取消超级管理员' : '设为超级管理员'} onClick={() => toggleSuperuser(row)} />
        </Tooltip>}
        {canImpersonate && <Tooltip title="免登该账号"><Button size="small" icon={<LoginOutlined />} loading={impersonatingId === row.id} aria-label="免登该账号" onClick={() => impersonate(row)} /></Tooltip>}
        {!row.is_superuser && row.id !== user.id && <>
          <Tooltip title={row.status === 'active' ? '封禁账号' : '解除封禁'}>
            <Button size="small" danger={row.status === 'active'} aria-label={row.status === 'active' ? '封禁账号' : '解除封禁'} icon={row.status === 'active' ? <StopOutlined /> : <CheckCircleOutlined />} onClick={() => changeStatus(row, row.status === 'active')} />
          </Tooltip>
        </>}
      </div>;
    } },
  ];
  return <><Filters query={query} setQuery={setQuery} placeholder="搜索姓名或邮箱" statusOptions={statusOptions} /><div className="panel table-panel"><Table rowKey="id" loading={loading} columns={columns} dataSource={data.items} scroll={{ x: 1360 }} pagination={pagination(query, setQuery, data.total)} /></div>
    <PasswordResetModal
      open={Boolean(resetTarget)}
      title={`重置账号密码 · ${resetTarget?.email || ''}`}
      description="重置后该账号需使用新密码登录，请通过其他方式把新密码告知对方。"
      onCancel={() => setResetTarget(null)}
      onSubmit={submitReset}
    /></>;
}

const OVERVIEW_LIMIT = 50;
const PRODUCT_STATUS = { published: ['已发布', 'green'], pending: ['流程中', 'blue'], draft: ['草稿', 'default'] };

/**
 * 企业列表「成员 / 产品」列里的数字：鼠标悬停（或点击）时按需分页加载该企业的成员或产品明细。
 * 每页 10 条，弹层内可翻页；每次展开都从第 1 页重新请求，保证下钻看到的是最新数据。
 */
const HOVER_PAGE_SIZE = 10;
function HoverCount({ companyId, companyName, count, kind }) {
  const { user } = useApp();
  const [impersonatingId, setImpersonatingId] = useState(null);  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(false);
  const isMember = kind === 'members';
  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    // 翻页时保留上一页内容，弹层高度不突变，鼠标不会因为内容清空而落到弹层外
    setData((prev) => (page === 1 || !prev ? null : { ...prev, loading: true }));
    api.get(`/admin/companies/${companyId}/overview`, { params: { kind, page, pageSize: HOVER_PAGE_SIZE }, silent: true })
      .then((result) => { if (!cancelled) setData(result); })
      .catch(() => { if (!cancelled) setData({ items: [], total: 0, page }); });
    return () => { cancelled = true; };
  }, [open, companyId, kind, page]);
  const onOpenChange = (next) => { setOpen(next); if (next) setPage(1); };
  if (!count) return <span className="muted">0</span>;
  const list = data?.items || [];
  const total = Number(data?.total ?? count);
  const content = data == null
    ? '加载中…'
    : (list.length === 0
      ? '暂无数据'
      : <div className={`hover-list ${isMember ? 'is-members' : 'is-products'}`}>
        {list.map((item) => (isMember ? (
          <div key={item.id} className="hover-list-row">
            <b title={item.name}>{item.name}</b>
            <Tag color={ROLE_COLOR[item.role] || 'default'} style={{ marginInlineEnd: 0 }}>{ROLE_LABEL[item.role] || item.role}</Tag>
            <span className="hover-list-email" title={item.email}>{item.email}</span>
            {/* 免登：直接进入该企业。超级管理员和当前账号不可免登（后端同样拦截）；已封禁账号也可以免登，用来看封禁效果 */}
            {!item.is_superuser && item.id !== user.id && (
              <Button
                type="link" size="small" className="hover-list-action" icon={<LoginOutlined />} loading={impersonatingId === item.id}
                aria-label={`免登 ${item.name}`} onClick={() => confirmImpersonate({
                  email: item.email,
                  content: `将以此账号的身份和权限进入企业「${companyName}」的工作台。免登期间可通过右上角“返回系统管理员”恢复当前管理员会话。`,
                  onOk: async () => {
                    setImpersonatingId(item.id);
                    try { await enterAsAccount(item.id, companyId); } finally { setImpersonatingId(null); }
                  },
                })}
              >免登</Button>
            )}
          </div>
        ) : (
          <div key={item.id} className="hover-list-row">
            <b title={item.product_name}>{item.product_name || '未命名产品'}</b>
            <span className="hover-list-model" title={item.model}>{item.model}</span>
            {item.offline_at
              ? <Tag color="red" style={{ marginInlineEnd: 0 }}>强制下线</Tag>
              : <Tag color={(PRODUCT_STATUS[item.status] || PRODUCT_STATUS.draft)[1]} style={{ marginInlineEnd: 0 }}>{(PRODUCT_STATUS[item.status] || PRODUCT_STATUS.draft)[0]}</Tag>}
          </div>
        )))}
        {total > HOVER_PAGE_SIZE && <Pagination
          size="small" className="hover-list-pager" current={Number(data?.page) || page} total={total} pageSize={HOVER_PAGE_SIZE}
          showSizeChanger={false} showLessItems simple={{ readOnly: true }} onChange={setPage}
        />}
      </div>);
  return (
    <Popover
      open={open} onOpenChange={onOpenChange} trigger={['hover', 'click']} placement="bottomLeft"
      title={`${isMember ? '成员' : '产品'}（${data ? `共 ${total} 条` : count}）`} content={content}
    >
      <span className="hover-count" tabIndex={0}>{count}</span>
    </Popover>
  );
}

function Companies() {
  const state = usePagedData('/admin/companies');
  const { data, loading, query, setQuery, load } = state;
  const [planEditor, setPlanEditor] = useState(null);
  const [planSaving, setPlanSaving] = useState(false);
  const [groupTarget, setGroupTarget] = useState(null);
  // 正在保存「对公账户」开关的企业 id
  const [bankSaving, setBankSaving] = useState(null);
  // 对公收款账户默认不对任何企业公开，逐家企业开启；企业成员刷新页面后生效
  const toggleBankAccount = async (record, show) => {
    setBankSaving(record.id);
    try {
      const result = await api.put(`/admin/companies/${record.id}/bank-account`, { show });
      message.success(result.message || (show ? '已开启对公账户公开' : '已关闭对公账户公开'));
      load();
    } catch { /* 请求失败已由接口封装提示 */ } finally { setBankSaving(null); }
  };
  const changeStatus = (record, ban) => reasonAction({
    title: ban ? `封禁企业 ${record.name}` : `解封企业 ${record.name}`,
    content: ban ? '封禁后企业成员无法执行任何业务操作，该企业全部公开追溯页也会立即关闭。' : '解封后企业成员与已发布产品的公开访问将恢复。',
    okText: ban ? '确认封禁' : '确认解封', danger: ban, requireReason: ban,
    onSubmit: async (reason) => { await api.put(`/admin/companies/${record.id}/status`, { action: ban ? 'ban' : 'unban', reason }); load(); },
  });
  const savePlan = async () => {
    if (planEditor?.planCode !== 'lifetime_free' && !planEditor?.planExpiresAt) { message.warning('请选择服务到期时间'); return; }
    setPlanSaving(true);
    try {
      const result = await api.put(`/admin/companies/${planEditor.record.id}/plan`, {
        planCode: planEditor.planCode,
        planExpiresAt: planEditor.planExpiresAt,
        premiumExpiresAt: planEditor.premiumExpiresAt || '',
      });
      message.success(result.message || '企业服务时间已更新'); setPlanEditor(null); load();
    } finally { setPlanSaving(false); }
  };
  // 高级功能的三种状态由到期时间派生：空=未加购，2099 哨兵=永久免费，其余=按年付费
  const premiumMode = !planEditor?.premiumExpiresAt ? 'none' : (isPremiumPermanent(planEditor.premiumExpiresAt) ? 'permanent' : 'yearly');
  const changePremiumMode = (mode) => setPlanEditor((value) => {
    if (mode === 'none') return { ...value, premiumExpiresAt: '' };
    if (mode === 'permanent') return { ...value, premiumExpiresAt: PREMIUM_PERMANENT_INPUT };
    const current = value.premiumExpiresAt;
    return { ...value, premiumExpiresAt: !current || isPremiumPermanent(current) ? quickPlan('yearly', '').planExpiresAt : current };
  });
  const columns = [
    { title: '企业', key: 'company', width: 240, render: (_, row) => <div className="product-cell"><b>{row.name}</b><span>{row.name_en || '未填写英文名'}</span></div> },
    { title: '创建人', key: 'creator', width: 190, render: (_, row) => <div className="product-cell"><span>{row.creator_name}</span><small>{row.creator_email}</small></div> },
    {
      title: '成员 / 产品', key: 'counts', width: 130,
      // 两个数字都可悬停下钻：成员名单、产品列表
      render: (_, row) => <Space size={4}>
        <HoverCount companyId={row.id} companyName={row.name} count={Number(row.member_count) || 0} kind="members" />
        <span className="muted">/</span>
        <HoverCount companyId={row.id} count={Number(row.product_count) || 0} kind="products" />
      </Space>,
    },
    { title: '对公账户', key: 'bank_account', width: 100, render: (_, row) => (
      <Tooltip title={row.show_bank_account ? '已公开：该企业成员可在「付费凭证」和付费套餐的服务购买协议里看到对公收款账户，点击关闭' : '未公开：该企业成员看不到对公收款账户，点击开启'}>
        <Switch size="small" checked={Boolean(row.show_bank_account)} loading={bankSaving === row.id} aria-label="对公账户公开" onChange={(checked) => toggleBankAccount(row, checked)} />
      </Tooltip>
    ) },
    { title: '服务套餐', dataIndex: 'plan_code', width: 200, render: (value, row) => <Space size={4}>{value ? <Tag color={value === 'trial' ? 'gold' : value === 'lifetime_free' ? 'purple' : 'green'}>{planLabel(value)}</Tag> : '未设置'}{row.plan_group_id && <Tooltip title="已加入套餐共享组"><Tag color="cyan" style={{ marginInlineEnd: 0 }}>共享</Tag></Tooltip>}</Space> },
    { title: '服务到期', key: 'plan_expires_at', width: 160, render: (_, row) => row.plan_code === 'lifetime_free' ? <Tag color="purple">永久有效</Tag> : row.plan_expires_at ? String(row.plan_expires_at).replace('T', ' ').slice(0, 16) : '—' },
    { title: '高级功能', key: 'premium', width: 130, render: (_, row) => row.premium_expires_at ? (isPremiumPermanent(row.premium_expires_at) ? <Tag color="purple">永久有效</Tag> : <Tag color="geekblue">至 {String(row.premium_expires_at).replace('T', ' ').slice(0, 10)}</Tag>) : <Tag>未加购</Tag> },
    { title: '状态', dataIndex: 'status', width: 90, render: (value) => <Tag color={value === 'active' ? 'green' : 'red'}>{value === 'active' ? '正常' : '已封禁'}</Tag> },
    { title: '封禁原因', dataIndex: 'ban_reason', ellipsis: true, render: (value) => value || '—' },
    { title: '创建时间', dataIndex: 'created_at', width: 150, render: (value) => String(value).replace('T', ' ').slice(0, 16) },
    { title: '操作', key: 'action', fixed: 'right', width: 150, render: (_, row) => <div style={{ display: 'flex', gap: 8 }}>
      <Tooltip title="套餐与到期时间"><Button size="small" icon={<CreditCardOutlined />} aria-label="套餐与到期时间" onClick={() => setPlanEditor({ record: row, planCode: row.plan_code || 'trial', planExpiresAt: toDateTimeInput(row.plan_expires_at), premiumExpiresAt: toDateTimeInput(row.premium_expires_at) })} /></Tooltip>
      <Tooltip title="共享套餐（多家公司共用一份套餐）"><Button size="small" icon={<ApartmentOutlined />} aria-label="共享套餐" onClick={() => setGroupTarget(row)} /></Tooltip>
      <Tooltip title={row.status === 'active' ? '封禁企业' : '解除封禁'}>
        <Button size="small" danger={row.status === 'active'} aria-label={row.status === 'active' ? '封禁企业' : '解除封禁'} icon={row.status === 'active' ? <StopOutlined /> : <CheckCircleOutlined />} onClick={() => changeStatus(row, row.status === 'active')} />
      </Tooltip>
    </div> },
  ];
  return <><Filters query={query} setQuery={setQuery} placeholder="搜索企业或创建人邮箱" statusOptions={statusOptions}
    extra={<SelectMenu allowClear placeholder="全部服务状态" ariaLabel="服务状态筛选" style={{ width: 150 }} value={query.planState} onChange={(planState) => setQuery({ ...query, planState, page: 1 })} options={PLAN_STATE_OPTIONS} />} /><div className="panel table-panel"><Table rowKey="id" loading={loading} columns={columns} dataSource={data.items} scroll={{ x: 1600 }} pagination={pagination(query, setQuery, data.total)} /></div>
    <Modal title={`企业服务设置 · ${planEditor?.record?.name || ''}`} open={Boolean(planEditor)} onCancel={() => setPlanEditor(null)} onOk={savePlan} confirmLoading={planSaving} okText="保存服务设置" destroyOnHidden>
      <p className="modal-intro">可直接选择日期，也可快速设置。付费续期从当前时间与原到期时间中较晚者顺延；永久免费 SVIP 不发送续期提醒。</p>
      <div className="form-field"><label>服务套餐</label><SelectMenu style={{ width: '100%' }} value={planEditor?.planCode} onChange={(planCode) => setPlanEditor((value) => ({ ...value, planCode, planExpiresAt: planCode === 'lifetime_free' ? '' : value.planExpiresAt }))} options={planOptions} /></div>
      <div className="form-field"><label>快速设置</label><div className="plan-quick-actions">{[['trial', '7 天试用'], ['monthly', '顺延 1 个月'], ['yearly', '顺延 1 年'], ['three_year', '顺延 3 年'], ['five_year', '顺延 5 年'], ['lifetime_free', '永久免费']].map(([code, label]) => <Button size="small" key={code} type={planEditor?.planCode === code ? 'primary' : 'default'} onClick={() => setPlanEditor((value) => ({ ...value, ...quickPlan(code, value.planExpiresAt) }))}>{label}</Button>)}</div><div className="form-hint">7 天试用从现在开始；其他付费套餐保留尚未消耗的剩余服务时间。</div></div>
      <div className="form-field"><label>服务到期时间</label>{planEditor?.planCode === 'lifetime_free' ? <div className="lifetime-plan-tip">永久有效 · 无需续期 · 不发送到期提醒</div> : <Input type="datetime-local" value={planEditor?.planExpiresAt || ''} onChange={(event) => setPlanEditor((value) => ({ ...value, planExpiresAt: event.target.value }))} />}</div>
      <div className="form-field"><label>高级功能（{PREMIUM_PRICE} 元/年：线索不打码）</label>
        <SelectMenu style={{ width: '100%' }} value={premiumMode} onChange={changePremiumMode} options={premiumOptions} ariaLabel="高级功能开通方式" />
      </div>
      {premiumMode === 'yearly' && <div className="form-field"><label>高级功能到期时间</label>
        <Space.Compact style={{ width: '100%' }}>
          <Input type="datetime-local" value={planEditor?.premiumExpiresAt || ''} onChange={(event) => setPlanEditor((value) => ({ ...value, premiumExpiresAt: event.target.value }))} />
          <Button onClick={() => setPlanEditor((value) => ({ ...value, premiumExpiresAt: quickPlan('yearly', value.premiumExpiresAt).planExpiresAt }))}>顺延 1 年</Button>
          <Button onClick={() => setPlanEditor((value) => ({ ...value, premiumExpiresAt: '' }))}>清除</Button>
        </Space.Compact>
        <div className="form-hint">到期后自动停止，可随时顺延；点击「清除」即回到未加购。</div>
      </div>}
      {premiumMode === 'permanent' && <div className="lifetime-plan-tip">永久有效 · 无需续期 · 不发送到期提醒</div>}
    </Modal>
    <PlanGroupModal company={groupTarget} onClose={() => setGroupTarget(null)} onChanged={load} /></>;
}

function Products() {
  const state = usePagedData('/admin/products');
  const { data, loading, query, setQuery, load } = state;
  const [previewData, setPreviewData] = useState(null);
  const [previewLoadingId, setPreviewLoadingId] = useState(null);
  const preview = async (record) => {
    setPreviewLoadingId(record.id);
    try { setPreviewData(await api.get(`/admin/products/${record.id}/preview`)); }
    finally { setPreviewLoadingId(null); }
  };
  const offline = (record) => reasonAction({
    title: `强制下线 ${record.model}`,
    content: '下线后该产品全部公开二维码会立即停止访问。企业需修改并重新发布后才能恢复。',
    okText: '确认下线',
    onSubmit: async (reason) => { await api.put(`/admin/products/${record.id}/offline`, { reason }); load(); },
  });
  const [qr, setQr] = useState(null);
  const showQr = async (record) => {
    try {
      const data = await api.get(`/admin/products/${record.id}/qrcode`);
      setQr({ ...data, record });
    } catch (error) {
      message.error(error?.friendlyMessage || '二维码生成失败');
    }
  };
  const copyTrace = async (url) => {
    await navigator.clipboard.writeText(url);
    message.success('公开链接已复制');
  };
  const columns = [
    { title: '产品', key: 'product', width: 240, render: (_, row) => <div className="product-cell"><b>{row.productName}</b><span>{row.model} · {row.batchNo || '无批次'}</span></div> },
    { title: '所属企业', dataIndex: 'companyName', width: 220 },
    { title: '状态', key: 'status', width: 130, render: (_, row) => row.offlineAt ? <Tag color="red">强制下线</Tag> : <Tag color={row.status === 'published' ? 'green' : row.status === 'pending' ? 'blue' : 'default'}>{row.status === 'published' ? '已发布' : row.status === 'pending' ? '流程中' : '草稿'}</Tag> },
    { title: '访问量', dataIndex: 'totalViews', width: 100 },
    { title: '下线原因', dataIndex: 'offlineReason', ellipsis: true, render: (value) => value || '—' },
    { title: '更新时间', dataIndex: 'updatedAt', width: 160, render: (value) => String(value).replace('T', ' ').slice(0, 16) },
    { title: '公开档案', key: 'trace', width: 250, render: (_, row) => (
      row.traceUrl
        ? <div className="product-cell">
          <b><a href={row.traceUrl} target="_blank" rel="noreferrer"><LinkOutlined /> {row.traceUrl.replace(/^https?:\/\//, '')}</a></b>
          <span>
            <Tooltip title="复制公开链接"><Button type="text" size="small" icon={<CopyOutlined />} aria-label="复制公开链接" onClick={() => copyTrace(row.traceUrl)} /></Tooltip>
            <Tooltip title="查看二维码"><Button type="text" size="small" icon={<QrcodeOutlined />} aria-label="查看二维码" onClick={() => showQr(row)} /></Tooltip>
          </span>
        </div>
        : <span className="muted">未生成公开链接</span>
    ) },
    { title: '操作', key: 'action', width: 110, render: (_, row) => <div style={{ display: 'flex', gap: 8 }}>
      <Tooltip title="预览公开档案"><Button size="small" icon={<EyeOutlined />} loading={previewLoadingId === row.id} aria-label="预览公开档案" onClick={() => preview(row)} /></Tooltip>
      {row.status === 'published' && <Tooltip title="强制下线"><Button size="small" danger icon={<StopOutlined />} aria-label="强制下线" onClick={() => offline(row)} /></Tooltip>}
    </div> },
  ];
  return <><Filters query={query} setQuery={setQuery} placeholder="搜索产品、批次或企业" statusOptions={[{ value: 'published', label: '已发布' }, { value: 'pending', label: '流程中' }, { value: 'draft', label: '草稿' }]} /><div className="panel table-panel"><Table rowKey="id" loading={loading} columns={columns} dataSource={data.items} scroll={{ x: 1430 }} pagination={pagination(query, setQuery, data.total)} /></div>
    <Modal title={qr ? `${qr.record.model} · 公开档案二维码` : ''} open={Boolean(qr)} onCancel={() => setQr(null)} footer={[<Button key="copy" icon={<CopyOutlined />} onClick={() => copyTrace(qr.url)}>复制链接</Button>, <Button key="close" type="primary" onClick={() => setQr(null)}>关闭</Button>]}>
      {qr && <div className="qrcode-panel"><img src={qr.dataUrl} alt="公开档案二维码" width={260} /><p className="muted">{qr.url}</p></div>}
    </Modal>
    <ProductPreviewModal data={previewData} title="公开档案内容审核" onClose={() => setPreviewData(null)} /></>;
}

const emailTag = (value) => value ? <Tag color="green">已发邮件</Tag> : <Tag color="orange">邮件待发</Tag>;
const leadTime = (value) => String(value).replace('T', ' ').slice(0, 16);

const PROOF_STATUS_OPTIONS = [{ value: 'pending', label: '待审核' }, { value: 'approved', label: '已通过' }, { value: 'rejected', label: '已驳回' }];

/**
 * 付费审核：核对企业管理员上传的付款截图。通过即开通或续费所选套餐，驳回必须填写原因；
 * 两种结果都只发站内通知，不发邮件。默认列出待审核的凭证。
 */
function PaymentProofs() {
  const state = usePagedData('/admin/payment-proofs');
  const { data, loading, query, setQuery, load } = state;
  // reviewing：正在查看 / 审核的凭证 { record, renewal, planExpiresAt, remark }
  const [reviewing, setReviewing] = useState(null);
  const [saving, setSaving] = useState(false);
  const openReview = async (record) => {
    try {
      const renewal = await api.get(`/admin/payment-proofs/${record.id}/renewal`, { silent: true });
      // 到期时间预填按续费规则算出的值，管理员可改
      setReviewing({ record, renewal, planExpiresAt: toDateTimeInput(renewal.suggestedExpiresAt), remark: '' });
    } catch { message.error('读取凭证信息失败，请重试'); }
  };
  const submitReview = async (action) => {
    if (action === 'reject' && !reviewing.remark.trim()) { message.warning('驳回时请填写原因'); return; }
    if (action === 'approve' && !reviewing.planExpiresAt) { message.warning('请填写服务到期时间'); return; }
    setSaving(true);
    try {
      const result = await api.put(`/admin/payment-proofs/${reviewing.record.id}/review`, {
        action, remark: reviewing.remark.trim(), planExpiresAt: reviewing.planExpiresAt,
      });
      message.success(result.message || '审核完成');
      setReviewing(null);
      load();
    } catch { /* 请求失败已由接口封装提示 */ } finally { setSaving(false); }
  };
  const record = reviewing?.record;
  const renewal = reviewing?.renewal;
  const pending = record?.status === 'pending';
  const amountDiffers = record && Number(record.listPrice) !== Number(record.amount);
  const columns = [
    { title: '企业', key: 'company', width: 200, render: (_, row) => <b>{row.companyName}</b> },
    {
      title: '购买套餐', key: 'plan', width: 220,
      render: (_, row) => <div className="product-cell"><b>{row.planName}</b><span>实付 {proofMoney(row.amount)}{Number(row.listPrice) !== Number(row.amount) ? `（定价 ${proofMoney(row.listPrice)}）` : ''}</span></div>,
    },
    { title: '付费截图', dataIndex: 'screenshots', width: 170, render: (urls) => <ProofScreenshots urls={urls} size={36} /> },
    { title: '提交人', key: 'submitter', width: 190, render: (_, row) => <div className="product-cell"><span>{row.submittedByName}</span><small>{row.submittedByEmail}</small></div> },
    { title: '备注', dataIndex: 'note', ellipsis: true, render: (value) => value || '—' },
    { title: '提交时间', dataIndex: 'createdAt', width: 150, render: proofTime },
    {
      title: '状态', key: 'status', width: 90,
      render: (_, row) => <Tag color={(PROOF_STATUS[row.status] || PROOF_STATUS.pending).color}>{(PROOF_STATUS[row.status] || PROOF_STATUS.pending).label}</Tag>,
    },
    {
      title: '审核结果', key: 'review', ellipsis: true,
      render: (_, row) => (row.status === 'pending' ? <span className="muted">—</span>
        : `${row.reviewRemark || (row.status === 'approved' ? '通过' : '驳回')}${row.reviewedByName ? ` · ${row.reviewedByName}` : ''}`),
    },
    {
      title: '操作', key: 'action', fixed: 'right', width: 100,
      render: (_, row) => <Button size="small" type={row.status === 'pending' ? 'primary' : 'default'} onClick={() => openReview(row)}>{row.status === 'pending' ? '审核' : '查看'}</Button>,
    },
  ];
  return <>
    <div className="filter-bar">
      <Input allowClear prefix={<SearchOutlined />} placeholder="搜索企业或提交人邮箱" value={query.keyword} onChange={(event) => setQuery({ ...query, keyword: event.target.value, page: 1 })} />
      {/* 不选状态时默认只看待审核的 */}
      <SelectMenu allowClear placeholder="待审核" style={{ width: 150 }} value={query.status} onChange={(status) => setQuery({ ...query, status, page: 1 })} options={PROOF_STATUS_OPTIONS} />
    </div>
    <div className="panel table-panel"><Table rowKey="id" loading={loading} columns={columns} dataSource={data.items} scroll={{ x: 1600 }} pagination={pagination(query, setQuery, data.total)} /></div>
    <Modal
      title={record ? `付费审核 · ${record.companyName}` : ''} open={Boolean(reviewing)} onCancel={() => setReviewing(null)} width={880} destroyOnHidden
      footer={pending ? (
        <>
          <Button onClick={() => setReviewing(null)}>取消</Button>
          <Button danger loading={saving} onClick={() => submitReview('reject')}>驳回</Button>
          <Button type="primary" loading={saving} onClick={() => submitReview('approve')}>通过并开通</Button>
        </>
      ) : <Button type="primary" onClick={() => setReviewing(null)}>关闭</Button>}
    >
      {record && <div>
        <div className="proof-review-facts">
          <div><span>购买套餐</span><b>{record.planName}</b></div>
          <div><span>实付金额</span><b>{proofMoney(record.amount)}</b>{amountDiffers && <Tag color="orange">与定价 {proofMoney(record.listPrice)} 不一致</Tag>}</div>
          <div><span>提交人</span><b>{record.submittedByName}</b><span>{record.submittedByEmail}</span></div>
          <div><span>提交时间</span><b>{proofTime(record.createdAt)}</b></div>
          {record.note && <div><span>备注</span><span>{record.note}</span></div>}
        </div>
        <div className="proof-review-shots">
          {(record.screenshots || []).map((url, index) => (
            <Image key={url} src={url} width={230} style={{ borderRadius: 8 }} alt={`付费截图 ${index + 1}`} preview={{ mask: '查看大图' }} />
          ))}
        </div>
        {!pending && <p className="modal-intro">审核结果：{record.reviewRemark || (record.status === 'approved' ? '通过' : '驳回')}{record.status === 'approved' && record.planExpiresAt ? `，服务已开通至 ${proofTime(record.planExpiresAt)}` : ''}{record.reviewedByName ? `（审核人：${record.reviewedByName}）` : ''}</p>}
        {pending && renewal && <>
          <p className="modal-intro">
            企业当前套餐：<b>{renewal.currentPlanName}</b>
            {renewal.currentCode === 'lifetime_free' ? '（永久有效）' : (renewal.currentExpiry ? `，到期时间 ${proofTime(renewal.currentExpiry)}` : '')}
            {renewal.downgrade && <div className="form-hint">注意：该企业当前为永久免费 SVIP，通过后将变为限时套餐。</div>}
          </p>
          <div className="form-field"><label>通过后的服务到期时间</label>
            <Space.Compact style={{ width: '100%' }}>
              <Input type="datetime-local" value={reviewing.planExpiresAt || ''} onChange={(event) => setReviewing((value) => ({ ...value, planExpiresAt: event.target.value }))} />
              <Button onClick={() => setReviewing((value) => ({ ...value, planExpiresAt: toDateTimeInput(renewal.suggestedExpiresAt) }))}>按续费规则</Button>
            </Space.Compact>
            <div className="form-hint">规则：同套餐未到期时在现有到期时间上顺延一个周期；换了套餐或已过期，从今天起算。可手动修改。</div>
          </div>
          <div className="form-field"><label>审核意见（驳回时必填）</label>
            <Input.TextArea rows={3} maxLength={500} showCount value={reviewing.remark} onChange={(event) => setReviewing((value) => ({ ...value, remark: event.target.value }))} placeholder="例如：已核对到账；驳回时请说明原因" />
          </div>
        </>}
      </div>}
    </Modal>
  </>;
}

const AGREEMENT_REVIEW_TAG = {
  pending: { color: 'orange' }, approved: { color: 'green' }, rejected: { color: 'red' },
};

/**
 * 协议审核：企业创建人签署后进入待审核，管理员核对套餐与签署信息后通过或驳回；
 * 只有审核通过的协议才下发带乙方电子章的正文，驳回后可重新签署。
 */
function Agreements() {
  const { data, loading, query, setQuery, load } = usePagedData('/admin/agreements');
  const [viewing, setViewing] = useState(null);
  const [viewingId, setViewingId] = useState(null);
  const [reviewRemark, setReviewRemark] = useState('');
  const [reviewingSaving, setReviewingSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  // 修改套餐价格：客户（尤其定制套餐）可能填错价格，审核界面上直接改正
  const [priceEdit, setPriceEdit] = useState(null);
  const view = async (record) => {
    setViewingId(record.id);
    setReviewRemark('');
    setPriceEdit(null);
    try { setViewing(await api.get(`/admin/agreements/${record.id}`, { silent: true })); }
    catch (error) { message.error(error?.friendlyMessage || '协议读取失败，请重试'); }
    finally { setViewingId(null); }
  };
  const savePrice = async () => {
    if (priceEdit?.value == null || priceEdit.value === '') { message.warning('请填写价格'); return; }
    setPriceEdit((current) => ({ ...current, saving: true }));
    try {
      const result = await api.put(`/admin/agreements/${viewing.id}/price`, { price: priceEdit.value });
      message.success(result.message || '价格已更新');
      setPriceEdit(null);
      setViewing(await api.get(`/admin/agreements/${viewing.id}`, { silent: true }));
      load();
    } catch { /* 请求失败已由接口封装提示 */ setPriceEdit((current) => ({ ...current, saving: false })); }
  };
  const submitReview = async (action) => {
    if (action === 'reject' && !reviewRemark.trim()) { message.warning('驳回时请填写原因'); return; }
    setReviewingSaving(true);
    try {
      const result = await api.put(`/admin/agreements/${viewing.id}/review`, { action, remark: reviewRemark.trim() });
      message.success(result.message || '审核完成');
      setViewing(null);
      load();
    } catch { /* 请求失败已由接口封装提示 */ } finally { setReviewingSaving(false); }
  };
  const exportList = async () => {
    setExporting(true);
    try {
      const params = { keyword: query.keyword || undefined, planCode: query.planCode || undefined, status: query.status || undefined };
      await downloadFile(`/admin/agreements/export?${new URLSearchParams(Object.entries(params).filter(([, value]) => value))}`, `协议审核_${new Date().toISOString().slice(0, 10)}.csv`);
    } catch { message.error('导出失败，请重试'); } finally { setExporting(false); }
  };
  const columns = [
    { title: '企业', key: 'company', width: 190, render: (_, row) => <div className="product-cell"><b>{row.companyName}</b><span>{row.companyStatus === 'banned' ? <Tag color="red">企业已封禁</Tag> : `企业 #${row.companyId}`}</span></div> },
    { title: '协议编号', dataIndex: 'agreementNo', width: 220, render: (value) => <span style={{ fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 12 }}>{value}</span> },
    {
      title: '套餐', key: 'plan', width: 180,
      render: (_, row) => <div className="product-cell"><b>{row.planName}</b><span>{money(row.planPrice)} 元 · {row.planUnit}</span></div>,
    },
    {
      title: '签署人', key: 'signer', width: 190,
      render: (_, row) => <div className="product-cell"><b>{row.signerName}</b><span title={row.signedByEmail}>{row.signedByEmail || row.signedByName || '账号已注销'}</span></div>,
    },
    { title: '签署时间', dataIndex: 'signedAt', width: 155, render: leadTime },
    {
      title: '审核状态', dataIndex: 'reviewStatus', width: 100,
      render: (value) => <Tag color={(AGREEMENT_REVIEW_TAG[value] || AGREEMENT_REVIEW_TAG.pending).color}>{AGREEMENT_REVIEW_STATUS_LABELS[value] || '待审核'}</Tag>,
    },
    {
      title: '审核结果', key: 'review', width: 190,
      render: (_, row) => (row.reviewStatus === 'pending' ? <span className="muted">—</span>
        : `${row.reviewRemark || (row.reviewStatus === 'approved' ? '通过' : '驳回')}${row.reviewedByName ? ` · ${row.reviewedByName}` : ''}`),
    },
    { title: '签署 IP', dataIndex: 'signIp', width: 125, render: (value) => value || '—' },
    {
      title: '操作', key: 'action', fixed: 'right', width: 140,
      render: (_, row) => <Space size={4}>
        <Button size="small" icon={<EyeOutlined />} loading={viewingId === row.id} onClick={() => view(row)}>查看</Button>
        {row.reviewStatus === 'pending' && <Button size="small" type="primary" loading={viewingId === row.id} onClick={() => view(row)}>审核</Button>}
      </Space>,
    },
  ];
  return <>
    <div className="filter-bar">
      <Input allowClear prefix={<SearchOutlined />} placeholder="搜索企业、协议编号或签署人" value={query.keyword} onChange={(event) => setQuery({ ...query, keyword: event.target.value, page: 1 })} />
      <SelectMenu allowClear placeholder="全部状态" ariaLabel="审核状态筛选" style={{ width: 140 }} value={query.status}
        onChange={(status) => setQuery({ ...query, status, page: 1 })}
        options={Object.entries(AGREEMENT_REVIEW_STATUS_LABELS).map(([value, label]) => ({ value, label }))} />
      <SelectMenu allowClear placeholder="全部套餐" ariaLabel="套餐筛选" style={{ width: 180 }} value={query.planCode}
        onChange={(planCode) => setQuery({ ...query, planCode, page: 1 })}
        options={(data.plans || []).map((item) => ({ value: item.code, label: `${item.name}（${item.total} 份）` }))} />
      <Button icon={<DownloadOutlined />} loading={exporting} disabled={!data.total} onClick={exportList}>导出列表</Button>
      <span className="muted">共 {data.total} 份协议；待审核的可在此核对并盖章，审核通过后企业才能打印盖章版。</span>
    </div>
    <div className="panel table-panel"><Table rowKey="id" loading={loading} columns={columns} dataSource={data.items} scroll={{ x: 1500 }} pagination={pagination(query, setQuery, data.total)} locale={{ emptyText: '还没有已提交的协议' }} /></div>
    <Modal
      title={viewing ? `协议审核 · ${viewing.companyName} · ${viewing.agreementNo}` : ''}
      open={Boolean(viewing)} onCancel={() => setViewing(null)} width={900} destroyOnHidden
      footer={viewing?.reviewStatus === 'pending' ? [
        <Button key="close" onClick={() => setViewing(null)}>取消</Button>,
        <Button key="reject" danger loading={reviewingSaving} onClick={() => submitReview('reject')}>驳回</Button>,
        <Button key="approve" type="primary" loading={reviewingSaving} onClick={() => submitReview('approve')}>通过并盖章</Button>,
      ] : [
        <Button key="close" onClick={() => setViewing(null)}>关闭</Button>,
        viewing?.reviewStatus === 'approved' && <Button key="print" type="primary" icon={<PrinterOutlined />} onClick={() => printAgreement(viewing.html, viewing.signedAt)}>打印 / 另存为 PDF</Button>,
      ]}
    >
      {viewing && <div>
        <div className="proof-review-facts">
          <div><span>协议编号</span><b>{viewing.agreementNo}</b></div>
          <div><span>套餐</span><b>{viewing.planName}</b><span>{money(viewing.planPrice)} 元 · {viewing.planUnit}</span></div>
          <div><span>价格更正</span>
            {priceEdit ? (
              <Space size={6}>
                <InputNumber min={0} max={9999999.99} precision={2} style={{ width: 150 }} value={priceEdit.value} onChange={(value) => setPriceEdit((current) => ({ ...current, value }))} addonAfter="元" />
                <Button size="small" type="primary" loading={priceEdit.saving} onClick={savePrice}>保存</Button>
                <Button size="small" disabled={priceEdit.saving} onClick={() => setPriceEdit(null)}>取消</Button>
              </Space>
            ) : <Button size="small" onClick={() => setPriceEdit({ value: viewing.planPrice, saving: false })}>修改价格</Button>}
            <span className="muted" style={{ display: 'block', marginTop: 2 }}>客户（尤其定制套餐）填错价格时改正；协议正文里的费用会同步更新{viewing.reviewStatus === 'approved' ? '，该协议已通过审核，请确认客户已知晓' : ''}。</span>
          </div>
          <div><span>签署人</span><b>{viewing.signerName}</b><span>{viewing.signedByEmail || viewing.signedByName || '账号已注销'}</span></div>
          <div><span>签署时间</span><b>{leadTime(viewing.signedAt)}</b></div>
          <div><span>审核状态</span><Tag color={(AGREEMENT_REVIEW_TAG[viewing.reviewStatus] || AGREEMENT_REVIEW_TAG.pending).color}>{AGREEMENT_REVIEW_STATUS_LABELS[viewing.reviewStatus] || '待审核'}</Tag></div>
        </div>
        {viewing.reviewStatus !== 'pending' && <p className="modal-intro">审核结果：{viewing.reviewRemark || (viewing.reviewStatus === 'approved' ? '通过' : '驳回')}{viewing.reviewedByName ? `（审核人：${viewing.reviewedByName}）` : ''}{viewing.reviewStatus === 'rejected' ? '；企业可修改后重新签署。' : ''}</p>}
        {viewing.reviewStatus === 'pending' && <div className="form-field"><label>审核意见（驳回时必填）</label>
          <Input.TextArea rows={2} maxLength={500} showCount value={reviewRemark} onChange={(event) => setReviewRemark(event.target.value)} placeholder="例如：已核对套餐与签署信息；驳回时请说明原因" />
        </div>}
        {/* 正文框架只在弹窗打开时挂载，关闭即卸载，避免隐藏过的空白框架被复用 */}
        <AgreementFrame html={viewing.html} height="58vh" />
      </div>}
    </Modal>
  </>;
}

function Leads() {
  const [scope, setScope] = useState('system');
  const endpoint = scope === 'company' ? '/admin/leads?scope=company' : '/admin/leads?scope=system';
  const { data, loading, query, setQuery } = usePagedData(endpoint);
  const systemColumns = [
    { title: '来源', dataIndex: 'source', width: 110, render: (value) => <Tag color={value === 'demo' ? 'blue' : 'green'}>{value === 'demo' ? '示例档案' : '官网咨询'}</Tag> },
    { title: '公司 / 企业', dataIndex: 'company_name', width: 200, render: (value) => value || '—' },
    { title: '联系人', key: 'contact', width: 170, render: (_, row) => <div className="product-cell"><b>{row.contact_name || row.contact}</b><small>{row.phone || ''}</small></div> },
    { title: '联系方式', dataIndex: 'contact', width: 180 },
    { title: '意向方案', key: 'plan', width: 170, render: (_, row) => row.source === 'demo' ? '—' : `${planLabel(row.plan_code)}${row.payment_method ? ` · ${ { wechat: '微信支付', alipay: '支付宝', offline: '线下对公付款' }[row.payment_method] || row.payment_method }` : ''}` },
    { title: '需求说明', dataIndex: 'message', ellipsis: true, render: (value) => value || '—' },
    { title: '邮件', key: 'email', width: 100, render: (_, row) => emailTag(row.email_sent_at) },
    { title: '提交时间', dataIndex: 'created_at', width: 160, render: leadTime },
  ];
  const companyColumns = [
    { title: '企业', dataIndex: 'company_name', width: 190 },
    { title: '产品 / 追溯', key: 'product', width: 210, render: (_, row) => <div className="product-cell"><b>{row.product_name || '已删除产品'}</b><span>{row.model || ''}</span><small>{row.trace_token || '无二维码'}</small></div> },
    { title: '联系人', key: 'contact', width: 190, render: (_, row) => <div className="product-cell"><b>{row.name}</b><span>{row.email}</span><small>{row.phone || '未提供电话'}</small></div> },
    { title: '联系人企业', dataIndex: 'lead_company_name', width: 170, render: (value) => value || '—' },
    { title: '咨询内容', dataIndex: 'message', ellipsis: true, render: (value) => value || '—' },
    { title: '邮件', key: 'email', width: 100, render: (_, row) => emailTag(row.email_sent_at) },
    { title: '提交时间', dataIndex: 'created_at', width: 160, render: leadTime },
  ];
  return <>
    <div className="filter-bar">
      <Segmented value={scope} onChange={setScope} options={[{ label: '系统线索', value: 'system' }, { label: '企业线索', value: 'company' }]} />
      <Input allowClear prefix={<SearchOutlined />} placeholder={scope === 'company' ? '搜索企业、联系人或内容' : '搜索公司、联系方式或内容'} value={query.keyword} onChange={(event) => setQuery({ ...query, keyword: event.target.value, page: 1 })} />
    </div>
    <div className="panel table-panel"><Table rowKey="id" loading={loading} columns={scope === 'company' ? companyColumns : systemColumns} dataSource={data.items} scroll={{ x: scope === 'company' ? 1200 : 1180 }} pagination={pagination(query, setQuery, data.total)} /></div>
  </>;
}

export default function AdminPanel() {
  const [overview, setOverview] = useState(null);
  const loadOverview = useCallback(async () => setOverview(await api.get('/admin/overview')), []);
  useEffect(() => { loadOverview(); }, [loadOverview]);
  const cards = [
    { label: '全部账号', value: overview?.users.total || 0, note: `${overview?.users.banned || 0} 个已封禁`, icon: <TeamOutlined /> },
    { label: '全部企业', value: overview?.companies.total || 0, note: `${overview?.companies.banned || 0} 家已封禁`, icon: <ShopOutlined /> },
    { label: '已发布产品', value: overview?.products.published || 0, note: `${overview?.products.total || 0} 个产品档案`, icon: <ProductOutlined /> },
    { label: '强制下线', value: overview?.products.offline || 0, note: '保留下线原因与记录', icon: <StopOutlined /> },
    { label: '待审核付费', value: overview?.paymentProofs?.pending || 0, note: '付款截图待核对', icon: <WalletOutlined /> },
    { label: '已签协议', value: overview?.agreements?.total || 0, note: `待审核 ${overview?.agreements?.pending || 0} 份 · 本月签署 ${overview?.agreements?.month || 0} 份`, icon: <FileDoneOutlined /> },
  ];
  const tabsItems = [
    { key: 'companies', label: '企业管理', children: <Companies /> }, { key: 'payment-proofs', label: '付费审核', children: <PaymentProofs /> }, { key: 'agreements', label: <span><FileDoneOutlined /> 协议审核</span>, children: <Agreements /> }, { key: 'users', label: '账号管理', children: <Users /> }, { key: 'products', label: '产品治理', children: <Products /> }, { key: 'leads', label: '线索收集', children: <Leads /> }, { key: 'backup', label: <span><DatabaseOutlined /> 数据备份与恢复</span>, children: <BackupRestorePanel /> },
  ];
  // 当前页签记到会话存储里：操作后页面重绘也停留在原来的页签
  const [activeTab, setActiveTab] = useStickyTab('companies', tabsItems);
  const onTabChange = (key) => { setActiveTab(key); loadOverview(key); };
  return <div className="page-container"><div className="page-heading"><div><span className="eyebrow">GLOBAL ADMINISTRATION</span><h1>系统管理</h1><p>超级管理员全局治理视图，管理账号、企业、公开产品、付费审核与协议签署记录。</p></div><Tag icon={<ControlOutlined />} color="gold">超级管理员</Tag></div><div className="stats-grid admin-stats">{cards.map((item) => <div className="stat-card" key={item.label}><div className="stat-icon">{item.icon}</div><span>{item.label}</span><strong>{item.value}</strong><small>{item.note}</small></div>)}</div><Tabs className="settings-tabs" activeKey={activeTab} onChange={onTabChange} items={tabsItems} /></div>;
}
