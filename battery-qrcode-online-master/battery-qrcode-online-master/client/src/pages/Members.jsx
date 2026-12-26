import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Checkbox, Form, Input, Modal, Popconfirm, Space, Switch, Table, Tabs, Tag, Tooltip, Upload, message } from 'antd';
import SelectMenu from '../components/SelectMenu';
import { ArrowDownOutlined, ArrowUpOutlined, CopyOutlined, CrownOutlined, EyeOutlined, LockOutlined, MailOutlined, SendOutlined, SwapOutlined, UploadOutlined, UserDeleteOutlined } from '@ant-design/icons';
import api from '../api';
import { can, useApp } from '../store';
import PasswordResetModal from '../components/PasswordResetModal';
import ProductPreviewModal from '../components/ProductPreviewModal';
import ServiceAgreementPanel from '../components/ServiceAgreementPanel';
import CustomDomainPanel from '../components/CustomDomainPanel';
import { DEMO_TRACE_DATA } from '../../../shared/demoProduct.js';
import { isEmail } from '../../../shared/contactValidation.js';
import { DEFAULT_TRACE_THEME, PLAIN_ACCENTS, PLAIN_STYLES, TRACE_THEMES, normalizeTheme, normalizeThemeConfig } from '../../../shared/traceThemes.js';
import { DEFAULT_SECTION_ORDER, PUBLIC_SECTIONS, normalizeSectionOrder } from '../../../shared/sectionOrder.js';
import { defaultWatermarkText } from '../../../shared/watermark.js';
import useStickyTab from '../utils/useStickyTab';

/** 企业 Logo：上传后展示在公开档案制造商板块与公开企业目录里。 */
function CompanyLogoField({ value, onChange }) {
  const [uploading, setUploading] = useState(false);
  const upload = ({ file }) => {
    const body = new FormData();
    body.append('file', file);
    setUploading(true);
    api.post('/uploads/company-logo', body)
      .then((result) => { onChange?.(result.url); message.success('Logo 已上传，保存企业资料后生效'); })
      .catch(() => {})
      .finally(() => setUploading(false));
  };
  return (
    <Space size={12} align="center" wrap>
      {value ? <img className="company-logo-preview" src={value} alt="企业 Logo" /> : <span className="muted">还没有上传 Logo</span>}
      <Upload accept=".png,.jpg,.jpeg,.webp" showUploadList={false} customRequest={upload}>
        <Button size="small" icon={<UploadOutlined />} loading={uploading}>{value ? '更换' : '上传 Logo'}</Button>
      </Upload>
      {value && <Button size="small" onClick={() => onChange?.('')}>移除</Button>}
    </Space>
  );
}

const permissionOptions = [{ value: 'edit', label: '编辑信息' }, { value: 'delete', label: '删除信息' }, { value: 'publish', label: '发布信息' }, { value: 'profile', label: '企业资料' }, { value: 'leads', label: '线索收集' }, { value: 'members', label: '管理成员' }, { value: 'api_tokens', label: 'AI 访问令牌' }];

