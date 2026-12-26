import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Card, Form, Image, Input, Modal, Popconfirm, Space, Table, Tag, Tooltip, Typography, message } from 'antd';
import { CheckCircleOutlined, CopyOutlined, EditOutlined, FieldTimeOutlined, PauseCircleOutlined, PlayCircleOutlined, PlusOutlined } from '@ant-design/icons';
import workbuddyConnectorShot from '../assets/guide/workbuddy-connector.png';
import workbuddyConfigShot from '../assets/guide/workbuddy-connector-config.png';
import workbuddyChatShot from '../assets/guide/workbuddy-connector-chat.png';
import api from '../api';
import SelectMenu from '../components/SelectMenu';
import { can, useApp } from '../store';

/** 访问令牌权限三级递进：只读只能查询；可修改能新建草稿、批量改产品、翻译、回滚；可修改并发布另能发布。删除不对令牌开放。 */
const SCOPE_OPTIONS = [
  { value: 'read', label: '只读：只能查询产品' },
  { value: 'write', label: '可修改：查询、新建草稿、批量修改产品、翻译、回滚版本' },
  { value: 'publish', label: '可修改并发布：在「可修改」基础上还能把产品发布到公开页' },
];
const ScopeTag = ({ value }) => (value === 'publish' ? <Tag color="red">可修改并发布</Tag> : value === 'write' ? <Tag color="orange">可修改</Tag> : <Tag>只读</Tag>);
// 有效期档位由后端下发（1 天临时 / 1 周 / 1 个月 / 3 个月 / 1 年 / 永久有效），前端不硬编码

const showTime = (value) => (value ? String(value).replace('T', ' ').slice(0, 16) : '—');

const copyText = async (text) => {
  try {
    await navigator.clipboard.writeText(text);
    message.success('已复制');
  } catch { message.warning('复制失败，请手动选中复制'); }
};

/** MCP 地址对应的主域名：WorkBuddy「连接配置」里的「服务地址」只填主机名，不带 https:// 和路径。 */
const hostOf = (url) => { try { return new URL(url).host; } catch { return ''; } };
/** 从「复制配置」接口返回的配置里取出令牌明文（请求头 Authorization: Bearer 令牌）。 */
const tokenOfConfig = (config) => String(config?.mcpServers?.['battery-qrcode']?.headers?.Authorization || '').replace(/^Bearer\s+/i, '');

const SHOT_STYLE = { objectFit: 'contain', borderRadius: 8, border: '1px solid #e3e8e5' };

/**
 * 在 WorkBuddy 里启用「电池追溯查询服务」连接器的图文指引，分三步各配一张截图：
 * ① 连接器页搜「电池」并启用；② 连接配置里填 AI 访问令牌与服务地址；③ 对话框输入 @ 选用连接器。
 * @param tokenStep 「AI 访问令牌」一栏填什么：创建弹窗里是上方刚复制的令牌，页面上要用「复制令牌」
 * @param host 「服务地址」一栏要填的本站主域名
 */
function WorkBuddyConnectorGuide({ tokenStep, host }) {
  return <div className="wb-guide-list">
    <div className="wb-guide">
      <ol className="wb-guide-steps">
        <li>打开 WorkBuddy，点左侧「助理」下的 <b>专家 / 技能 / 连接器</b>。</li>
        <li>在顶部切到 <b>连接器</b> 页签，搜索 <b>电池追溯查询服务</b>（或直接搜「电池」）。</li>
        <li>找到 <b>电池追溯查询服务</b> 卡片，点右侧开关启用，弹出「连接配置」。</li>
      </ol>
      <Image src={workbuddyConnectorShot} width="100%" style={SHOT_STYLE} preview={{ mask: '查看大图' }}
        alt="WorkBuddy 连接器页：顶部「连接器」页签，搜索框里搜「电池」，结果里是「电池追溯查询服务」卡片，右侧为启用开关" />
    </div>
    <div className="wb-guide">
      <ol className="wb-guide-steps" start={4}>
        <li>在「连接配置」里填写两栏：<b>AI 访问令牌</b>填{tokenStep}；<b>服务地址</b>填 <b>{host || '本站主域名'}</b>。点 <b>保存并连接</b>。</li>
      </ol>
      <Image src={workbuddyConfigShot} width="100%" style={SHOT_STYLE} preview={{ mask: '查看大图' }}
        alt="WorkBuddy「电池追溯查询服务连接配置」弹窗：AI 访问令牌一栏填 bpat_ 开头的访问令牌，服务地址一栏填主域名 battery.inmark-tech.com，右下角是「保存并连接」按钮" />
    </div>
    <div className="wb-guide">
      <ol className="wb-guide-steps" start={5}>
        <li>回到对话框，输入 <b>@</b>，在连接器列表里可以看到「电池追溯查询服务」已开启，选中它即可开始使用。</li>
      </ol>
      <Image src={workbuddyChatShot} width="100%" style={SHOT_STYLE} preview={{ mask: '查看大图' }}
        alt="WorkBuddy 对话框输入 @ 后弹出的连接器列表：「电池追溯查询服务」开关已开启" />
    </div>
    <p className="muted" style={{ fontSize: 12, margin: '0 0 16px' }}>搜不到这个连接器，或使用 Claude、Cursor 等其它 AI 工具：点右上角「自定义连接器」粘贴「复制配置」得到的配置，或把配置粘到该工具的 MCP 配置文件（mcp.json）里。</p>
  </div>;
}

