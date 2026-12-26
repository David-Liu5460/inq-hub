import React, { useEffect, useState } from 'react';
import { Alert, Button, Input, Modal, Space, Tag, Typography, message } from 'antd';
import { LinkOutlined, SafetyCertificateOutlined } from '@ant-design/icons';
import api from '../api';

/** 反向代理示例：企业域名的证书在企业自己的服务器上，由它把整站请求转发到平台。 */
const NGINX_EXAMPLE = `server {
    listen 443 ssl;
    server_name trace.example.com;          # 换成你的企业域名
    ssl_certificate     /path/fullchain.pem;   # 企业域名的证书
    ssl_certificate_key /path/privkey.pem;

    location / {
        proxy_pass https://battery.inmark-tech.com;
        proxy_ssl_server_name on;
        proxy_set_header Host battery.inmark-tech.com;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
    }
}`;

const stripScheme = (value) => String(value || '').trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase();

/**
 * 企业域名：仅企业创建人可设置。保存后需「验证转发」，平台确认该域名的请求已到达平台后才启用。
 * 启用后该企业新生成的二维码链接使用企业域名；平台域名下的原有链接始终可用。
 */
export default function CustomDomainPanel() {
  const [companyId, setCompanyId] = useState(null);
  const [isOwner, setIsOwner] = useState(false);
  const [saved, setSaved] = useState(null); // 已保存的企业域名（null 表示未设置）
  const [verified, setVerified] = useState(false);
  const [input, setInput] = useState('');
  const [guideOpen, setGuideOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [verifying, setVerifying] = useState(false);

  useEffect(() => {
    let alive = true;
    api.get('/companies').then((list) => {
      if (!alive) return;
      const me = (list || []).find((item) => String(item.id) === localStorage.getItem('bp_company')) || (list || [])[0];
      if (!me) return;
      setCompanyId(me.id);
      setIsOwner(me.role === 'owner');
      setSaved(me.customDomain || null);
      setVerified(Boolean(me.customDomainVerified));
      setInput(me.customDomain || '');
    }).catch(() => {});
    return () => { alive = false; };
  }, []);

  const pending = Boolean(saved) && !verified;
  const dirty = stripScheme(input) !== (saved || '');

  const save = async () => {
    const domain = stripScheme(input);
    if (domain && !/^(?=.{1,253}$)(?:(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(domain)) {
      message.warning('请填写类似 trace.example.com 的域名，不需要 http:// 或路径');
      return;
    }
    if (saved && verified && dirty) {
      const ok = await new Promise((resolve) => {
        Modal.confirm({ title: '更换企业域名？', content: '更换后需要重新验证才会启用；验证通过前，新生成的二维码仍使用当前域名。', onOk: () => resolve(true), onCancel: () => resolve(false) });
      });
      if (!ok) return;
    }
    setSaving(true);
    try {
      const result = await api.put(`/companies/${companyId}/custom-domain`, { domain });
      message.success(result.message);
      setSaved(result.customDomain || null);
      setVerified(Boolean(result.customDomainVerified));
      setInput(result.customDomain || '');
    } catch {
      // 接口已统一弹出错误提示
    } finally {
      setSaving(false);
    }
  };

  const verify = async () => {
    setVerifying(true);
    try {
      const result = await api.post(`/companies/${companyId}/custom-domain/verify`);
      message.success(result.message);
      setVerified(true);
      setGuideOpen(false);
    } catch {
      // 接口已统一弹出错误提示
    } finally {
      setVerifying(false);
    }
  };

  if (!companyId) return null;

  return (
    <div className="panel-heading custom-domain-panel">
      <div>
        <h2><LinkOutlined /> 企业域名</h2>
        <p>启用后，本企业新生成的追溯二维码、短链接与标签二维码使用企业域名（如 trace.example.com），平台域名下的原有链接继续可用。仅企业创建人可修改。</p>
      </div>
      {saved && <Tag color={verified ? 'green' : 'gold'}>{verified ? `已启用 ${saved}` : `${saved} 待验证`}</Tag>}
      <div className="custom-domain-form">
        {isOwner ? (
          <>
            <Input addonBefore="https://" value={input} onChange={(event) => setInput(event.target.value)} placeholder="trace.example.com" onPressEnter={save} maxLength={190} style={{ maxWidth: 520 }} />
            <Space wrap>
              <Button type="primary" loading={saving} disabled={!dirty} onClick={save}>{input.trim() ? '保存企业域名' : '清除企业域名'}</Button>
              <Button loading={verifying} disabled={!pending} onClick={verify} icon={<SafetyCertificateOutlined />}>验证转发</Button>
              <Button type="link" onClick={() => setGuideOpen((open) => !open)}>{guideOpen ? '收起配置说明' : '如何配置企业域名'}</Button>
            </Space>
          </>
        ) : (
          <Typography.Text type="secondary">{saved ? `当前企业域名：${saved}${verified ? '' : '（待验证）'}。如需修改，请联系企业创建人。` : '当前未设置企业域名。如需设置，请联系企业创建人。'}</Typography.Text>
        )}
      </div>
      {isOwner && pending && (
        <Alert
          type="info" showIcon className="ag-alert"
          message="企业域名待验证"
          description={`验证的是已保存的域名 ${saved}。请先在该域名的服务器上配置证书与反向代理，再点击「验证转发」；验证通过后，新生成的二维码才会使用企业域名。`}
        />
      )}
      {isOwner && guideOpen && (
        <div className="custom-domain-guide">
          <ol>
            <li>把企业域名解析到企业自己的服务器。平台没有企业域名的证书，不能把域名直接解析到平台服务器，否则浏览器会提示证书错误。</li>
            <li>在企业服务器上为该域名配置 HTTPS 证书，并设置反向代理，把整站请求（页面与接口）原样转发到平台，路径保持不变。参考配置：</li>
          </ol>
          <pre className="api-token-config">{NGINX_EXAMPLE}</pre>
          <p className="muted">保存域名后回到这里点「验证转发」。验证时平台会访问该域名的验证接口，请求经企业服务器回到平台即验证通过；最多约需 10 秒。</p>
        </div>
      )}
    </div>
  );
}
