import React, { useEffect, useState } from 'react';
import { Button, Form, Input, Segmented, Spin, message } from 'antd';
import { ArrowLeftOutlined, ArrowRightOutlined, CheckCircleFilled, LockOutlined, MailOutlined, SafetyCertificateOutlined } from '@ant-design/icons';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import api from '../api';
import { useApp } from '../store';
import { isEmail } from '../../../shared/contactValidation.js';

export default function AuthPage({ initialMode = '' }) {
  const [params] = useSearchParams();
  const [mode, setMode] = useState(initialMode || (params.get('mode') === 'register' ? 'register' : 'login'));
  const [form] = Form.useForm();
  const [sending, setSending] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const { login, reload, user, company, loading, bannedImpersonation, exitImpersonation } = useApp();
  const [exiting, setExiting] = useState(false);
  const navigate = useNavigate();
  const invite = params.get('invite');
  const redirect = params.get('redirect');

  useEffect(() => {
    setMode(initialMode || (params.get('mode') === 'register' ? 'register' : 'login'));
    form.resetFields();
  }, [initialMode, form]); // 同一路由组件在登录与独立找回密码页之间复用时同步表单模式
  useEffect(() => { if (params.get('email')) form.setFieldsValue({ email: params.get('email') }); }, [params, form]);
  useEffect(() => {
    if (!countdown) return undefined;
    const timer = setInterval(() => setCountdown((value) => Math.max(0, value - 1)), 1000);
    return () => clearInterval(timer);
  }, [countdown]);

  const sendCode = async () => {
    const email = form.getFieldValue('email');
    if (!isEmail(email)) return message.warning('请先输入有效邮箱');
    setSending(true);
    try {
      await api.post('/auth/email-code', { email, purpose: mode === 'forgot' ? 'reset' : 'register' });
      setCountdown(60);
    } finally { setSending(false); }
  };

  const submit = async (values) => {
    setSubmitting(true);
    try {
      let destination = '/dashboard';
      if (mode === 'login') {
        const result = await login({ email: values.email, password: values.password });
        if (result.user.isSuperuser) destination = '/admin';
      } else if (mode === 'register') {
        await api.post('/auth/register', { ...values, inviteToken: invite });
        await reload();
        message.success('注册成功');
      } else {
        await api.post('/auth/forgot-password', values);
        message.success('密码已重置，请使用新密码登录');
        navigate('/login', { replace: true });
        return;
      }
      navigate(redirect || (invite ? `/invite/${invite}` : destination), { replace: true });
    } finally { setSubmitting(false); }
  };

  const subtitle = mode === 'forgot'
    ? '输入注册邮箱，通过验证码设置新密码。'
    : invite ? '完成账号验证后，即可处理企业邀请。' : '使用个人邮箱登录，可加入并管理多家企业。';

  // 免登已封禁账号期间「返回系统管理员」失败时保留在封禁提示页，提示重试
  const backToAdmin = async () => {
    setExiting(true);
    try { await exitImpersonation(); } catch (error) { message.error(error?.friendlyMessage || '返回系统管理员失败，请重试'); } finally { setExiting(false); }
  };

  if (loading) return <div className="page-loading"><Spin size="large" /></div>;
  // 管理员免登了已封禁的账号：不显示登录表单，直接呈现该账号被拒绝访问的封禁提示
  if (bannedImpersonation) {
    return (
      <main className="auth-page">
        <section className="auth-story">
          <Link to="/" className="brand"><span className="brand-mark">B</span><span>硬蚂电池追溯</span></Link>
          <div className="story-copy">
            <span className="eyebrow light">EU BATTERY REGULATION · 2023/1542</span>
            <h1>让每一颗电池，<br />都有可信的数字档案。</h1>
            <p>从制造信息到检测报告，以企业协作和可追溯二维码连接产品、法规与客户。</p>
          </div>
          <div className="story-foot"><SafetyCertificateOutlined /> 数据隔离 · 安全传输 · 独立访问统计</div>
        </section>
        <section className="auth-panel">
          <div className="auth-form-wrap">
            <span className="eyebrow">ACCOUNT SUSPENDED</span>
            <h2>账号已被封禁</h2>
            <p className="auth-subtitle">账号已被封禁，请联系系统管理员</p>
            <p className="auth-legal">你正在以系统管理员的身份免登该账号，这里显示的就是该账号目前访问系统时看到的结果。</p>
            <Button type="primary" size="large" block loading={exiting} className="auth-submit" onClick={backToAdmin}>返回系统管理员</Button>
          </div>
        </section>
      </main>
    );
  }
  if (user && initialMode !== 'forgot') {
    const destination = company || !user.isSuperuser ? '/dashboard' : '/admin';
    return <Navigate to={redirect || (invite ? `/invite/${invite}` : destination)} replace />;
  }

  return (
    <main className="auth-page">
      <section className="auth-story">
        <Link to="/" className="brand"><span className="brand-mark">B</span><span>硬蚂电池追溯</span></Link>
        <div className="story-copy">
          <span className="eyebrow light">EU BATTERY REGULATION · 2023/1542</span>
          <h1>让每一颗电池，<br />都有可信的数字档案。</h1>
          <p>从制造信息到检测报告，以企业协作和可追溯二维码连接产品、法规与客户。</p>
          <ul><li><CheckCircleFilled /> 企业级权限与直接发布</li><li><CheckCircleFilled /> 批次、型号、订单多维度追溯</li><li><CheckCircleFilled /> 报告有效期自动提醒</li></ul>
        </div>
        <div className="story-foot"><SafetyCertificateOutlined /> 数据隔离 · 安全传输 · 独立访问统计</div>
      </section>
      <section className="auth-panel">
        <div className="auth-form-wrap">
          <span className="eyebrow">{mode === 'forgot' ? 'PASSWORD RECOVERY' : 'WELCOME'}</span>
          <h2>{mode === 'login' ? '欢迎回来' : mode === 'register' ? '创建个人账号' : '找回密码'}</h2>
          <p className="auth-subtitle">{subtitle}</p>
          {mode !== 'forgot' && <Segmented block value={mode} onChange={(value) => { setMode(value); form.resetFields(); }} options={[{ value: 'login', label: '登录' }, { value: 'register', label: '注册' }]} />}
          <Form form={form} layout="vertical" onFinish={submit} requiredMark={false} className="auth-form">
            {mode === 'register' && <Form.Item name="name" label="姓名" rules={[{ required: true, message: '请输入姓名' }]}><Input size="large" placeholder="您的姓名" /></Form.Item>}
            <Form.Item name="email" label="邮箱" rules={[{ required: true, message: '请输入邮箱' }, { validator: (_, value) => (!value || isEmail(value) ? Promise.resolve() : Promise.reject(new Error('请输入有效邮箱'))) }]}><Input size="large" prefix={<MailOutlined />} placeholder="name@company.com" autoComplete="email" /></Form.Item>
            {mode !== 'login' && <Form.Item name="code" label="邮箱验证码" rules={[{ required: true, len: 6, message: '请输入 6 位验证码' }]}><div className="code-input"><Input size="large" maxLength={6} placeholder="6 位验证码" /><Button size="large" loading={sending} disabled={countdown > 0} onClick={sendCode}>{countdown ? `${countdown}s` : '发送验证码'}</Button></div></Form.Item>}
            <Form.Item name="password" label={mode === 'forgot' ? '新密码' : '密码'} rules={mode === 'login' ? [{ required: true, message: '请输入密码' }] : [{ required: true, pattern: /^(?=.*[A-Za-z])(?=.*\d).{8,}$/, message: '至少 8 位，包含字母和数字' }]}><Input.Password size="large" prefix={<LockOutlined />} placeholder={mode === 'login' ? '登录密码' : '至少 8 位，包含字母和数字'} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} /></Form.Item>
            {mode === 'register' && <Form.Item name="contact" label="联系方式（选填）"><Input size="large" maxLength={190} placeholder="手机号或微信号，填一个即可" /></Form.Item>}
            {mode === 'login' && <div className="auth-helper"><Link to="/forgot-password">忘记密码？</Link></div>}
            <Button type="primary" htmlType="submit" size="large" block loading={submitting} className="auth-submit">{mode === 'login' ? '登录' : mode === 'register' ? '注册并继续' : '重置密码'}<ArrowRightOutlined /></Button>
          </Form>
          {mode === 'forgot' ? <Link to="/login" className="auth-back-login"><ArrowLeftOutlined /> 返回账号登录</Link> : <p className="auth-legal">继续即表示您同意仅将本服务用于真实、合法的产品追溯信息管理。</p>}
        </div>
      </section>
    </main>
  );
}
