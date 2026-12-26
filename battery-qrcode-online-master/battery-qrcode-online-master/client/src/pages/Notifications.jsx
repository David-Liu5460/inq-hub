import React, { useCallback, useEffect, useState } from 'react';
import { Button, List, Pagination, Tag } from 'antd';
import { MailOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import api from '../api';
import { useApp } from '../store';

export default function Notifications() {
  const [data, setData] = useState({ items: [], total: 0, unread: 0 });
  const [page, setPage] = useState(1);
  const { setUnread, company } = useApp();
  const navigate = useNavigate();
  const load = useCallback(async () => {
    const result = await api.get('/auth/notifications', { params: { page, pageSize: 10 } });
    setData(result); setUnread(result.unread);
  }, [page, setUnread]);
  useEffect(() => { load(); }, [load, company?.id]);

  const open = async (item) => {
    if (!item.readAt) await api.post(`/auth/notifications/${item.id}/read`);
    if (item.type === 'invitation' && item.data?.token) navigate(`/invite/${item.data.token}`);
    else load();
  };
  const readAll = async () => { await api.post('/auth/notifications/read-all'); load(); };

  return (
    <div className="page-container narrow-page">
      <div className="page-heading"><div><span className="eyebrow">INBOX</span><h1>站内信</h1><p>企业邀请与系统消息会集中在这里。</p></div><Button onClick={readAll}>全部标为已读</Button></div>
      <div className="panel notification-panel">
        <List dataSource={data.items} locale={{ emptyText: '暂无站内信' }} renderItem={(item) => (
          <List.Item className={item.readAt ? '' : 'unread'} actions={[<Button type="link" key="open" onClick={() => open(item)}>{item.type === 'invitation' ? '处理邀请' : '查看'}</Button>]}>
            <List.Item.Meta avatar={<span className="notification-icon"><MailOutlined /></span>} title={<>{item.title}{!item.readAt && <Tag color="green">未读</Tag>}</>} description={<><div>{item.content}</div><time>{item.createdAt}</time></>} />
          </List.Item>
        )} />
        <Pagination align="end" current={page} total={data.total} pageSize={10} onChange={setPage} showSizeChanger={false} />
      </div>
    </div>
  );
}
