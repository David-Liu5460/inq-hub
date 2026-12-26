import React, { useCallback, useEffect, useState } from 'react';
import { Button, List, Table, Tag } from 'antd';
import { ArrowRightOutlined, CheckCircleOutlined, ClockCircleOutlined, EyeOutlined, FileProtectOutlined, ProductOutlined, QrcodeOutlined, WarningOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import api from '../api';
import { useApp } from '../store';

export default function Dashboard() {
  const { company, user } = useApp();
  const [data, setData] = useState(null);
  const navigate = useNavigate();
  const [expiring, setExpiring] = useState({ items: [], days: 30 });
  const load = useCallback(async () => { if (company?.id) setData(await api.get('/dashboard')); }, [company?.id]);
  const loadExpiring = useCallback(async () => {
    if (!company?.id) return;
    try { setExpiring(await api.get('/products/attachments-expiring', { params: { days: 30 } })); }
    catch { setExpiring({ items: [], days: 30 }); }
  }, [company?.id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { loadExpiring(); }, [loadExpiring]);
  const stats = [
    { label: '产品档案', value: data?.products.total || 0, icon: <ProductOutlined />, note: `${data?.products.published || 0} 个已发布` },
    { label: '追溯二维码', value: data?.traces.total || 0, icon: <QrcodeOutlined />, note: '支持三种生成维度' },
    { label: '今日访问', value: data?.todayViews || 0, icon: <EyeOutlined />, note: `累计 ${data?.traces.views || 0} 次` },
    { label: '报告预警', value: data?.expiringReports || 0, icon: <FileProtectOutlined />, note: '30 天内到期或已过期' },
  ];
  return (
    <div className="page-container">
      <div className="dashboard-hero"><div><span className="eyebrow light">OVERVIEW</span><h1>{user?.name}，欢迎回来</h1><p>{company?.name} 的电池法规信息与客户访问，一目了然。</p></div><Button ghost onClick={() => navigate('/products')}>管理产品 <ArrowRightOutlined /></Button></div>
      <div className="stats-grid">{stats.map((item) => <div className="stat-card" key={item.label}><div className="stat-icon">{item.icon}</div><span>{item.label}</span><strong>{item.value}</strong><small>{item.note}</small></div>)}</div>
      <section className="panel expiring-panel">
        <div className="panel-heading">
          <div><h2><WarningOutlined /> 报告预警</h2><p>30 天内到期或已过期的检测报告 / 证书，点击可直接进入产品档案的「检测报告与合规附件」处理</p></div>
          {expiring.items.length > 0 && <Tag color="red">{expiring.items.length} 份待处理</Tag>}
        </div>
        {expiring.items.length ? (
          <Table
            size="small"
            rowKey="id"
            pagination={false}
            dataSource={expiring.items}
            columns={[
              { title: '产品', render: (_, row) => <span className="expiring-product">{row.productModel}<span className="list-product-name">{row.productName}</span></span> },
              { title: '报告名称', dataIndex: 'displayName', ellipsis: true },
              { title: '报告编号', dataIndex: 'reportNo', width: 170, render: (value) => value || '-' },
              { title: '有效期至', dataIndex: 'validUntil', width: 120 },
              {
                title: '状态',
                dataIndex: 'daysLeft',
                width: 130,
                render: (days, row) => (row.expired
                  ? <Tag color="red">已过期 {Math.abs(days)} 天</Tag>
                  : <Tag color={days <= 7 ? 'orange' : 'gold'}>{days} 天后到期</Tag>),
              },
              {
                title: '操作',
                width: 110,
                render: (_, row) => <Button type="link" onClick={() => navigate(`/products?edit=${row.productId}&tab=attachments&highlight=${row.id}`)}>去处理</Button>,
              },
            ]}
          />
        ) : <p className="empty-hint">暂无临近到期的报告。</p>}
      </section>
      <div className="dashboard-grid">
        <section className="panel recent-panel"><div className="panel-heading"><div><h2>最近更新</h2><p>产品档案的编辑与发布进度</p></div><Button type="link" onClick={() => navigate('/products')}>查看全部</Button></div><List dataSource={data?.recent || []} locale={{ emptyText: '暂无产品，请先创建产品档案' }} renderItem={(item) => <List.Item><List.Item.Meta title={<>{item.model}<span className="list-product-name">{item.productName}</span></>} description={`${item.batchNo || '无批次'} · ${String(item.updatedAt).replace('T', ' ').slice(0, 16)}`} /><Tag color={item.status === 'published' ? 'green' : item.status === 'pending' ? 'blue' : 'default'} icon={item.status === 'published' ? <CheckCircleOutlined /> : <ClockCircleOutlined />}>{item.status === 'published' ? '已发布' : item.status === 'pending' ? '待发布' : '草稿'}</Tag></List.Item>} /></section>
        <section className="panel guide-panel"><div className="panel-heading"><div><h2>发布流程</h2><p>确保对外信息准确、完整、及时更新</p></div></div><ol className="workflow"><li><span>01</span><div><b>建立产品档案</b><p>使用模板或 Excel 导入，补充批次与检测报告。</p></div></li><li><span>02</span><div><b>直接发布</b><p>具有发布权限的成员可立即更新公开档案。</p></div></li><li><span>03</span><div><b>生成追溯二维码</b><p>按批次、型号或客户单号生成，并查看访问数据。</p></div></li></ol></section>
      </div>
    </div>
  );
}
