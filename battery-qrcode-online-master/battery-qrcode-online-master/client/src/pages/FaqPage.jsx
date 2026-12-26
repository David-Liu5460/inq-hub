import React, { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { message } from 'antd';
import { ArrowRightOutlined, AuditOutlined, CloseOutlined, FileProtectOutlined, GlobalOutlined, LinkOutlined, MenuOutlined, MessageOutlined, MinusOutlined, PlusOutlined, QrcodeOutlined, SafetyCertificateOutlined, SearchOutlined, TeamOutlined } from '@ant-design/icons';
import { FAQ_CATEGORIES, FAQ_TOTAL } from '../../../shared/faq.js';
import { IcpFiling } from '../components/FloatingActions';
import './landing.css';
import LandingMobileNav from '../components/LandingMobileNav';
import './faq.css';

const categoryIcons = {
  'getting-started': TeamOutlined,
  records: FileProtectOutlined,
  publishing: QrcodeOutlined,
  reports: AuditOutlined,
  billing: SafetyCertificateOutlined,
  security: GlobalOutlined,
};

async function copyAnchorLink(anchorId, label) {
  const url = `${window.location.origin}${window.location.pathname}#${anchorId}`;
  try {
    await navigator.clipboard.writeText(url);
    message.success(`${label}链接已复制，可直接发给客户`);
  } catch {
    message.error('复制失败，请手动复制浏览器地址栏链接');
  }
}

export default function FaqPage() {
  const [query, setQuery] = useState('');
  const [openItems, setOpenItems] = useState(() => new Set(['getting-started-0']));
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const normalizedQuery = query.trim().toLocaleLowerCase('zh-CN');

  useEffect(() => {
    document.title = '常见问题解答｜硬蚂电池追溯查询服务平台';
    const meta = document.querySelector('meta[name="description"]');
    if (meta) meta.content = '解答电池数字档案、26 种语言、直接发布、追溯二维码、报告提醒、免费试用、套餐续期与数据安全等常见问题。';
  }, []);

  const visibleCategories = useMemo(() => FAQ_CATEGORIES.map((category) => ({
    ...category,
    items: category.items.filter((item) => !normalizedQuery || `${item.question} ${item.answer}`.toLocaleLowerCase('zh-CN').includes(normalizedQuery)),
  })).filter((category) => category.items.length > 0), [normalizedQuery]);
  const matchCount = visibleCategories.reduce((total, category) => total + category.items.length, 0);

  const toggleItem = (id) => {
    const willOpen = !openItems.has(id);
    setOpenItems((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
    // 展开具体问题时把锚点写进地址栏，便于直接复制给客户；收起时不改地址栏，避免 hash 效果又把答案展开
    if (willOpen) navigate({ pathname: location.pathname, search: location.search, hash: `#faq-${id}` });
  };
  const scrollToCategory = (id) => {
    navigate({ pathname: location.pathname, search: location.search, hash: `#faq-${id}` });
    document.getElementById(`faq-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // 支持 /faq#faq-getting-started（分类）与 /faq#faq-getting-started-1（具体问题）
  useEffect(() => {
    const rawHash = decodeURIComponent(location.hash.replace(/^#/, ''));
    if (!rawHash) return undefined;
    const anchorId = rawHash.startsWith('faq-') ? rawHash : `faq-${rawHash}`;
    // 具体问题的 DOM id 是 faq-<分类>-<序号>，分类 id 不带数字结尾
    if (/-\d+$/.test(anchorId)) setOpenItems((current) => new Set(current).add(anchorId.slice('faq-'.length)));
    const timer = setTimeout(() => {
      const target = document.getElementById(anchorId);
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      target?.classList.add('anchor-target');
    }, 120);
    const clearTimer = setTimeout(() => {
      document.querySelectorAll('.faq-category.anchor-target,.faq-item.anchor-target').forEach((el) => el.classList.remove('anchor-target'));
    }, 3600);
    return () => { clearTimeout(timer); clearTimeout(clearTimer); };
  }, [location.hash]);

  const closeMenu = () => setMenuOpen(false);
  // 桌面横排导航与移动端左侧抽屉共用同一份链接与操作区
  const brand = <Link to="/" className="landing-brand"><span className="landing-brand-mark">B</span><span>硬蚂电池追溯<small>电池法规追溯服务</small></span></Link>;
  const navLinks = (
    <>
      <Link to="/guide" onClick={closeMenu}>使用教程</Link>
      <a href="/#capabilities" onClick={closeMenu}>产品能力</a>
      <a href="/#pricing" onClick={closeMenu}>价格方案</a>
      <Link to="/demo" onClick={closeMenu}>查看示例</Link>
      <a href="/#contact" onClick={closeMenu}>联系我们</a>
    </>
  );
  const actions = <><Link to="/login" className="landing-login">登录</Link><Link to="/login?mode=register" className="landing-button small">免费注册 <ArrowRightOutlined /></Link></>;

  return <main className="landing-page faq-page">
    <header className="landing-header is-scrolled"><div className="landing-nav">
      {brand}
      <nav>{navLinks}</nav>
      <div className="landing-actions">{actions}</div>
      <button className="landing-menu-button" aria-label={menuOpen ? '关闭导航' : '打开导航'} aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? <CloseOutlined /> : <MenuOutlined />}</button>
    </div></header>
    <LandingMobileNav open={menuOpen} onClose={closeMenu} brand={brand} footer={actions}>{navLinks}</LandingMobileNav>

    <section className="faq-hero">
      <div className="landing-container">
        <div className="faq-breadcrumb"><Link to="/">首页</Link><span>/</span><b>常见问题</b></div>
        <div className="faq-hero-content"><span className="landing-overline">HELP CENTER · FAQ</span><h1>常见问题解答</h1><p>从产品档案到公开发布，从免费试用到企业协作，<br />在这里快速了解平台的实际使用方式。</p></div>
        <label className="faq-search"><SearchOutlined /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索问题，例如：免费试用、二维码、到期……" aria-label="搜索常见问题" />{query && <button type="button" onClick={() => setQuery('')} aria-label="清空搜索"><CloseOutlined /></button>}</label>
        <div className="faq-hero-meta"><span><b>7 天</b>免费试用</span><i /><span><b>26 种</b>公开页语言</span><i /><span><b>{FAQ_TOTAL} 个</b>实用解答</span></div>
      </div>
    </section>

    <section className="faq-main"><div className="landing-container faq-layout">
      <aside className="faq-sidebar"><span>问题分类</span><nav>{visibleCategories.map((category) => {
        const Icon = categoryIcons[category.id];
        return <button type="button" key={category.id} onClick={() => scrollToCategory(category.id)}><Icon /><span>{category.title}<small>{category.items.length} 个问题</small></span><ArrowRightOutlined /></button>;
      })}</nav><div className="faq-sidebar-help"><MessageOutlined /><b>需要进一步协助？</b><p>预约演示、开通会员或咨询企业合作。</p><a href="/#contact">联系我们 <ArrowRightOutlined /></a></div></aside>
      <div className="faq-content">
        {normalizedQuery && <div className="faq-search-result">“{query.trim()}” 共找到 <b>{matchCount}</b> 个相关问题<button type="button" onClick={() => setQuery('')}>查看全部</button></div>}
        {visibleCategories.map((category) => {
          const Icon = categoryIcons[category.id];
          return <section className="faq-category" id={`faq-${category.id}`} key={category.id}>
            <div className="faq-category-heading"><span><Icon /></span><div><h2>{category.title}<button type="button" className="anchor-copy" aria-label={`复制「${category.title}」分类链接`} title="复制本分类链接" onClick={() => copyAnchorLink(`faq-${category.id}`, '本分类')}><LinkOutlined /></button></h2><p>{category.description}</p></div><b>{String(category.items.length).padStart(2, '0')}</b></div>
            <div className="faq-items">{category.items.map((item) => {
              const itemId = `${category.id}-${FAQ_CATEGORIES.find((entry) => entry.id === category.id).items.indexOf(item)}`;
              const anchorId = `faq-${itemId}`;
              const expanded = Boolean(normalizedQuery) || openItems.has(itemId);
              return <article className={`faq-item${expanded ? ' is-open' : ''}`} id={anchorId} key={item.question}>
                <div className="faq-question-row">
                  <button type="button" className="faq-question" aria-expanded={expanded} aria-controls={`${anchorId}-answer`} onClick={() => toggleItem(itemId)}><span className="faq-q">Q</span><span className="faq-question-text">{item.question}</span><span className="faq-toggle">{expanded ? <MinusOutlined /> : <PlusOutlined />}</span></button>
                  <button type="button" className="anchor-copy" aria-label={`复制问题链接：${item.question}`} title="复制此问题链接" onClick={() => copyAnchorLink(anchorId, '此问题')}><LinkOutlined /></button>
                </div>
                <div className="faq-answer" id={`${anchorId}-answer`} hidden={!expanded}><span>A</span><p>{item.answer}</p></div>
              </article>;
            })}</div>
          </section>;
        })}
        {!visibleCategories.length && <div className="faq-empty"><SearchOutlined /><h2>没有找到相关问题</h2><p>可以尝试“发布”“报告”“续期”等关键词，或直接联系我们。</p><button type="button" onClick={() => setQuery('')}>清空搜索</button></div>}
      </div>
    </div></section>

    <section className="faq-cta"><div className="landing-container"><div><span className="landing-overline light">START YOUR BATTERY PASSPORT</span><h2>还有其他问题？</h2><p>告诉我们你的产品和业务需求，或直接从 7 天免费试用开始。</p></div><div><a href="/#contact" className="faq-cta-secondary">联系硬蚂团队</a><Link to="/login?mode=register" className="landing-button light-button">免费注册 <ArrowRightOutlined /></Link></div></div></section>
    <footer className="landing-footer"><div className="landing-container"><div className="footer-bottom"><span>© 2026 硬蚂电池追溯 · <IcpFiling /></span><span><Link to="/">返回首页</Link> · <Link to="/guide">使用教程</Link> · <a href="/#pricing">价格方案</a> · <a href="/#contact">联系我们</a></span></div></div></footer>
  </main>;
}
