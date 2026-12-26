import React, { useCallback, useEffect, useState } from 'react';
import { Table, Tag } from 'antd';
import { MailOutlined } from '@ant-design/icons';
import api from '../api';
import { PREMIUM_PRICE } from '../../../shared/premium.js';
import { can, useApp } from '../store';

const leadColumns = [
  { title: '产品 / 追溯', key: 'product', width: 230, render: (_, row) => <div className="product-cell"><b>{row.product_name || '已删除产品'}</b><span>{row.model || ''}</span><small>{row.trace_token || '无二维码'}</small></div> },
  { title: '联系人', key: 'contact', width: 210, render: (_, row) => <div className="product-cell"><b>{row.name}</b><span>{row.email}</span><small>{row.phone || '未提供电话'}</small></div> },
  { title: '联系人企业', dataIndex: 'lead_company_name', width: 170, render: (value) => value || '—' },
  { title: '咨询内容', dataIndex: 'message', ellipsis: true, render: (value) => value || '—' },
  { title: '邮件', key: 'email', width: 100, render: (_, row) => row.email_sent_at ? <Tag color="green">已发邮件</Tag> : <Tag color="orange">邮件待发</Tag> },
  { title: '提交时间', dataIndex: 'created_at', width: 160, render: (value) => String(value).replace('T', ' ').slice(0, 16) },
];

export default function Leads() {
  const { company } = useApp();
  const [leads, setLeads] = useState({ items: [], total: 0 });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const allowed = can(company, 'leads');

  const load = useCallback(async () => {
    if (!company?.id || !allowed) return;
    setLoading(true);
    try { setLeads(await api.get(`/companies/${company.id}/leads`, { params: { page, pageSize: 10 } })); }
    finally { setLoading(false); }
  }, [company?.id, allowed, page]);
  useEffect(() => { load(); }, [load]);

  return (
    <div className="page-container">
      <div className="page-heading"><div><span className="eyebrow">CONSULTATION LEADS</span><h1>线索收集</h1><p>客户在产品公开追溯页提交的咨询会记录在这里；接收账号由企业管理员在「成员与企业 → 线索设置」中维护。</p></div><Tag icon={<MailOutlined />} color="green">共 {leads.total} 条</Tag></div>
      {allowed ? (
        <>
          {leads.contactVisible === false && (
            <div className="panel lead-mask-tip">
              <b>联系方式已打码</b>
              <span>加购「高级功能」{company?.role === 'owner' ? `（${PREMIUM_PRICE} 元/年）` : ''}后可查看客户完整邮箱与电话。请联系企业创建人或客服开通。</span>
            </div>
          )}
          <div className="panel table-panel"><Table rowKey="id" loading={loading} columns={leadColumns} dataSource={leads.items} scroll={{ x: 1080 }} pagination={{ current: page, pageSize: 10, total: leads.total, showSizeChanger: false, showTotal: (total) => `共 ${total} 条`, onChange: setPage }} /></div>
        </>
      ) : (
        <div className="panel company-profile"><p className="muted">当前账号没有线索收集权限，请联系企业管理员开通。</p></div>
      )}
    </div>
  );
}