/**
 * 新建令牌成功后显示明文与配置。之后也能在列表的「复制令牌」里再次取回明文。
 * 这里默认展示环境变量占位符的写法（更安全）；想要开箱即用的可以点「复制完整配置」。
 */
function TokenResultModal({ created, onClose }) {
  const configText = created ? JSON.stringify(created.mcp.config, null, 2) : '';
  const fullConfig = created ? JSON.stringify({
    mcpServers: { 'battery-qrcode': { ...created.mcp.config.mcpServers['battery-qrcode'], headers: { Authorization: `Bearer ${created.token}` } } },
  }, null, 2) : '';
  return <Modal open={Boolean(created)} title="令牌已创建" okText="我已保存" onOk={onClose} onCancel={onClose} width={860} maskClosable={false}>
    <Alert type="warning" showIcon message="请立即保存令牌明文。之后也可以在本令牌所在行的「复制令牌」里再次获取；令牌暂停或过期后不能再复制。" style={{ marginBottom: 16 }} />
    <Typography.Text strong>访问令牌</Typography.Text>
    <Input.Search readOnly value={created?.token || ''} style={{ margin: '6px 0 16px' }} enterButton={<><CopyOutlined /> 复制</>} onSearch={() => copyText(created?.token || '')} />
    <Typography.Text strong>接入方式</Typography.Text>
    <ol style={{ paddingLeft: 20, lineHeight: 1.9 }}>
      <li>使用 WorkBuddy：在连接器里搜「电池」，启用「电池追溯查询服务」，在「连接配置」里填入上方复制的访问令牌和服务地址（步骤见下方）。</li>
      <li>使用 Claude、Cursor 等其它 AI 工具：在其 MCP 配置文件里加入下面这段，保存后重新连接；也可以点下方「复制完整配置」，直接粘贴带真实令牌的配置。</li>
      <li>配置文件写法默认用环境变量 <Typography.Text code>BATTERY_MCP_TOKEN</Typography.Text> 占位，不要把令牌明文直接写进配置文件。</li>
    </ol>
    <pre className="api-token-config">{configText}</pre>
    <div style={{ marginBottom: 12 }}>
      <Button icon={<CopyOutlined />} onClick={() => copyText(fullConfig)}>复制完整配置（含真实令牌，可直接粘贴）</Button>
    </div>
    <Typography.Paragraph className="wb-guide-title">在 WorkBuddy 里接入（点「查看大图」可放大）</Typography.Paragraph>
    <WorkBuddyConnectorGuide tokenStep="上方复制的访问令牌" host={hostOf(created?.mcp?.url)} />
    <Typography.Text type="secondary" style={{ display: 'block', marginTop: 12 }}>MCP 地址：<Typography.Text code>{created?.mcp.url}</Typography.Text>。AI 助手通过它查询主产品与子产品、批量修改、新建产品与子产品、关联已有产品为子产品、触发翻译、查看版本历史并回滚；修改、新建、关联、发布默认只返回预览，由 AI 向你确认后才会真正执行。</Typography.Text>
  </Modal>;
}

