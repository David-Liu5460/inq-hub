import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Button, DatePicker, Descriptions, Drawer, Empty, Input, Modal, Select, Space, Spin, Switch, Table, Tag, Timeline, Tooltip } from 'antd';
import { ReloadOutlined, SearchOutlined } from '@ant-design/icons';
import api from '../api';
import { useApp } from '../store';

const { RangePicker } = DatePicker;

const LEVEL_OPTIONS = [
  { value: '', label: '全部级别' },
  { value: 'ERROR', label: '错误' },
  { value: 'WARN', label: '警告' },
  { value: 'INFO', label: '信息' },
];
const LEVEL_META = {
  ERROR: { color: 'red', label: '错误' },
  WARN: { color: 'orange', label: '警告' },
  INFO: { color: 'green', label: '信息' },
};
// 记录类型：接口请求（早期日志没有 type 字段，带 method 的即请求）、页面访问、用户 / 系统动作、服务运行日志
const TYPE_OPTIONS = [
  { value: '', label: '全部类型' },
  { value: 'action', label: '用户 / 系统动作' },
  { value: 'request', label: '接口请求' },
  { value: 'page', label: '页面访问' },
  { value: 'system', label: '服务运行日志' },
];
const TYPE_META = {
  request: { color: 'default', label: '请求' },
  page: { color: 'cyan', label: '页面' },
  action: { color: 'geekblue', label: '动作' },
  system: { color: 'purple', label: '系统' },
};
const kindOf = (row) => row.type || (row.method ? 'request' : 'system');
// 调用方式：免登 = 用访问令牌（AI 客户端经 MCP 接入）代替登录态发起，日志里带令牌名
const ACCESS_OPTIONS = [{ value: 'token', label: '仅免登（访问令牌）' }, { value: 'session', label: '仅登录操作' }];
const TokenTag = ({ row }) => (row.apiTokenName ? <Tag color="purple" style={{ marginRight: 0 }}>免登 · {row.apiTokenName}</Tag> : null);
const statusText = (row) => (row.method ? `状态 ${row.status ?? '—'} · ${row.durationMs ?? 0} ms${row.durationMs >= 1000 ? '（慢请求）' : ''}` : '');
// 摘要：接口请求看请求体形状，动作看记录的参数，其余看说明
const summaryText = (row) => {
  if (row.body && Object.keys(row.body).length) return `请求体 ${JSON.stringify(row.body)}`;
  if (row.event && row.params) return JSON.stringify(row.params);
  return row.message || '—';
};
const PRE_STYLE = {
  maxHeight: 240, overflow: 'auto', background: '#f6f8f7', padding: 12,
  borderRadius: 8, fontSize: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-all',
};

// 日志 ts 由后端以 UTC ISO 串写入，直接截取字符串会少 8 小时；按浏览器本地时区展示。
const timeText = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  const pad = (part) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
};