export default function Members() {
  const { company, user, reload, setCompany } = useApp();
  const [members, setMembers] = useState([]);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteResult, setInviteResult] = useState(null);
  const [transferOpen, setTransferOpen] = useState(false);
  const [leadRecipientId, setLeadRecipientId] = useState(null);
  const directoryListedRef = useRef(false);
  const [theme, setTheme] = useState(DEFAULT_TRACE_THEME);
  const [themeConfig, setThemeConfig] = useState(() => normalizeThemeConfig(null));
  const [sectionOrder, setSectionOrder] = useState(() => normalizeSectionOrder(null));
  const [savingLead, setSavingLead] = useState(false);
  const [resetTarget, setResetTarget] = useState(null);
  const [themePreview, setThemePreview] = useState(false);
  // 企业是否已设置附件分享密码（仅管理员可设置）
  const [sharePasswordSet, setSharePasswordSet] = useState(false);
  const [savingSharePassword, setSavingSharePassword] = useState(false);
  const [inviteForm] = Form.useForm();
  const [sharePasswordForm] = Form.useForm();
  const [transferForm] = Form.useForm();
  const [profileForm] = Form.useForm();
  // 水印默认内容取企业中英文名称，随企业资料变化
  const watchedName = Form.useWatch('name', profileForm);
  const watchedNameEn = Form.useWatch('nameEn', profileForm);
  const watermarkDefault = defaultWatermarkText(watchedName, watchedNameEn);
  const isAdmin = ['owner', 'admin'].includes(company.role);
  const canManageMembers = isAdmin || can(company, 'members');
  const canLoadMembers = canManageMembers;
  const load = useCallback(async () => { if (company?.id && canLoadMembers) setMembers(await api.get(`/companies/${company.id}/members`)); }, [company?.id, canLoadMembers]);
  useEffect(() => {
    load(); setLeadRecipientId(null);
    api.get('/companies').then((list) => {
      const detail = list.find((item) => item.id === company.id);
      if (detail) {
        // 接口返回 snake_case 列名，表单项用 camelCase，必须显式映射
        profileForm.setFieldsValue({
          name: detail.name,
          nameEn: detail.name_en,
          brand: detail.brand,
          creditCode: detail.credit_code,
          phone: detail.phone,
          // 联系人与企业邮箱为空时，默认回退到企业创建人的姓名与登录邮箱
          contactPerson: detail.contact_person || detail.creator_name || '',
          contactPersonEn: detail.contact_person_en || '',
          email: detail.email || detail.creator_email || '',
          website: detail.website,
          address: detail.address,
          addressEn: detail.address_en,
          postalCode: detail.postal_code,
          logoUrl: detail.logo_url || '',
          watermarkEnabled: Boolean(detail.watermark_enabled),
          watermarkText: detail.watermark_text || '',
          hazardExclusionNote: detail.hazard_exclusion_note == null ? true : Boolean(detail.hazard_exclusion_note),
          directoryListed: Boolean(detail.directory_listed),
        });
        directoryListedRef.current = Boolean(detail.directory_listed);
        setSharePasswordSet(Boolean(detail.sharePasswordSet));
        setLeadRecipientId(detail.lead_recipient_id || detail.created_by || null);
        setTheme(normalizeTheme(detail.theme));
        setThemeConfig(normalizeThemeConfig(detail.theme_config ?? detail.themeConfig));
        setSectionOrder(normalizeSectionOrder(detail.section_order ?? detail.sectionOrder));
      }
    });
  }, [load, company?.id, profileForm]);

  const invite = async () => {
    const values = await inviteForm.validateFields();
    const result = await api.post(`/companies/${company.id}/invitations`, values);
    setInviteResult(result); inviteForm.resetFields();
  };
  const updatePermissions = async (record, permissions) => {
    await api.put(`/companies/${company.id}/members/${record.id}/permissions`, { permissions });
    message.success('权限已更新'); load();
  };
  const transfer = async () => {
    const values = await transferForm.validateFields();
    await api.post(`/companies/${company.id}/transfer`, values);
    message.success('创建人身份已转移'); setTransferOpen(false);
    const companies = await reload();
    setCompany(companies?.find((item) => item.id === company.id));
  };
  const remove = (record) => Modal.confirm({ title: `将 ${record.name} 移出企业？`, content: '该账号的个人注册信息及其他企业成员身份不受影响。', okButtonProps: { danger: true }, onOk: async () => { await api.delete(`/companies/${company.id}/members/${record.id}`); load(); } });
  const submitReset = async (password) => {
    const result = await api.put(`/companies/${company.id}/members/${resetTarget.id}/password`, { password });
    message.success(result.message);
    setResetTarget(null);
  };
  const saveProfile = async (values) => {
    // 水印开关与内容随企业资料一并保存
    await api.put(`/companies/${company.id}`, { ...values, theme, themeConfig, sectionOrder, watermarkEnabled: Boolean(values.watermarkEnabled), watermarkText: values.watermarkText || '' });
    // 目录开关只在变化时调用：重复开启会刷新公开时间，不应被无关的资料保存触发
    if (Boolean(values.directoryListed) !== directoryListedRef.current) {
      const result = await api.put(`/companies/${company.id}/directory`, { directoryListed: Boolean(values.directoryListed) });
      directoryListedRef.current = Boolean(values.directoryListed);
      message.success(result.message);
    }
    message.success('企业资料已更新');
    await reload();
  };
  const moveSection = (index, delta) => setSectionOrder((order) => {
    const next = [...order];
    const target = index + delta;
    if (target < 0 || target >= next.length) return order;
    [next[index], next[target]] = [next[target], next[index]];
    return next;
  });
  // 分享密码单独保存：不随企业资料表单提交
  const saveSharePassword = async (values) => {
    setSavingSharePassword(true);
    try {
      const result = await api.put(`/companies/${company.id}/share-password`, { password: values.password });
      sharePasswordForm.resetFields();
      setSharePasswordSet(Boolean(result.sharePasswordSet));
      message.success(result.message);
      await reload();
    } finally { setSavingSharePassword(false); }
  };
  const clearSharePassword = async () => {
    setSavingSharePassword(true);
    try {
      const result = await api.put(`/companies/${company.id}/share-password`, { password: '' });
      sharePasswordForm.resetFields();
      setSharePasswordSet(false);
      message.success(result.message);
      await reload();
    } finally { setSavingSharePassword(false); }
  };
  const saveLeadRecipient = async () => {
    setSavingLead(true);
    try {
      const data = await api.put(`/companies/${company.id}/lead-recipient`, { userId: leadRecipientId || null });
      message.success(data.message); await reload();
    } finally { setSavingLead(false); }
  };

  const columns = [
    { title: '成员', key: 'user', render: (_, row) => <div className="member-cell"><span className="member-avatar">{row.name.slice(0, 1)}</span><div><b>{row.name}{row.userId === user.id && <Tag>我</Tag>}</b><span>{row.email}</span></div></div> },
    { title: '企业角色', dataIndex: 'role', width: 140, render: (value) => value === 'owner' ? <Tag icon={<CrownOutlined />} color="gold">创建人</Tag> : value === 'admin' ? <Tag color="green">管理员</Tag> : <Tag>成员</Tag> },
    { title: '操作权限', key: 'permissions', render: (_, row) => row.role === 'owner' ? <span className="muted">拥有全部权限</span> : <Checkbox.Group options={permissionOptions} value={row.permissions} onChange={(values) => updatePermissions(row, values)} /> },
    { title: '操作', key: 'action', fixed: 'right', width: 100, render: (_, row) => <div className="member-actions">
      {isAdmin && <Tooltip title="重置密码"><Button type="text" icon={<LockOutlined />} aria-label="重置密码" onClick={() => setResetTarget(row)} /></Tooltip>}
      {row.role !== 'owner' && <Tooltip title="移出企业"><Button type="text" danger icon={<UserDeleteOutlined />} aria-label="移出企业" onClick={() => remove(row)} /></Tooltip>}
    </div> },
  ];

  const tabsItems = [
  canManageMembers && { key: 'members', label: `成员与权限（${members.length}）`, children: <div className="panel table-panel"><Table rowKey="id" columns={columns} dataSource={members} pagination={false} scroll={{ x: 850 }} /></div> },
  can(company, 'profile') && { key: 'profile', label: '企业资料', children: <div className="panel company-profile"><Form form={profileForm} layout="vertical" onFinish={saveProfile}><div className="form-grid two"><Form.Item name="name" label="企业中文名称" rules={[{ required: true }]}><Input /></Form.Item><Form.Item name="nameEn" label="企业英文名称"><Input /></Form.Item><Form.Item name="brand" label="企业品牌" extra="展示在公开档案制造商板块"><Input maxLength={190} placeholder="例如：INMARK" /></Form.Item><Form.Item name="creditCode" label="统一社会信用代码"><Input /></Form.Item><Form.Item name="postalCode" label="企业邮编" extra="展示在公开档案制造商板块"><Input maxLength={20} /></Form.Item><Form.Item name="phone" label="联系电话"><Input /></Form.Item><Form.Item name="contactPerson" label="联系人" extra="将展示在已发布产品公开档案的制造商信息中"><Input maxLength={80} /></Form.Item><Form.Item name="contactPersonEn" label="联系人（英文）" extra="英文等外语语种在公开档案优先展示，未填写时回退中文联系人"><Input maxLength={80} placeholder="Contact person in English" /></Form.Item><Form.Item name="email" label="企业邮箱"><Input /></Form.Item><Form.Item name="website" label="企业网站" extra="未填写协议头时会自动使用 https://；也支持填写 http:// 开头的地址"><Input placeholder="例如：qisheng-battery.com 或 https://qisheng-battery.com" /></Form.Item></div>
        <Form.Item name="logoUrl" label="企业 Logo" extra="上传后展示在公开档案的制造商板块与公开企业目录里；建议方形 PNG / JPG / WEBP，不超过 2MB。保存企业资料后生效"><CompanyLogoField /></Form.Item><Form.Item name="address" label="企业地址（中文）"><Input.TextArea rows={2} /></Form.Item><Form.Item name="addressEn" label="企业地址（英文）" extra="在线 DoC 声明文件里，非中文版本显示这个地址；邮编、联系人、邮箱、电话也会显示在声明文件的制造商信息中"><Input.TextArea rows={2} /></Form.Item>
        <div className="watermark-picker">
          <div className="theme-picker-title">公开企业目录
            <span>自愿加入公开企业目录：只展示企业名称、品牌、网站等主体信息与已发布产品数，不打分、不排名；关闭即退出</span>
          </div>
          <Form.Item name="directoryListed" label="加入公开企业目录" valuePropName="checked" extra="目录页对所有访客可见；退出后目录立即不再展示本企业">
            <Switch />
          </Form.Item>
        </div>
        <div className="watermark-picker">
          <div className="theme-picker-title">公开档案水印
            <span>开启后，本企业全部已发布产品的追溯页都会叠加防复制水印</span>
          </div>
          <Form.Item name="watermarkEnabled" label="开启水印" valuePropName="checked" extra="关闭时公开档案不显示任何水印">
            <Switch />
          </Form.Item>
          <Form.Item name="watermarkText" label="水印内容" extra="留空时默认使用企业中文名称与英文名称">
            <Input maxLength={190} placeholder={watermarkDefault || '例如：企业名称'} />
          </Form.Item>
        </div>
        <div className="watermark-picker">
          <div className="theme-picker-title">有害物质标题
            <span>控制本企业全部产品公开档案里「有害物质」板块标题是否附带「（除镉铅汞外）」说明，不含其它内容</span>
          </div>
          <Form.Item name="hazardExclusionNote" label="显示「（除镉铅汞外）」" valuePropName="checked" extra="关闭后各语言公开页标题只显示「有害物质」，下方物质列表不变">
            <Switch />
          </Form.Item>
        </div>
        {isAdmin && <div className="watermark-picker">
          <div className="theme-picker-title">附件分享密码
            <span>公开追溯页上设置附件的单独分享不需要登录，凭据就是这个密码：知道密码的人都能在公开页生成或关闭分享链接；未设置时不允许在公开页单独分享，管理后台不受影响{sharePasswordSet ? '；当前已设置' : ''}</span>
          </div>
          <Form form={sharePasswordForm} layout="vertical" onFinish={saveSharePassword} className="share-password-form">
            <Form.Item name="password" label={sharePasswordSet ? '新的分享密码' : '分享密码'} extra="6-32 位；只告知需要在公开页使用分享链接的人。修改后立即生效，旧密码失效。" rules={[{ required: true, whitespace: true, message: '请输入分享密码' }, { min: 6, max: 32, message: '分享密码需为 6-32 位' }]}>
              <Input.Password maxLength={32} placeholder={sharePasswordSet ? '输入新的分享密码' : '请输入分享密码'} autoComplete="new-password" />
            </Form.Item>
            <Space>
              <Button type="primary" htmlType="submit" loading={savingSharePassword}>{sharePasswordSet ? '修改分享密码' : '设置分享密码'}</Button>
              {sharePasswordSet && <Popconfirm title="清除分享密码？" description="清除后，成员不需要密码即可生成和查看附件分享链接。" okText="清除" okButtonProps={{ danger: true }} onConfirm={clearSharePassword}><Button danger loading={savingSharePassword}>清除分享密码</Button></Popconfirm>}
            </Space>
          </Form>
        </div>}
        <div className="theme-picker">
          <div className="theme-picker-title">公开档案风格
            <span>作用于本企业全部已发布产品的追溯页，保存后所有产品立即生效</span>
            <Button size="small" icon={<EyeOutlined />} onClick={() => setThemePreview(true)}>预览当前风格</Button>
          </div>
          <div className="theme-options">
            {TRACE_THEMES.map((item) => (
              <button type="button" key={item.key} className={`theme-option${theme === item.key ? ' selected' : ''}`} onClick={() => setTheme(item.key)}>
                <span className={`theme-swatch is-${item.key}`}><i /><i /><i /></span>
                <b>{item.label}</b>
                <small>{item.description}</small>
              </button>
            ))}
          </div>
          {theme === 'plain' && (
            <div className="plain-config">
              <div className="plain-config-row">
                <span className="plain-config-label">配色</span>
                <div className="plain-accent-list">
                  {PLAIN_ACCENTS.map((accent) => (
                    <button type="button" key={accent.key} title={accent.labelEn} className={`plain-accent${themeConfig.accent === accent.key ? ' selected' : ''}`} onClick={() => setThemeConfig((value) => ({ ...value, accent: accent.key }))}>
                      <i style={{ background: `linear-gradient(135deg, ${accent.swatch[0]}, ${accent.swatch[1]})` }} />
                      <span>{accent.label}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="plain-config-row">
                <span className="plain-config-label">版式</span>
                <div className="plain-style-list">
                  {PLAIN_STYLES.map((style) => (
                    <button type="button" key={style.key} className={`plain-style${themeConfig.style === style.key ? ' selected' : ''}`} onClick={() => setThemeConfig((value) => ({ ...value, style: style.key }))}>
                      <b>{style.label}</b>
                      <small>{style.description}</small>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
        <div className="watermark-picker">
          <div className="theme-picker-title">公开档案模块顺序
            <span>调整本企业全部已发布产品公开页里各模块的展示顺序，保存后立即生效；两套版式共用同一顺序</span>
            {sectionOrder.join(',') !== DEFAULT_SECTION_ORDER.join(',') && <Button size="small" onClick={() => setSectionOrder(normalizeSectionOrder(null))}>恢复默认顺序</Button>}
          </div>
          <div className="section-order-list">
            {sectionOrder.map((key, index) => (
              <div className="section-order-item" key={key}>
                <span className="section-order-no">{String(index + 1).padStart(2, '0')}</span>
                <span className="section-order-label">{PUBLIC_SECTIONS.find((item) => item.key === key)?.label || key}</span>
                <span className="section-order-actions">
                  <Button type="text" size="small" icon={<ArrowUpOutlined />} aria-label="上移" disabled={index === 0} onClick={() => moveSection(index, -1)} />
                  <Button type="text" size="small" icon={<ArrowDownOutlined />} aria-label="下移" disabled={index === sectionOrder.length - 1} onClick={() => moveSection(index, 1)} />
                </span>
              </div>
            ))}
          </div>
        </div>
        <Button type="primary" htmlType="submit">保存企业资料</Button></Form><CustomDomainPanel /></div> },
  { key: 'agreement', label: '套餐与服务协议', children: <ServiceAgreementPanel /> },
  isAdmin && { key: 'leadSetting', label: '线索设置', children: <div className="panel company-profile"><div className="panel-heading"><div><h2>公开页线索接收账号</h2><p>客户在产品追溯页提交“立即咨询”后，线索会保存到系统，并发送邮件到该账号的登录邮箱。默认使用企业创建人账号。</p></div></div><div className="lead-recipient-form"><Form layout="vertical" onFinish={saveLeadRecipient}><Form.Item label="接收账号" extra="只能选择本企业的有效成员；清空并保存后，恢复使用企业创建人账号接收。"><SelectMenu allowClear searchable value={leadRecipientId} onChange={(value) => setLeadRecipientId(value ?? null)} placeholder="请选择本企业成员账号" options={members.map((item) => ({ value: item.userId, label: `${item.name} · ${item.email}` }))} /></Form.Item><Button type="primary" htmlType="submit" loading={savingLead}>保存线索设置</Button></Form></div></div> },
].filter(Boolean);
// 当前页签记到会话存储里：保存后页面重绘也停留在原来的页签
const [activeTab, setActiveTab] = useStickyTab(tabsItems[0]?.key, tabsItems);

  return (
    <div className="page-container">
      <div className="page-heading"><div><span className="eyebrow">TEAM & GOVERNANCE</span><h1>成员与企业</h1><p>管理企业公开资料、协作成员和精细操作权限。</p></div><Space>{company.role === 'owner' && <Button icon={<SwapOutlined />} onClick={() => setTransferOpen(true)}>转移创建人</Button>}{canManageMembers && <Button type="primary" icon={<MailOutlined />} onClick={() => { setInviteResult(null); setInviteOpen(true); }}>邀请成员</Button>}</Space></div>
      {!canManageMembers && !can(company, 'profile') && <div className="panel company-profile"><p className="muted">当前账号没有成员与企业相关权限，请联系企业管理员开通「管理成员」或「企业资料」权限；线索收集请使用左侧独立菜单。</p></div>}
      <Tabs className="settings-tabs" activeKey={activeTab} onChange={setActiveTab} items={tabsItems} />
      <Modal title="邀请成员加入企业" open={inviteOpen} onCancel={() => setInviteOpen(false)} footer={null}>
        {!inviteResult ? <><p className="modal-intro">系统会识别邮箱是否已注册。已注册用户通过站内信或链接接受；未注册用户可快速注册。</p><Form form={inviteForm} layout="vertical" onFinish={invite}><Form.Item name="email" label="成员邮箱" rules={[{ required: true, message: '请输入邮箱' }, { validator: (_, value) => (!value || isEmail(value) ? Promise.resolve() : Promise.reject(new Error('请输入有效邮箱'))) }]}><Input prefix={<MailOutlined />} placeholder="name@company.com" /></Form.Item><Button block type="primary" htmlType="submit" icon={<SendOutlined />}>发送邀请</Button></Form></> : <div className="invite-result"><h3>邀请已发送</h3><p>{inviteResult.registered ? '该邮箱已注册，对方可在站内信中接受邀请。' : '该邮箱尚未注册，链接将引导对方快速注册。'}</p><Input.TextArea readOnly value={inviteResult.link} rows={2} /><Button block icon={<CopyOutlined />} onClick={async () => { await navigator.clipboard.writeText(inviteResult.link); message.success('邀请链接已复制'); }}>复制邀请链接</Button></div>}
      </Modal>
      {themePreview && <ProductPreviewModal
        data={{ ...DEMO_TRACE_DATA, company: { ...DEMO_TRACE_DATA.company, theme, themeConfig, sectionOrder } }}
        title={`公开档案风格预览 · ${TRACE_THEMES.find((item) => item.key === theme)?.label || ''}（示例档案数据）`}
        onClose={() => setThemePreview(false)}
      />}
      <PasswordResetModal
        open={Boolean(resetTarget)}
        title={`重置成员密码 · ${resetTarget?.name || ''}`}
        description="重置后该成员需使用新密码登录，请通过其他方式把新密码告知对方。"
        onCancel={() => setResetTarget(null)}
        onSubmit={submitReset}
      />
      <Modal title="转移企业创建人身份" open={transferOpen} onCancel={() => setTransferOpen(false)} onOk={transfer} okText="验证并转移" okButtonProps={{ danger: true }}>
        <p className="modal-intro">转移后您将变为普通成员，目标账号获得企业全部管理权限。此操作需要验证您的登录密码。</p>
        <Form form={transferForm} layout="vertical"><Form.Item name="userId" label="新创建人" rules={[{ required: true, message: '请选择成员' }]}><SelectMenu options={members.filter((item) => item.userId !== user.id).map((item) => ({ value: item.userId, label: `${item.name} · ${item.email}` }))} /></Form.Item><Form.Item name="password" label="当前账号密码" rules={[{ required: true, message: '请输入密码' }]}><Input.Password /></Form.Item></Form>
      </Modal>
    </div>
  );
}