export default function ApiTokens() {
  const { company } = useApp();
  const [items, setItems] = useState([]);
  const [mcp, setMcp] = useState(null);
  // 高级功能（加购包）状态：未加购时不能创建令牌、AI 客户端也连不上
  const [premium, setPremium] = useState({ active: false, message: '' });
  // 当前账号可创建的最高权限由本人权限决定（没有「编辑信息」只能只读，没有「发布信息」创建不了可修改并发布）
  const [allowedScopes, setAllowedScopes] = useState(['read', 'write', 'publish']);
  const scopeOptions = SCOPE_OPTIONS.filter((item) => allowedScopes.includes(item.value));
  const [expiryOptions, setExpiryOptions] = useState([
    { value: 1, label: '1 天（临时使用）' }, { value: 7, label: '1 周' }, { value: 30, label: '1 个月' },
    { value: 90, label: '3 个月' }, { value: 365, label: '1 年' }, { value: 0, label: '永久有效' },
  ]);
  // 管理入口按「AI 访问令牌」权限开放：管理员默认有，其它成员由管理员授权
  const canManage = can(company, 'api_tokens');
  const [loading, setLoading] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState(null);
  const [form] = Form.useForm();

  const load = useCallback(async () => {
    // 切到没有该权限的企业时清空列表，避免残留上一个企业的令牌
    if (!company?.id || !canManage) { setItems([]); return; }
    setLoading(true);
    try {
      const data = await api.get(`/companies/${company.id}/api-tokens`, { silent: true });
      setItems(data.items || []);
      setMcp(data.mcp || null);
      setPremium({ active: Boolean(data.premiumActive), message: data.premiumMessage || '' });
      setAllowedScopes(data.allowedScopes || ['read']);
      if (data.expiryOptions?.length) setExpiryOptions(data.expiryOptions);
    } catch (error) {
      message.error(error?.friendlyMessage || '加载令牌列表失败');
    } finally { setLoading(false); }
  }, [company?.id, canManage]);
  useEffect(() => { load(); }, [load]);

  const create = async () => {
    const values = await form.validateFields();
    setCreating(true);
    try {
      const data = await api.post(`/companies/${company.id}/api-tokens`, values);
      setCreated({ token: data.token, mcp: data.mcp });
      setCreateOpen(false);
      form.resetFields();
      load();
    } catch (error) {
      message.error(error?.friendlyMessage || '创建令牌失败');
    } finally { setCreating(false); }
  };
  const pause = async (record) => {
    await api.delete(`/companies/${company.id}/api-tokens/${record.id}`);
    message.success('令牌已暂停使用，可在列表恢复');
    load();
  };

  // 取回令牌明文（带真实令牌，服务端按 WARN 级别留痕）：mode='token' 只复制令牌，供 WorkBuddy「连接配置」的「AI 访问令牌」一栏使用；
  // mode='config' 复制完整 MCP 配置（mcpServers 格式），供其它 AI 工具的配置文件使用
  const [copyingId, setCopyingId] = useState(null);
  const [scopeTarget, setScopeTarget] = useState(null);
  const [scopeValue, setScopeValue] = useState('read');
  const [savingScope, setSavingScope] = useState(false);
  const openScope = (record) => {
    setScopeTarget(record);
    // 令牌权限可能高于本人当前可设置的权限（例如管理员降权后），此时默认落到可用的最低档
    setScopeValue(scopeOptions.some((item) => item.value === record.scope) ? record.scope : (scopeOptions[0]?.value || 'read'));
  };
  const submitScope = async () => {
    setSavingScope(true);
    try {
      const result = await api.put(`/companies/${company.id}/api-tokens/${scopeTarget.id}/scope`, { scope: scopeValue });
      message.success(result.message || '权限已更新');
      setScopeTarget(null);
      load();
    } catch (error) {
      message.error(error?.friendlyMessage || '修改权限失败');
    } finally { setSavingScope(false); }
  };
  const [expiryTarget, setExpiryTarget] = useState(null);
  const [expiryValue, setExpiryValue] = useState(90);
  const [savingExpiry, setSavingExpiry] = useState(false);
  const daysFromExpiry = (record) => {
    if (!record?.expires_at) return 0;
    return Math.round((new Date(record.expires_at).getTime() - Date.now()) / 86400000);
  };
  const openExpiry = (record) => {
    setExpiryTarget(record);
    // 现有过期时间不一定刚好落在档位上，closest 档位作为默认值
    const days = daysFromExpiry(record);
    setExpiryValue(expiryOptions.reduce((best, item) => Math.abs(item.value - days) < Math.abs(best - days) ? item.value : best, expiryOptions[0]?.value ?? 30));
  };
  const submitExpiry = async () => {
    setSavingExpiry(true);
    try {
      const result = await api.put(`/companies/${company.id}/api-tokens/${expiryTarget.id}/expiry`, { expiresInDays: expiryValue });
      message.success(result.message || '有效期已更新');
      setExpiryTarget(null);
      load();
    } catch (error) {
      message.error(error?.friendlyMessage || '修改有效期失败');
    } finally { setSavingExpiry(false); }
  };
  const [resumeTarget, setResumeTarget] = useState(null);
  const [resumeDays, setResumeDays] = useState(90);
  const [resuming, setResuming] = useState(false);
  const openResume = (record) => {
    setResumeTarget(record);
    // -1 = 保持原有效期；已过期的令牌必须重设有效期才能恢复，默认给 1 个月
    setResumeDays(daysFromExpiry(record) > 0 ? -1 : 30);
  };
  const submitResume = async () => {
    setResuming(true);
    try {
      const result = await api.post(`/companies/${company.id}/api-tokens/${resumeTarget.id}/resume`, resumeDays === -1 ? {} : { expiresInDays: resumeDays });
      message.success(result.message || '令牌已恢复使用');
      setResumeTarget(null);
      load();
    } catch (error) {
      message.error(error?.friendlyMessage || '恢复失败');
    } finally { setResuming(false); }
  };
  const copyFromServer = async (record, mode) => {
    setCopyingId(record.id);
    try {
      const data = await api.get(`/companies/${company.id}/api-tokens/${record.id}/config`, { silent: true });
      const token = tokenOfConfig(data.config);
      if (mode === 'token' && token) {
        await copyText(token);
        message.success('已复制访问令牌，可粘贴到 WorkBuddy 连接配置的「AI 访问令牌」一栏');
      } else {
        await copyText(JSON.stringify(data.config, null, 2));
        message.success('已复制 MCP 配置，可直接粘贴到 AI 工具的 MCP 配置文件（mcp.json）');
      }
    } catch (error) {
      message.error(error?.friendlyMessage || (mode === 'token' ? '复制令牌失败' : '复制配置失败'));
    } finally { setCopyingId(null); }
  };
  const isActive = (record) => !record.revoked_at && !(record.expires_at && new Date(record.expires_at).getTime() < Date.now());

  const statusOf = (record) => {
    if (record.revoked_at) return <Tag icon={<PauseCircleOutlined />} color="default">已暂停</Tag>;
    if (record.expires_at && new Date(record.expires_at).getTime() < Date.now()) return <Tag color="default">已过期</Tag>;
    return <Tag icon={<CheckCircleOutlined />} color="success">有效</Tag>;
  };
  const columns = [
    { title: '名称', dataIndex: 'name', width: 180, render: (value, record) => <Space direction="vertical" size={0}><b>{value}</b><span className="muted">{record.token_prefix}…</span></Space> },
    { title: '权限', dataIndex: 'scope', width: 140, render: (value) => <ScopeTag value={value} /> },
    { title: '状态', key: 'status', width: 100, render: (_, record) => statusOf(record) },
    { title: '创建时间', dataIndex: 'created_at', width: 150, render: showTime },
    { title: '过期时间', dataIndex: 'expires_at', width: 150, render: (value) => (value ? showTime(value) : '永不过期') },
    { title: '最近使用', dataIndex: 'last_used_at', width: 150, render: showTime },
    { title: '操作', key: 'actions', width: 420, render: (_, record) => {
      if (record.revoked_at) return <Button type="link" size="small" icon={<PlayCircleOutlined />} onClick={() => openResume(record)}>恢复使用</Button>;
      const expired = record.expires_at && new Date(record.expires_at).getTime() < Date.now();
      if (expired) return <Button type="link" size="small" icon={<FieldTimeOutlined />} onClick={() => openExpiry(record)}>修改有效期</Button>;
      return <Space size={0}>
        <Button type="link" size="small" icon={<CopyOutlined />} loading={copyingId === record.id} onClick={() => copyFromServer(record, 'token')}>复制令牌</Button>
        <Button type="link" size="small" icon={<CopyOutlined />} loading={copyingId === record.id} onClick={() => copyFromServer(record, 'config')}>复制配置</Button>
        <Button type="link" size="small" icon={<EditOutlined />} onClick={() => openScope(record)}>修改权限</Button>
        <Button type="link" size="small" icon={<FieldTimeOutlined />} onClick={() => openExpiry(record)}>修改有效期</Button>
        <Popconfirm title={`暂停令牌「${record.name}」？`} description="使用该令牌的 AI 客户端会立即失效；之后可在列表恢复，令牌明文不变。" okText="暂停使用" okButtonProps={{ danger: true }} onConfirm={() => pause(record)}>
          <Button type="link" size="small" danger icon={<PauseCircleOutlined />}>暂停使用</Button>
        </Popconfirm>
      </Space>;
    } },
  ];

  if (!canManage) return <div className="page-container">
    <div className="page-heading">
      <div>
        <span className="eyebrow">AI INTEGRATION</span>
        <h1>AI 访问令牌</h1>
      </div>
    </div>
    <Alert type="info" showIcon message="当前账号没有「AI 访问令牌」权限"
      description={<span>请企业管理员在「成员与企业 → 成员与权限」里为你勾选「AI 访问令牌」。<Link to="/members">前往成员与企业</Link></span>} />
  </div>;

  return <div className="page-container">
    <div className="page-heading">
      <div>
        <span className="eyebrow">AI INTEGRATION</span>
        <h1>AI 访问令牌</h1>
        <p>创建访问令牌后，WorkBuddy、Claude 等 AI 客户端可通过 MCP 连接器进行查询和修改本企业的产品。令牌以你的身份调用，权限不超过你本人；每位成员只能管理自己创建的令牌。</p>
      </div>
      <Tooltip title={premium.message || ''}><Button type="primary" icon={<PlusOutlined />} disabled={!premium.active} onClick={() => setCreateOpen(true)}>创建令牌</Button></Tooltip>
    </div>
    {!premium.active && <Alert type="warning" showIcon style={{ marginBottom: 16 }} message="MCP 属于高级功能，需要额外付费"
      description={<span>{premium.message}。加购后即可创建令牌并接入；已有令牌在高级功能到期后也会失效。<Link to="/members">查看套餐与高级功能加购</Link></span>} />}
    <Alert type="info" showIcon style={{ marginBottom: 16 }}
      message="AI 助手能做什么"
      description={<span>搜索产品、查询产品详情、按型号或产品 ID 批量修改产品、触发多语言翻译、查看版本历史、回滚到历史版本。<b>批量修改、新建、发布默认只返回预览，AI 向你确认后才会真正执行。</b>新建的产品默认是草稿，不会直接对外公开。令牌不能删除产品，也不能修改企业设置；可修改的令牌修改已发布的产品后，仍需重新发布才会更新公开页。</span>} />
    <Card>
      <Table rowKey="id" loading={loading} columns={columns} dataSource={items} pagination={false} locale={{ emptyText: '还没有创建访问令牌' }} />
      {mcp && <div className="api-token-endpoint">MCP 地址：<Typography.Text code copyable={{ text: mcp.url }}>{mcp.url}</Typography.Text>，请求头 <Typography.Text code>Authorization: Bearer 令牌</Typography.Text>。WorkBuddy 连接配置里的「服务地址」填 <Typography.Text code copyable={{ text: hostOf(mcp.url) }}>{hostOf(mcp.url)}</Typography.Text></div>}
    </Card>
    <Card className="wb-guide-card" title="在 WorkBuddy 里接入" extra={<Link to="/guide?section=api-tokens">查看完整教程</Link>}>
      <p className="muted" style={{ marginTop: -8 }}>WorkBuddy 的连接器里已上架「电池追溯查询服务」，启用后在「连接配置」里填入访问令牌和服务地址即可使用，不需要手工粘贴配置。</p>
      <WorkBuddyConnectorGuide tokenStep="访问令牌（在令牌所在行点「复制令牌」；还没有令牌的，先点右上角「创建令牌」）" host={mcp ? hostOf(mcp.url) : ''} />
    </Card>
    <Modal open={createOpen} title="创建访问令牌" okText="创建" confirmLoading={creating} onOk={create} onCancel={() => setCreateOpen(false)} destroyOnHidden>
      <Alert type="warning" showIcon message="建议先用只读令牌试用。可修改的令牌能让 AI 直接改动产品内容；「可修改并发布」还能把内容发布到公开页、立即对外生效，请只给信得过的客户端。" style={{ marginBottom: 16 }} />
      <Form form={form} layout="vertical" initialValues={{ name: '', scope: 'read', expiresInDays: 90 }} destroyOnClose>
        <Form.Item name="name" label="令牌名称" extra="用来区分是哪个客户端在用，例如「WorkBuddy - 张三的电脑」" rules={[{ required: true, whitespace: true, message: '请输入令牌名称' }, { max: 80, message: '最多 80 字' }]}>
          <Input placeholder="例如：WorkBuddy" maxLength={80} />
        </Form.Item>
        <Form.Item name="scope" label="权限" rules={[{ required: true }]} extra="令牌权限不超过你本人：有「编辑信息」权限才能创建可修改令牌，有「发布信息」权限才能创建「可修改并发布」令牌">
          <SelectMenu options={scopeOptions} />
        </Form.Item>
        <Form.Item name="expiresInDays" label="有效期" rules={[{ required: true }]} extra="到期后自动失效，可随时在列表修改有效期；「1 天」适合临时使用">
          <SelectMenu options={expiryOptions} />
        </Form.Item>
      </Form>
    </Modal>
    <TokenResultModal created={created} onClose={() => setCreated(null)} />
    <Modal open={Boolean(scopeTarget)} title={`修改令牌权限 · ${scopeTarget?.name || ''}`} okText="保存" confirmLoading={savingScope} onOk={submitScope} onCancel={() => setScopeTarget(null)} destroyOnHidden>
      <Alert type="info" showIcon message="修改后立即生效，AI 客户端无需重新配置" description="令牌明文不变，已填在 WorkBuddy 或其它 MCP 客户端里的令牌可继续使用；降低权限后，AI 助手会立刻失去对应的修改 / 发布能力。" style={{ marginBottom: 16 }} />
      <div className="form-field">
        <label>新权限</label>
        <SelectMenu options={scopeOptions} value={scopeValue} onChange={setScopeValue} />
        {scopeTarget && !scopeOptions.some((item) => item.value === scopeTarget.scope) && <div className="form-hint">该令牌当前权限高于你本人可设置的权限，请降低。</div>}
      </div>
    </Modal>
    <Modal open={Boolean(expiryTarget)} title={`修改有效期 · ${expiryTarget?.name || ''}`} okText="保存" confirmLoading={savingExpiry} onOk={submitExpiry} onCancel={() => setExpiryTarget(null)} destroyOnHidden>
      <Alert type="info" showIcon message="修改后立即生效，AI 客户端无需重新配置" description="有效期从当前时刻重新计算；令牌明文和权限不变。设为「1 天（临时使用）」可用于短期授权。" style={{ marginBottom: 16 }} />
      <div className="form-field">
        <label>新有效期</label>
        <SelectMenu options={expiryOptions} value={expiryValue} onChange={setExpiryValue} />
      </div>
    </Modal>
    <Modal open={Boolean(resumeTarget)} title={`恢复令牌 · ${resumeTarget?.name || ''}`} okText="恢复使用" confirmLoading={resuming} onOk={submitResume} onCancel={() => setResumeTarget(null)} destroyOnHidden>
      <Alert type="info" showIcon message="恢复后令牌立即可用，AI 客户端无需重新配置" description="令牌明文与权限都保持不变。若原有效期已过，必须重新选择一个新的有效期。" style={{ marginBottom: 16 }} />
      <div className="form-field">
        <label>恢复后的有效期</label>
        <SelectMenu options={[{ value: -1, label: '保持原有效期不变' }, ...expiryOptions]} value={resumeDays} onChange={setResumeDays} />
      </div>
    </Modal>
  </div>;
}
