import React, { useEffect, useState } from 'react';
import { Button, Result, Spin, message } from 'antd';
import { CheckOutlined, MailOutlined } from '@ant-design/icons';
import { useNavigate, useParams } from 'react-router-dom';
import api from '../api';
import { useApp } from '../store';

const formatTime = (value) => String(value || '').replace('T', ' ').slice(0, 16);

export default function InvitePage() {
  const { token } = useParams();
  const [invite, setInvite] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const { user, reload, setCompany } = useApp();
  const navigate = useNavigate();

  useEffect(() => {
    api.get(`/companies/invitations/${token}`, { silent: true }).then(setInvite).catch((err) => setError(err.friendlyMessage || '邀请链接无效')).finally(() => setLoading(false));
  }, [token]);

  const accept = async () => {
    const data = await api.post(`/companies/invitations/${token}/accept`);
    message.success('已加入企业');
    const companies = await reload();
    const joined = companies?.find((item) => item.id === data.companyId);
    if (joined) setCompany(joined);
    navigate('/dashboard');
  };

  if (loading) return <div className="page-loading"><Spin size="large" /></div>;

  // 已被接受：明确告诉访问者是哪个账号加入了哪家公司，而不是笼统的「无效或已过期」
  if (invite?.status === 'accepted') {
    const isSelf = user?.email === invite.email;
    return (
      <main className="invite-page">
        <div className="brand brand-dark"><span className="brand-mark">B</span><span>硬蚂电池追溯</span></div>
        <div className="invite-card">
          <Result
            status="success"
            title={`${invite.acceptedBy} 已接受加入 ${invite.companyName} 的邀请`}
            subTitle={`账号 ${invite.email} 于 ${formatTime(invite.acceptedAt)} 加入企业，邀请链接只能使用一次。`}
            extra={isSelf
              ? <Button type="primary" onClick={() => navigate('/dashboard')}>进入工作台</Button>
              : <Button type="primary" onClick={() => navigate(`/login?redirect=${encodeURIComponent('/dashboard')}&email=${encodeURIComponent(invite.email)}`)}>用该账号登录</Button>}
          />
        </div>
      </main>
    );
  }
  if (invite?.status === 'expired') {
    return (
      <main className="invite-page">
        <div className="brand brand-dark"><span className="brand-mark">B</span><span>硬蚂电池追溯</span></div>
        <div className="invite-card">
          <Result
            status="warning"
            title="邀请链接已过期"
            subTitle={`${invite.companyName} 发给 ${invite.email} 的邀请已于 ${formatTime(invite.expiresAt)} 过期（邀请有效期 7 天），请联系企业管理员重新发送邀请。`}
            extra={<Button onClick={() => navigate('/login')}>返回登录</Button>}
          />
        </div>
      </main>
    );
  }
  return (
    <main className="invite-page">
      <div className="brand brand-dark"><span className="brand-mark">B</span><span>硬蚂电池追溯</span></div>
      <div className="invite-card">
        {error ? <Result status="warning" title="无法打开邀请" subTitle={error} extra={<Button type="primary" onClick={() => navigate('/login')}>返回登录</Button>} /> : invite && (
          <>
            <span className="invite-icon"><MailOutlined /></span>
            <span className="eyebrow">ENTERPRISE INVITATION</span>
            <h1>{invite.companyName}</h1>
            <p>邀请 <b>{invite.email}</b> 加入企业协作空间，共同管理电池产品与追溯信息。</p>
            <p className="form-hint">邀请有效期至 {formatTime(invite.expiresAt)}，只能使用一次。</p>
            {user?.email === invite.email ? <Button type="primary" size="large" icon={<CheckOutlined />} onClick={accept}>确认加入企业</Button> : (
              <div className="invite-actions">
                {invite.registered && <Button type="primary" size="large" onClick={() => navigate(`/login?redirect=${encodeURIComponent(`/invite/${token}`)}`)}>登录后接受邀请</Button>}
                <Button size="large" type={invite.registered ? 'default' : 'primary'} onClick={() => navigate(`/login?mode=register&invite=${token}&email=${encodeURIComponent(invite.email)}`)}>{invite.registered ? '注册其他账号' : '快速注册并接受邀请'}</Button>
                {user && <p className="form-hint">当前登录账号为 {user.email}，与邀请邮箱不一致。</p>}
              </div>
            )}
          </>
        )}
      </div>
    </main>
  );
}
