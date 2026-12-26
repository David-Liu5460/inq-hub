import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Space, Spin, Table, message } from 'antd';
import { BarChartOutlined, DownloadOutlined, EnvironmentOutlined, QrcodeOutlined, ReloadOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import SelectMenu from '../components/SelectMenu';
import api from '../api';
import { useApp } from '../store';

/** 访问统计自动刷新节流：5 分钟内不重复回源，服务端另有同周期缓存。 */
const REFRESH_INTERVAL = 5 * 60 * 1000;

/** 展示统计数据更新时间。 */
const formatUpdatedAt = (value) => (value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '');

function VisitTrendChart({ items }) {
  const width = 900; const height = 220; const padding = { left: 42, right: 18, top: 20, bottom: 34 };
  const maxViews = Math.max(1, ...items.map((item) => item.views));
  const x = (index) => padding.left + index * (width - padding.left - padding.right) / Math.max(1, items.length - 1);
  const y = (views) => padding.top + (height - padding.top - padding.bottom) * (1 - views / maxViews);
  const points = items.map((item, index) => `${x(index)},${y(item.views)}`).join(' ');
  const area = `${padding.left},${height - padding.bottom} ${points} ${width - padding.right},${height - padding.bottom}`;
  const labelIndexes = [...new Set([0, Math.floor((items.length - 1) / 2), items.length - 1])];
  return <div className="visit-trend-chart"><svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="逐日访问量趋势图">
    {[0, 0.5, 1].map((ratio) => <g key={ratio}><line x1={padding.left} x2={width - padding.right} y1={y(maxViews * ratio)} y2={y(maxViews * ratio)} /><text x={padding.left - 9} y={y(maxViews * ratio) + 4}>{Math.round(maxViews * ratio)}</text></g>)}
    {items.length > 0 && <><polygon points={area} /><polyline points={points} />{items.map((item, index) => <circle key={item.date} cx={x(index)} cy={y(item.views)} r="3"><title>{`${item.date}：${item.views} 次`}</title></circle>)}</>}
    {labelIndexes.map((index) => items[index] && <text className="date-label" key={index} x={x(index)} y={height - 9} textAnchor={index === 0 ? 'start' : index === items.length - 1 ? 'end' : 'middle'}>{items[index].date.slice(5)}</text>)}
  </svg></div>;
}

/** 仅保留访问统计；二维码的生成、查看与下载已收口到「产品信息」列表的展开面板。 */
export default function Traces() {
  const { company } = useApp();
  const navigate = useNavigate();
  const [products, setProducts] = useState([]);
  const [stats, setStats] = useState({ items: [], totalViews: 0, averageViews: 0, activeDays: 0 });
  const [statsDays, setStatsDays] = useState(30);
  const [statsProductId, setStatsProductId] = useState();
  const [statsLoading, setStatsLoading] = useState(false);
  const [regionStats, setRegionStats] = useState({ regions: [], logs: [], total: 0 });
  const [statsUpdatedAt, setStatsUpdatedAt] = useState(0);
  const [regionsUpdatedAt, setRegionsUpdatedAt] = useState(0);
  const lastRefreshRef = useRef(0);
  const loadedKeyRef = useRef('');

  const loadStats = useCallback(async (force = false) => {
    if (!company?.id) return;
    setStatsLoading(true);
    try {
      const result = await api.get('/traces/stats', { params: { days: statsDays, productId: statsProductId || undefined, refresh: force ? 1 : undefined } });
      setStats(result);
      setStatsUpdatedAt(Date.now());
    } finally { setStatsLoading(false); }
  }, [company?.id, statsDays, statsProductId]);
  const loadRegions = useCallback(async (force = false) => {
    if (!company?.id) return;
    try {
      const result = await api.get('/traces/stats/regions', { params: { productId: statsProductId || undefined, refresh: force ? 1 : undefined } });
      setRegionStats(result);
      setRegionsUpdatedAt(Date.now());
    } catch { setRegionStats({ regions: [], logs: [], total: 0 }); }
  }, [company?.id, statsProductId]);
  const refreshStats = useCallback(async (force = false) => {
    await Promise.all([loadStats(force), loadRegions(force)]);
  }, [loadStats, loadRegions]);
  const manualRefresh = useCallback(async () => {
    lastRefreshRef.current = Date.now();
    await refreshStats(true);
    message.success('访问统计已刷新');
  }, [refreshStats]);
  // 首次进入与筛选条件变化时拉取，5 分钟内不重复回源
  const statsKey = `${company?.id || ''}:${statsDays}:${statsProductId || ''}`;
  useEffect(() => {
    if (!company?.id) return;
    if (loadedKeyRef.current === statsKey && Date.now() - lastRefreshRef.current <= REFRESH_INTERVAL) return;
    loadedKeyRef.current = statsKey;
    lastRefreshRef.current = Date.now();
    refreshStats(false);
  }, [statsKey, refreshStats]);
  // 页面重新回到前台且数据已过期时自动刷新一次（替代持续轮询）
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastRefreshRef.current <= REFRESH_INTERVAL) return;
      lastRefreshRef.current = Date.now();
      refreshStats(false);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [refreshStats]);
  useEffect(() => { if (company?.id) api.get('/products/options').then(setProducts); }, [company?.id]);

  const exportStats = () => {
    const rows = ['日期,访问量（PV）', ...stats.items.map((item) => `${item.date},${item.views}`)];
    const blob = new Blob([`\uFEFF${rows.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
    const href = URL.createObjectURL(blob);
    const anchor = document.createElement('a'); anchor.href = href;
    anchor.download = `电池档案访问趋势-${statsDays}天.csv`; anchor.click();
    URL.revokeObjectURL(href);
  };

  return (
    <div className="page-container">
      <div className="page-heading">
        <div><span className="eyebrow">VISIT ANALYTICS</span><h1>访问统计</h1><p>统计公开档案的浏览量与访问来源。二维码的生成、查看与下载已统一收口到「产品信息」列表的展开面板。</p></div>
        <Space wrap><Button icon={<QrcodeOutlined />} onClick={() => navigate('/products')}>前往产品信息 · 发布二维码</Button></Space>
      </div>
      <section className="panel visit-stats-panel">
        <div className="visit-stats-header"><div className="visit-stats-heading"><BarChartOutlined /><div><h2>公开档案访问趋势</h2><p>统计公开页浏览量（PV），可查看周期表现或按产品筛选。</p></div></div><div className="visit-stats-actions"><SelectMenu ariaLabel="统计周期" value={statsDays} onChange={setStatsDays} style={{ width: 132 }} options={[{ value: 7, label: '近 7 天' }, { value: 30, label: '近 30 天' }, { value: 90, label: '近 90 天' }, { value: 180, label: '近半年' }, { value: 365, label: '近 1 年' }]} /><SelectMenu ariaLabel="按产品筛选" allowClear searchable placeholder="全部产品" value={statsProductId} onChange={setStatsProductId} style={{ width: 240 }} options={products.map((item) => ({ value: item.id, label: item.displayName || `${item.model} · ${item.productName}` }))} /><Button icon={<DownloadOutlined />} onClick={exportStats} disabled={!stats.items.length}>导出 CSV</Button><span className="visit-stats-updated">{statsUpdatedAt ? `更新于 ${formatUpdatedAt(statsUpdatedAt)}` : ''}</span><Button icon={<ReloadOutlined />} onClick={manualRefresh} loading={statsLoading}>刷新</Button></div></div>
        <div className="visit-stat-summary"><div><span>周期访问量</span><strong>{stats.totalViews}</strong></div><div><span>日均访问量</span><strong>{stats.averageViews}</strong></div><div><span>有访问天数</span><strong>{stats.activeDays}<small> / {statsDays}</small></strong></div></div>
        <Spin spinning={statsLoading}><VisitTrendChart items={stats.items} /></Spin>
      </section>
      <section className="panel visit-region-panel">
        <div className="visit-stats-header"><div className="visit-stats-heading"><EnvironmentOutlined /><div><h2>访问来源地区</h2><p>按访问者 IP 解析所在国家 / 省份 / 城市，便于判断客户分布。</p></div></div><div className="visit-stats-actions"><span className="visit-stats-updated">{regionsUpdatedAt ? `更新于 ${formatUpdatedAt(regionsUpdatedAt)}` : ''}</span></div></div>
        <div className="visit-region-blocks">
          <section className="visit-region-block">
            <div className="visit-region-block-head">
              <h3>地区分布</h3>
              <span className="visit-region-meta">共 {regionStats.total} 条访问记录 · {regionStats.regions.length} 个地区</span>
            </div>
            {regionStats.regions.length ? (
              <div className="visit-region-cards">
                {regionStats.regions.map((item) => {
                  const label = [item.country, item.region, item.city].filter(Boolean).join(' · ');
                  const percent = regionStats.total ? Math.max(Math.round((item.visits / regionStats.total) * 100), 4) : 0;
                  return (
                    <div className="visit-region-card" key={`${item.country}-${item.region || ''}-${item.city || ''}`} title={`${label} · ${item.visits} 次`}>
                      <div className="visit-region-card-top">
                        <span className="visit-region-card-name">{label}</span>
                        <span className="visit-region-card-count">{item.visits} 次</span>
                      </div>
                      <div className="visit-region-card-bar"><span style={{ width: `${percent}%` }} /></div>
                    </div>
                  );
                })}
              </div>
            ) : <p className="empty-hint">暂无访问记录。</p>}
          </section>
          <section className="visit-region-block">
            <div className="visit-region-block-head">
              <h3>最近访问</h3>
              <span className="visit-region-meta">最新 {regionStats.logs.length} 条访问明细</span>
            </div>
            {regionStats.logs.length ? (
              <Table
                className="visit-region-table"
                size="small"
                rowKey="id"
                pagination={false}
                columns={[
                  { title: '地区', dataIndex: 'country', width: '42%', render: (_, row) => [row.country, row.region, row.city].filter(Boolean).join(' · ') || '未知' },
                  { title: 'IP', dataIndex: 'ip', width: '28%', ellipsis: true },
                  { title: '时间', dataIndex: 'visitedAt', width: '30%', render: (value) => (value ? new Date(value).toLocaleString('zh-CN') : '-') },
                ]}
                dataSource={regionStats.logs}
              />
            ) : <p className="empty-hint">暂无访问记录。</p>}
          </section>
        </div>
      </section>
    </div>
  );
}
