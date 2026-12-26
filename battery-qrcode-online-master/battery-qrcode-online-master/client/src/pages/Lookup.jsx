import React, { useState } from 'react';
import { Button, Card, Input, Segmented, Spin, Tag, message } from 'antd';
import { SearchOutlined, SafetyCertificateOutlined } from '@ant-design/icons';
import { Link } from 'react-router-dom';
import api from '../api';

/**
 * 公开查询工具页：企业主体编码查询 + 一池一码号段验真。
 * 明确声明：号段验真只做溯源辅助，不构成防伪结论；不采集个人信息。
 */
export default function Lookup() {
  const [tab, setTab] = useState('enterprise');
  const [lookupType, setLookupType] = useState('national');
  const [value, setValue] = useState('');
  const [code, setCode] = useState('');
  const [result, setResult] = useState(null);
  const [verifyResult, setVerifyResult] = useState(null);
  const [loading, setLoading] = useState(false);

  const searchEnterprise = async () => {
    if (!value.trim()) { message.warning('请输入企业编码'); return; }
    setLoading(true); setResult(null);
    try {
      setResult(await api.post('/public/enterprise/lookup', { type: lookupType, value }));
    } catch (error) {
      setResult({ error: error.friendlyMessage || '未查询到该企业' });
    } finally { setLoading(false); }
  };

  const verifyCode = async () => {
    if (!code.trim()) { message.warning('请输入完整编码'); return; }
    setLoading(true); setVerifyResult(null);
    try {
      setVerifyResult(await api.post('/public/verify/serial', { code }));
    } catch (error) {
      setVerifyResult({ error: error.friendlyMessage || '验真失败' });
    } finally { setLoading(false); }
  };

  return (
    <div className="lookup-page">
      <header className="lookup-header">
        <div className="brand"><span className="brand-mark">B</span><span>硬蚂电池追溯</span></div>
        <Link to="/">返回首页</Link>
      </header>
      <main className="lookup-main">
        <h1>公开查询</h1>
        <p className="lookup-intro">查询电池企业公开主体信息，或核验一池一码编码是否属于有效生产号段。</p>
        <Segmented value={tab} onChange={setTab} options={[
          { value: 'enterprise', label: '企业编码查询' },
          { value: 'verify', label: '编码号段验真' },
        ]} />

        {tab === 'enterprise' ? (
          <Card className="lookup-card">
            <Segmented value={lookupType} onChange={setLookupType} options={[
              { value: 'national', label: '国家溯源平台企业编码' },
              { value: 'credit', label: '统一社会信用代码' },
            ]} />
            <div className="lookup-row">
              <Input value={value} onChange={(e) => setValue(e.target.value)} placeholder="输入企业编码" onPressEnter={searchEnterprise} allowClear />
              <Button type="primary" icon={<SearchOutlined />} onClick={searchEnterprise} loading={loading}>查询</Button>
            </div>
            {result && (result.error
              ? <AlertBlock type="error" text={result.error} />
              : <Card size="small" className="lookup-result">
                  <h3>{result.company.name}{result.company.nameEn ? ` / ${result.company.nameEn}` : ''}</h3>
                  {result.company.brand && <p><Tag>品牌</Tag>{result.company.brand}</p>}
                  {result.company.address && <p><Tag>地址</Tag>{result.company.address}</p>}
                  {result.company.phone && <p><Tag>电话</Tag>{result.company.phone}</p>}
                  {result.company.website && <p><Tag>网站</Tag>{result.company.website}</p>}
                  <p className="lookup-note">仅展示企业主动公开的主体信息。</p>
                </Card>)}
          </Card>
        ) : (
          <Card className="lookup-card">
            <p className="lookup-hint">输入完整明码：电池类型-企业号-批次号-流水号，例如 LI-NATIONAL12345-BATCH2401-000017</p>
            <div className="lookup-row">
              <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="输入完整编码" onPressEnter={verifyCode} allowClear />
              <Button type="primary" icon={<SafetyCertificateOutlined />} onClick={verifyCode} loading={loading}>验真</Button>
            </div>
            {verifyResult && (verifyResult.error
              ? <AlertBlock type="error" text={verifyResult.error} />
              : <AlertBlock type={verifyResult.matched ? 'success' : 'warning'} text={verifyResult.message} />)}
            <p className="lookup-note">号段验真仅说明该编码是否落在登记的有效区间内，属于溯源辅助，不构成真伪或质量结论。编码为结构化可预测信息，防伪需配合独立暗码使用。</p>
          </Card>
        )}
      </main>
    </div>
  );
}

function AlertBlock({ type, text }) {
  const color = type === 'success' ? '#17634a' : type === 'warning' ? '#8a6416' : '#a3372c';
  return <div className={`lookup-alert lookup-${type}`} style={{ borderColor: color, color }}>{text}</div>;
}
