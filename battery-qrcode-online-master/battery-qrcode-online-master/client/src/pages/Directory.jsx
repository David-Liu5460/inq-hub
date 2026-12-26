import React, { useEffect, useState } from 'react';
import { Button, Card, Empty, Input, Segmented, Spin, Tag } from 'antd';
import { GlobalOutlined, ReloadOutlined } from '@ant-design/icons';
import { Link } from 'react-router-dom';
import api from '../api';

/**
 * 企业自愿公开目录：只展示主动加入的企业，按公开时间或名称排序。
 * 本页不打分、不排名、不使用推荐性用语；企业可随时在企业设置中退出。
 */
export default function Directory() {
  const [items, setItems] = useState([]);
  const [sort, setSort] = useState('listedAt');
  const [keyword, setKeyword] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = async () => {
    setLoading(true); setError(null);
    try {
      const result = await api.get('/public/directory', { params: { sort } });
      setItems(result.items || []);
    } catch (err) {
      setError(err.friendlyMessage || '目录暂时无法加载');
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); }, [sort]);

  const visible = items.filter((item) => {
    const text = keyword.trim().toLowerCase();
    if (!text) return true;
    return [item.name, item.nameEn, item.brand, item.address].some((value) => String(value || '').toLowerCase().includes(text));
  });

  return (
    <div className="lookup-page">
      <header className="lookup-header">
        <div className="brand"><span className="brand-mark">B</span><span>硬蚂电池追溯</span></div>
        <nav className="lookup-nav"><Link to="/">首页</Link><Link to="/lookup">公开查询</Link></nav>
      </header>
      <main className="lookup-main directory-main">
        <h1>企业目录</h1>
        <p className="lookup-intro">以下为企业自愿公开的主体信息，按公开时间或名称排列，不代表任何评价或排序。需要展示在企业目录中？登录后到「成员与企业 → 企业资料」开启即可，可随时退出。</p>
        <div className="lookup-row">
          <Segmented value={sort} onChange={setSort} options={[{ value: 'listedAt', label: '最近公开' }, { value: 'name', label: '按名称' }]} />
          <Input.Search placeholder="按名称、品牌或地区筛选" allowClear value={keyword} onChange={(e) => setKeyword(e.target.value)} style={{ maxWidth: 320 }} />
          <Button icon={<ReloadOutlined />} onClick={load}>刷新</Button>
        </div>
        <Spin spinning={loading}>
          {error ? (
            <div className="lookup-alert lookup-error">{error}</div>
          ) : visible.length === 0 && !loading ? (
            <Card className="lookup-card"><Empty description={items.length ? '没有符合筛选条件的企业' : '暂无企业公开到目录'} /></Card>
          ) : (
            <div className="directory-grid">
              {visible.map((item) => (
                <Card key={item.id} className="directory-card" hoverable>
                  <div className="directory-card-head">
                    {item.logoUrl ? <img className="directory-logo" src={item.logoUrl} alt="" /> : <span className="directory-logo directory-logo-placeholder">{(item.name || '?').slice(0, 1)}</span>}
                    <div>
                      <div className="directory-name">{item.name}</div>
                      {item.nameEn && <div className="directory-name-en">{item.nameEn}</div>}
                    </div>
                  </div>
                  <div className="directory-tags">
                    {item.brand && <Tag color="blue">{item.brand}</Tag>}
                    <Tag>{item.productCount} 个已发布产品</Tag>
                  </div>
                  {(item.address || item.postalCode) && <p className="directory-line">{item.postalCode ? `${item.postalCode} · ` : ''}{item.address}</p>}
                  {item.website && <p className="directory-line"><GlobalOutlined /> <a href={item.website} target="_blank" rel="noopener noreferrer nofollow">{item.website.replace(/^https?:\/\//, '')}</a></p>}
                  {item.listedAt && <p className="lookup-note">公开于 {item.listedAt}</p>}
                </Card>
              ))}
            </div>
          )}
        </Spin>
      </main>
    </div>
  );
}