export default function RemoteLogs() {
  const { user } = useApp();
  const [query, setQuery] = useState({ level: '', type: '', access: '', keyword: '', traceId: '', apiPath: '', companyId: '', date: '', from: '', to: '', page: 1 });
  const [range, setRange] = useState(null);
  const [data, setData] = useState({ items: [], total: 0, page: 1, pageSize: 10 });
  const [fileDates, setFileDates] = useState([]);
  const [loading, setLoading] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [error, setError] = useState('');
  const [detail, setDetail] = useState(null);
  const [chain, setChain] = useState({ open: false, traceId: '', items: [], loading: false });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await api.get('/admin/remote-logs/list', { params: query, silent: true });
      setData(result);
      setError('');
    } catch (requestError) {
      setError(requestError?.friendlyMessage || '远程日志加载失败');
    } finally { setLoading(false); }
  }, [query]);

  const loadFiles = useCallback(async () => {
    try {
      const result = await api.get('/admin/remote-logs/files', { silent: true });
      setFileDates([...new Set((result.items || []).map((item) => item.date))]);
    } catch { /* 文件列表不可用时仍可按全部日期查询 */ }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { void loadFiles(); }, [loadFiles]);
  useEffect(() => {
    if (!autoRefresh) return undefined;
    const timer = setInterval(() => { void load(); }, 5000);
    return () => clearInterval(timer);
  }, [autoRefresh, load]);

  const update = (patch) => setQuery((current) => ({ ...current, ...patch, page: 1 }));

  const openChain = async (traceId) => {
    setChain({ open: true, traceId, items: [], loading: true });
    try {
      const result = await api.get('/admin/remote-logs/trace', { params: { traceId, date: query.date || undefined }, silent: true });
      setChain({ open: true, traceId, items: result.items || [], loading: false });
    } catch (requestError) {
      setChain({ open: true, traceId, items: [], loading: false });
      setError(requestError?.friendlyMessage || '请求链路加载失败');
    }
  };

  if (!user?.isSuperuser) {
    return <div className="page-container"><Alert type="error" showIcon message="无权访问" description="远程日志仅系统管理员可见，用于排查接口错误与慢请求。" /></div>;
  }

  const columns = [
    { title: '时间', dataIndex: 'ts', width: 165, render: timeText },
    { title: '级别', dataIndex: 'level', width: 80, render: (level) => { const meta = LEVEL_META[level] || { color: 'default', label: level || '—' }; return <Tag color={meta.color}>{meta.label}</Tag>; } },
    { title: 'Trace-ID', dataIndex: 'traceId', width: 180, render: (value) => value ? <Button type="link" size="small" style={{ padding: 0 }} onClick={(event) => { event.stopPropagation(); void openChain(value); }}>{String(value).slice(0, 18)}…</Button> : '—' },
    { title: '用户 / 企业', dataIndex: 'userName', width: 190, render: (value, row) => <div className="product-cell"><b>{value || (row.userId ? `用户 #${row.userId}` : '未登录')}</b><span>{row.companyId ? `企业 #${row.companyId}` : '—'}</span>{row.apiTokenName && <TokenTag row={row} />}</div> },
    { title: '动作 / 请求', key: 'request', width: 320, render: (_, row) => {
      const meta = TYPE_META[kindOf(row)] || { color: 'default', label: row.type || '—' };
      return <div className="product-cell">
        <b><Tag color={meta.color} style={{ marginRight: 6 }}>{meta.label}</Tag>{row.event || `${row.method || ''} ${row.path || ''}`.trim() || '—'}</b>
        <span>{[row.message, statusText(row), row.device].filter(Boolean).join(' · ')}</span>
      </div>;
    } },
    { title: '内容摘要', key: 'summary', ellipsis: true, render: (_, row) => summaryText(row) },
  ];

  return (
    <div className="page-container">
      <div className="page-heading">
        <div><span className="eyebrow">SYSTEM LOGS</span><h1>远程日志</h1><p>查看接口请求、页面访问、用户动作（保存 / 发布 / 翻译……）与服务运行日志，按 Trace-ID 串联完整链路；日志保留 30 天，仅系统管理员可见。</p></div>
        <Space wrap>
          <span className="muted">自动刷新（5 秒）</span><Switch checked={autoRefresh} onChange={setAutoRefresh} />
          <Button icon={<ReloadOutlined />} onClick={() => { void load(); void loadFiles(); }}>刷新</Button>
        </Space>
      </div>
      {error && <Alert type="error" showIcon message="日志读取失败" description={error} style={{ marginBottom: 16 }} />}
      <div className="filter-bar">
        <Select value={query.level} onChange={(level) => update({ level })} options={LEVEL_OPTIONS} style={{ width: 130 }} />
        <Select value={query.type} onChange={(type) => update({ type })} options={TYPE_OPTIONS} style={{ width: 160 }} />
        <Select allowClear placeholder="全部调用方式" value={query.access || undefined} onChange={(access) => update({ access: access || '' })} options={ACCESS_OPTIONS} style={{ width: 170 }} />
        <Select allowClear placeholder="全部日期" value={query.date || undefined} onChange={(date) => update({ date: date || '' })} options={fileDates.map((date) => ({ value: date, label: date }))} style={{ width: 160 }} />
        <RangePicker showTime format="YYYY-MM-DD HH:mm" value={range} onChange={(values) => {
          setRange(values);
          update({ from: values?.[0] ? values[0].toISOString() : '', to: values?.[1] ? values[1].toISOString() : '' });
        }} />
        <Input allowClear prefix={<SearchOutlined />} placeholder="关键词（动作名 / 路径 / 用户名 / 报错）" value={query.keyword} onChange={(event) => update({ keyword: event.target.value })} style={{ width: 260 }} />
        <Input allowClear placeholder="Trace-ID" value={query.traceId} onChange={(event) => update({ traceId: event.target.value })} style={{ width: 190 }} />
        <Input allowClear placeholder="接口路径" value={query.apiPath} onChange={(event) => update({ apiPath: event.target.value })} style={{ width: 170 }} />
        <Input allowClear placeholder="企业 ID" value={query.companyId} onChange={(event) => update({ companyId: event.target.value })} style={{ width: 100 }} />
        <Button type="primary" onClick={() => void load()}>查询</Button>
        <Button onClick={() => { setRange(null); setQuery({ level: '', type: '', access: '', keyword: '', traceId: '', apiPath: '', companyId: '', date: '', from: '', to: '', page: 1 }); }}>重置</Button>
      </div>
      <div className="panel table-panel">
        <Table
          rowKey={(row) => `${row.ts}-${row.traceId}-${row.type || ''}-${row.event || ''}-${row.method}-${row.path}-${row.status}`}
          loading={loading}
          columns={columns}
          dataSource={data.items}
          scroll={{ x: 1100 }}
          onRow={(row) => ({ onClick: () => setDetail(row), style: { cursor: 'pointer' } })}
          pagination={{
            current: query.page, pageSize: data.pageSize || 10, total: data.total,
            showTotal: (total) => `共 ${total} 条`,
            onChange: (page) => setQuery((current) => ({ ...current, page })),
          }}
        />
      </div>

      <Modal title="日志详情" open={Boolean(detail)} onCancel={() => setDetail(null)} footer={null} width={760}>
        {detail && <>
          <Descriptions size="small" column={2} bordered items={[
            { key: 'time', label: '时间', children: timeText(detail.ts) },
            { key: 'level', label: '级别', children: (LEVEL_META[detail.level] || {}).label || detail.level },
            { key: 'kind', label: '类型 / 动作', children: `${(TYPE_META[kindOf(detail)] || {}).label || detail.type || '—'}${detail.event ? ` · ${detail.event}` : ''}` },
            { key: 'trace', label: 'Trace-ID', children: detail.traceId || '—' },
            { key: 'user', label: '用户 / 企业', children: `${detail.userName || (detail.userId ? `#${detail.userId}` : '未登录')}${detail.companyId ? ` · 企业 #${detail.companyId}` : ''}` },
            // 免登：带 apiTokenName 的请求与动作都来自访问令牌（AI 客户端经 MCP 接入），不是本人登录后操作
            { key: 'access', label: '调用方式', children: detail.apiTokenName ? <TokenTag row={detail} /> : (detail.userId ? '登录操作' : '未登录') },
            { key: 'request', label: '请求', children: detail.method ? `${detail.method} ${detail.path}` : '—（后台任务 / 服务日志）' },
            { key: 'status', label: '状态 / 耗时', children: detail.method ? `${detail.status ?? '—'} / ${detail.durationMs ?? 0} ms` : '—' },
            { key: 'ip', label: '来源 IP', children: detail.ip || '—' },
            { key: 'device', label: '设备', children: detail.device || '—' },
            { key: 'message', label: '说明', children: detail.message || '—' },
          ]} />
          {detail.stack && <><h4>错误堆栈</h4><pre style={PRE_STYLE}>{detail.stack}</pre></>}
          <h4>{detail.event ? '动作详情（已脱敏）' : '请求参数（已脱敏）'}</h4>
          <pre style={PRE_STYLE}>{JSON.stringify({ query: detail.query || {}, body: detail.params || {} }, null, 2)}</pre>
          <h4>原始记录</h4>
          <pre style={PRE_STYLE}>{JSON.stringify(detail, null, 2)}</pre>
        </>}
      </Modal>

      <Drawer title={`请求链路 · ${chain.traceId}`} open={chain.open} onClose={() => setChain((current) => ({ ...current, open: false }))} width={720}>
        <Spin spinning={chain.loading}>
          {!chain.loading && !chain.items.length && <Empty description="未找到同一 Trace-ID 的其它日志（可能已被轮转清理）" />}
          {chain.items.length > 0 && <Timeline items={chain.items.map((item, index) => ({
            key: `${item.ts}-${index}`,
            color: item.level === 'ERROR' ? 'red' : item.level === 'WARN' ? 'orange' : 'green',
            children: <div>
              <b>{timeText(item.ts)}</b> <Tag color={(LEVEL_META[item.level] || {}).color}>{(LEVEL_META[item.level] || {}).label || item.level}</Tag>
              <Tag color={(TYPE_META[kindOf(item)] || {}).color}>{(TYPE_META[kindOf(item)] || {}).label || item.type || '请求'}</Tag>
              {item.event && <b>{item.event}</b>}
              <div>{item.message || (item.method ? `${item.method} ${item.path}` : '')}{statusText(item) ? ` · ${statusText(item)}` : ''}</div>
              <Tooltip title="查看完整记录"><Button type="link" size="small" style={{ padding: 0 }} onClick={() => setDetail(item)}>详情</Button></Tooltip>
            </div>,
          }))} />}
        </Spin>
      </Drawer>
    </div>
  );
}
