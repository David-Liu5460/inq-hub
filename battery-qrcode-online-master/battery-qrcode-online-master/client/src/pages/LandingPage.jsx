import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import QRCode from 'qrcode';
import { Contact, Pricing } from '../components/LandingSections';
import FloatingActions, { IcpFiling } from '../components/FloatingActions';
import LandingMobileNav from '../components/LandingMobileNav';
import SelectMenu from '../components/SelectMenu';
import { landingText } from '../i18n/landing';
import { ArrowRightOutlined, AuditOutlined, BarChartOutlined, CheckCircleFilled, CheckOutlined, CloseOutlined, CloudUploadOutlined, DownOutlined, FileExcelOutlined, FileProtectOutlined, GlobalOutlined, MenuOutlined, QrcodeOutlined, SafetyCertificateOutlined, ScanOutlined, TeamOutlined } from '@ant-design/icons';
import { useApp } from '../store';
import './landing.css';

const capabilities = [
  { icon: <QrcodeOutlined />, title: '一池一码 · 多维度追溯二维码', text: '一池一码，按生产批次、产品型号或客户单号生成独立二维码，扫码即可查看已发布的欧盟电池追溯档案与电池身份证。' },
  { icon: <FileProtectOutlined />, title: '报告与有效期管理', text: '集中管理 IEC、UN38.3、MSDS 等附件，在关键节点自动发送邮件提醒。' },
  { icon: <TeamOutlined />, title: '企业协作与权限', text: '一个账号可加入多家企业，编辑、删除、发布等权限独立分配。' },
  { icon: <FileExcelOutlined />, title: '模板与批量导入', text: '沉淀常用产品模板，或通过 Excel 批量建立档案，减少重复录入。' },
  { icon: <BarChartOutlined />, title: '真实访问统计', text: '每个二维码独立记录当日与累计访问量，了解产品档案的实际触达。' },
  { icon: <GlobalOutlined />, title: '26 种语言数字档案', text: '支持欧盟 24 种官方语言、中文和挪威语，为海外客户提供清晰、专业的移动端阅读体验。' },
];
const languageOptions = [{ code: 'zh', nativeName: '中文' }, { code: 'en', nativeName: 'English' }];

/** 滚动到首页板块，并避开固定头部；尊重系统的“减少动态效果”设置。 */
function scrollToSection(id, selector = '') {
  if (!id) return false;
  const section = document.getElementById(id);
  const target = (selector && section?.querySelector(selector)) || section;
  if (!target) return false;
  const header = document.querySelector('.landing-header');
  const offset = (header?.offsetHeight || 0) + 16;
  const smooth = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  window.scrollTo({ top: Math.max(target.getBoundingClientRect().top + window.scrollY - offset, 0), behavior: smooth ? 'smooth' : 'auto' });
  return true;
}

function Brand({ light = false, lang = 'zh' }) {
  const tt = (text) => landingText(lang, text);
  return <Link to="/" className={`landing-brand ${light ? 'is-light' : ''}`}><span className="landing-brand-mark">B</span><span>{tt('硬蚂电池追溯')}<small>{tt('电池法规追溯服务')}</small></span></Link>;
}

/** 顶栏分组：桌面端悬停展开、移动端点击展开；点击任一链接后整组导航一起收起。 */
function NavDropdown({ label, items, menuOpen, closeMenu }) {
  const [open, setOpen] = useState(false);
  useEffect(() => { if (!menuOpen) setOpen(false); }, [menuOpen]);
  const desktop = () => typeof window !== 'undefined' && window.matchMedia?.('(min-width: 801px)').matches;
  return <div
    className={`landing-nav-dropdown${open ? ' is-open' : ''}`}
    onMouseEnter={() => { if (desktop()) setOpen(true); }}
    onMouseLeave={() => { if (desktop()) setOpen(false); }}
    onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
    onKeyDown={(event) => { if (event.key === 'Escape') setOpen(false); }}
  >
    <button type="button" className="landing-nav-dropdown-trigger" aria-haspopup="true" aria-expanded={open}
      onClick={() => setOpen((current) => (desktop() ? true : !current))}>
      {label}<DownOutlined />
    </button>
    <div className="landing-nav-dropdown-menu">
      {items.map((item) => item.to
        ? <Link key={item.label} to={item.to} onClick={() => { setOpen(false); closeMenu(); }}>{item.label}</Link>
        : <a key={item.label} href={item.href} onClick={() => { setOpen(false); closeMenu(); }}>{item.label}</a>)}
    </div>
  </div>;
}

function ProductWindow({ lang }) {
  const tt = (text) => landingText(lang, text);
  return (
    <div className="landing-window-wrap">
      <div className="landing-window">
        <div className="window-bar"><div><i /><i /><i /></div><span>workspace.battery-passport</span><b>•••</b></div>
        <div className="window-body">
          <aside className="mock-sidebar"><span className="mock-logo">B</span>{['工作台', '产品信息', '产品模板', '二维码', '团队成员'].map((item, index) => <span className={index === 1 ? 'active' : ''} key={item}><i />{tt(item)}</span>)}<small>EU 2023 / 1542</small></aside>
          <div className="mock-main">
            <div className="mock-heading"><div><small>PRODUCT LIBRARY</small><h3>{tt('产品信息')}</h3></div><span>{tt('＋ 新建产品')}</span></div>
            <div className="mock-stats"><div><small>{tt('产品档案')}</small><b>128</b><span>{tt('96 个已发布')}</span></div><div><small>{tt('追溯二维码')}</small><b>246</b><span>{tt('三种生成维度')}</span></div><div><small>{tt('今日访问')}</small><b>1,842</b><span>{tt('累计 38,291 次')}</span></div></div>
            <div className="mock-table"><div className="mock-table-head"><span>{tt('产品 / 型号')}</span><span>{tt('状态')}</span><span>{tt('访问量')}</span></div>{[
              ['聚合物锂离子电池', '1260110', '200 mAh'], ['磷酸铁锂电池', '601662', '600 mAh'], ['钴酸锂电池', '802440', '850 mAh'],
            ].map((row, index) => <div className="mock-table-row" key={row[1]}><span><b>{tt(row[0])}</b><small>{row[1]} · {row[2]}</small></span><span><i />{tt('已发布')}</span><strong>{[628, 517, 402][index]}</strong></div>)}</div>
          </div>
        </div>
      </div>
      <div className="floating-report"><span><FileProtectOutlined /></span><div><small>{tt('报告有效期监控')}</small><b>{tt('所有报告状态正常')}</b><p><CheckCircleFilled /> {tt('下次提醒将在 30 天前发送')}</p></div></div>
      <div className="floating-compliance"><SafetyCertificateOutlined /><span>EU Battery Regulation<small>{tt('数字档案已发布')}</small></span></div>
    </div>
  );
}

function PhonePassport({ lang }) {
  const tt = (text) => landingText(lang, text);
  return (
    <div className="phone-shell">
      <div className="phone-speaker" />
      <div className="phone-screen">
        <div className="phone-nav"><span className="landing-brand-mark">B</span><b>{tt('硬蚂电池追溯')}</b><small>EN</small></div>
        <div className="phone-hero"><small>EU BATTERY DIGITAL PASSPORT</small><span><CheckCircleFilled /> {tt('已发布档案')}</span><h3>{tt('聚合物锂离子电池')}</h3><b>1260110</b><p>Li-ion · Portable battery</p><div><span>{tt('额定容量')}<strong>200 <small>mAh</small></strong></span><span>{tt('标称电压')}<strong>3.7 <small>V</small></strong></span></div></div>
        <div className="phone-section"><small>01</small><h4>{tt('制造商信息')}</h4><p>{tt('示例电池制造有限公司')}</p><span>Shenzhen, Guangdong, China</span></div>
        <div className="phone-section"><small>02</small><h4>{tt('电池识别')}</h4><div className="phone-data"><span>{tt('生产批次')}<b>20261005-001</b></span><span>{tt('化学体系')}<b>Li-ion</b></span></div></div>
        <div className="phone-docs"><FileProtectOutlined /><span><b>{tt('检测报告与合规文件')}</b><small>IEC 62133-2 · UN38.3 · MSDS</small></span><ArrowRightOutlined /></div>
      </div>
    </div>
  );
}

function DemoQrCode({ lang }) {
  const [src, setSrc] = useState('');
  const tt = (text) => landingText(lang, text);
  useEffect(() => {
    QRCode.toDataURL(`${window.location.origin}/demo`, { width: 320, margin: 1, color: { dark: '#143e30', light: '#ffffff' } })
      .then(setSrc)
      .catch((error) => console.warn('示例二维码生成失败', error));
  }, []);
  return <Link to="/demo" target="_blank" rel="noreferrer" className="demo-qr-card" aria-label={tt('在新窗口打开示例产品数字档案')}>{src && <img src={src} alt={tt('示例产品二维码，扫码打开真实示例')} />}<b>{tt('扫码查看真实示例')}</b><span>{tt('或点击打开 /demo')}</span></Link>;
}

export default function LandingPage() {
  const app = useApp();
  const { user, companies, company, setCompany, loading } = app || { user: null, companies: [], company: null, setCompany: () => {}, loading: false };
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState('trial');
  const [lang, setLang] = useState('zh');
  const languageInitialized = useRef(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll(); window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  useEffect(() => {
    let cancelled = false;
    let pollTimer;
    let adjustTimer;
    const scrollToHash = () => scrollToSection(decodeURIComponent(window.location.hash.replace('#', '')));
    const run = (attempt = 0) => {
      if (cancelled) return;
      if (!scrollToHash() && attempt < 12) { pollTimer = window.setTimeout(() => run(attempt + 1), 250); return; }
      adjustTimer = window.setTimeout(() => { if (!cancelled) scrollToHash(); }, 800);
    };
    const delayTimer = window.setTimeout(() => run(), 120);
    const cancel = () => { cancelled = true; };
    window.addEventListener('hashchange', scrollToHash);
    window.addEventListener('wheel', cancel, { once: true, passive: true });
    window.addEventListener('touchstart', cancel, { once: true, passive: true });
    return () => {
      cancelled = true;
      window.clearTimeout(delayTimer); window.clearTimeout(pollTimer); window.clearTimeout(adjustTimer);
      window.removeEventListener('hashchange', scrollToHash);
      window.removeEventListener('wheel', cancel);
      window.removeEventListener('touchstart', cancel);
    };
  }, []);
  useEffect(() => {
    if (languageInitialized.current) return;
    languageInitialized.current = true;
    const requested = new URLSearchParams(window.location.search).get('lang');
    const saved = localStorage.getItem('bp_landing_language');
    const initial = [requested, saved].find((value) => ['zh', 'en'].includes(value));
    if (initial) setLang(initial);
  }, []);
  useEffect(() => {
    localStorage.setItem('bp_landing_language', lang);
    document.documentElement.lang = lang;
    const url = new URL(window.location.href);
    url.searchParams.set('lang', lang);
    window.history.replaceState(null, '', url);
  }, [lang]);
  const closeMenu = () => setMenuOpen(false);
  const tt = (text) => landingText(lang, text);
  const scrollToContact = () => scrollToSection('contact', '.landing-contact-form');
  const platformLinks = [
    { label: tt('产品能力'), href: '#capabilities' },
    { label: tt('工作流程'), href: '#workflow' },
    { label: tt('追溯体验'), href: '#experience' },
    { label: tt('企业协作'), href: '#enterprise' },
  ];
  const lookupLinks = [{ label: tt('公开查询'), to: '/lookup' }, { label: tt('企业目录'), to: '/directory' }];
  const helpLinks = [{ label: tt('使用教程'), to: '/guide' }, { label: tt('常见问题'), to: '/faq' }];
  // 桌面横排导航与移动端左侧抽屉共用同一份链接
  const navLinks = (
    <>
      <NavDropdown label={tt('了解平台')} items={platformLinks} menuOpen={menuOpen} closeMenu={closeMenu} />
      <a href="#pricing" onClick={closeMenu}>{tt('价格方案')}</a>
      <NavDropdown label={tt('查询服务')} items={lookupLinks} menuOpen={menuOpen} closeMenu={closeMenu} />
      <NavDropdown label={tt('帮助中心')} items={helpLinks} menuOpen={menuOpen} closeMenu={closeMenu} />
      <a href="#contact" onClick={closeMenu}>{tt('联系我们')}</a>
    </>
  );
  const sessionActions = user
    ? <Link to="/dashboard" className="landing-button small">{user.name || tt('进入工作台')} <ArrowRightOutlined /></Link>
    : <><Link to="/login" className="landing-login">{tt('登录')}</Link><Link to="/login?mode=register" className="landing-button small">{tt('免费注册')} <ArrowRightOutlined /></Link></>;

  return (
    <main className="landing-page">
      <header className={`landing-header ${scrolled ? 'is-scrolled' : ''}`}>
        <div className="landing-nav"><Brand lang={lang} /><nav>{navLinks}</nav>
        <div className="landing-actions">{user ? <>
  {Boolean(companies.length) && <SelectMenu className="landing-company-select" ariaLabel="切换企业" value={company?.id} onChange={(id) => setCompany(companies.find((item) => item.id === id))} options={companies.map((item) => ({ value: item.id, label: item.name }))} />}
  {sessionActions}
</> : sessionActions}</div><button className="landing-menu-button" aria-label={tt(menuOpen ? '关闭导航' : '打开导航')} aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? <CloseOutlined /> : <MenuOutlined />}</button></div>
      </header>
      <LandingMobileNav open={menuOpen} onClose={closeMenu} brand={<Brand lang={lang} />} footer={sessionActions} label={tt('导航菜单')} closeLabel={tt('关闭导航')}>{navLinks}</LandingMobileNav>

      <section className="landing-hero">
        <div className="hero-ambient ambient-one" /><div className="hero-ambient ambient-two" />
        <div className="landing-container hero-layout">
          <div className="landing-hero-copy"><div className="landing-kicker"><span /><SafetyCertificateOutlined /> {tt('面向 REGULATION (EU) 2023/1542')}</div><h1>{tt('一颗电池，')}<br />{tt('一份可信的')}<br /><span>{tt('数字护照。')}</span></h1><p>{tt('以一池一码为核心，提供符合欧盟电池法规的电池追溯与电池身份证服务。将制造信息、材料组成、检测报告与合规声明连接起来，用一个二维码让全球客户读懂你的产品。')}</p><div className="hero-buttons"><Link to="/login?mode=register" className="landing-button">{tt('开始建立数字档案')} <ArrowRightOutlined /></Link><a href="#experience" className="landing-text-link"><ScanOutlined /> {tt('查看扫码体验')}</a></div><div className="hero-assurance"><span><CheckOutlined /> {tt('企业数据隔离')}</span><span><CheckOutlined /> {tt('权限控制发布')}</span><span><CheckOutlined /> {tt('报告到期提醒')}</span></div></div>
          <ProductWindow lang={lang} />
        </div>
        <div className="landing-container landing-proof"><span>DESIGNED FOR BATTERY COMPLIANCE</span><div><b>EU 2023/1542</b><b>DIGITAL PASSPORT</b><b>TRACEABILITY</b><b>TEAM WORKFLOW</b></div></div>
      </section>

      <section className="landing-section capabilities-section" id="capabilities">
        <div className="landing-container"><div className="landing-section-heading"><div><span className="landing-overline">PRODUCT CAPABILITIES</span><h2>{tt('从信息维护到客户扫码，')}<br />{tt('一个平台完成。')}</h2></div><p>{tt('不是简单的二维码生成器，而是一套围绕电池产品信息建立的企业协作与公开发布系统。')}</p></div><div className="capability-grid">{capabilities.map((item, index) => <article className="capability-card" key={item.title}><span className="capability-number">0{index + 1}</span><div className="capability-icon">{item.icon}</div><h3>{tt(item.title)}</h3><p>{tt(item.text)}</p>{index === 0 && <div className="trace-types"><span>{tt('生产批次')}</span><i /><span>{tt('产品型号')}</span><i /><span>{tt('客户单号')}</span></div>}</article>)}</div></div>
      </section>

      <section className="landing-section workflow-section" id="workflow">
        <div className="landing-container workflow-layout"><div className="workflow-copy"><span className="landing-overline light">CONTROLLED WORKFLOW</span><h2>{tt('对外展示的每一项信息，')}<br />{tt('都经过清晰的工作流程。')}</h2><p>{tt('将内容维护与公开发布分开，让产品、品管与管理人员各司其职。已发布产品发生修改时，公开页继续展示上一版，重新发布后更新。')}</p><div className="workflow-list">{[
          ['01', '建立产品档案', '使用模板或 Excel 导入，完善规格、材料与合规信息。'],
          ['02', '上传检测证据', '关联多份报告附件，按需设置有效期与提醒。'],
          ['03', '直接发布', '具有发布权限即可更新公开档案，未发布信息不会对外展示。'],
          ['04', '生成追溯二维码', '选择批次、型号或客户单号，下载并用于产品标签。'],
        ].map(([number, title, text]) => <div key={number}><span>{number}</span><section><h3>{tt(title)}</h3><p>{tt(text)}</p></section></div>)}</div></div>
          <div className="workflow-visual"><div className="review-card"><div className="review-card-head"><span>{tt('产品发布')}</span><small>{tt('待发布 3 项')}</small></div><div className="review-product"><span className="review-product-icon"><AuditOutlined /></span><div><b>1260110</b><small>{tt('聚合物锂离子电池')} · 20261005-001</small></div><span className="review-status">{tt('待发布')}</span></div><div className="review-checklist"><span><CheckCircleFilled /> {tt('电池识别与制造信息')}</span><span><CheckCircleFilled /> {tt('规格参数与材料组成')}</span><span><CheckCircleFilled /> {tt('安全回收与符合性声明')}</span><span><CheckCircleFilled /> {tt('4 份检测报告已关联')}</span></div><div className="review-actions"><button>{tt('保存草稿')}</button><button>{tt('直接发布')} <CheckOutlined /></button></div></div><div className="permission-card"><TeamOutlined /><div><b>{tt('精细权限边界')}</b><span>{tt('编辑 · 删除 · 发布')}</span></div><SafetyCertificateOutlined /></div></div>
        </div>
      </section>

      <section className="landing-section experience-section" id="experience">
        <div className="landing-container experience-layout"><div className="phone-stage"><div className="phone-orbit" /><PhonePassport lang={lang} /><div className="scan-label"><QrcodeOutlined /><span>{tt('扫一扫')}<b>{tt('产品信息清晰可见')}</b></span></div><DemoQrCode lang={lang} /></div><div className="experience-copy"><span className="landing-overline">DIGITAL PRODUCT EXPERIENCE</span><h2>{tt('扫码之后，')}<br />{tt('呈现的不只是参数。')}</h2><p>{tt('面向移动端设计的 26 种语言数字档案，以清晰的阅读层级组织复杂信息。采购、客户与监管人员都能快速找到所需内容。')}</p><div className="experience-points">{[
          ['制造与身份', '制造商、型号、批次、客户单号、制造日期与地点。'],
          ['规格与材料', '电气参数、运行边界、关键原材料、碳足迹与再生含量。'],
          ['安全与合规', '安全警告、回收指引、符合性声明与认证信息。'],
          ['报告与有效性', '在线查看检测报告，清楚展示报告编号与有效期。'],
        ].map(([title, text]) => <div key={title}><CheckCircleFilled /><span><b>{tt(title)}</b><p>{tt(text)}</p></span></div>)}</div><Link to="/login?mode=register" className="landing-text-link dark">{tt('创建你的第一份数字档案')} <ArrowRightOutlined /></Link></div></div>
      </section>

      <section className="landing-section enterprise-section" id="enterprise">
        <div className="landing-container"><div className="landing-section-heading centered"><div><span className="landing-overline">BUILT FOR ENTERPRISE TEAMS</span><h2>{tt('让团队协作有边界，')}<br />{tt('让企业数据有归属。')}</h2></div><p>{tt('从个人账号到企业空间，从角色权限到公开发布，围绕真实组织协作而设计。')}</p></div><div className="enterprise-grid"><article><TeamOutlined /><h3>{tt('多企业成员体系')}</h3><p>{tt('个人账号可以加入多家企业。通过邮箱邀请与站内信，让成员快速进入协作空间。')}</p></article><article><SafetyCertificateOutlined /><h3>{tt('企业级数据隔离')}</h3><p>{tt('产品、报告、成员与访问数据均按企业隔离，每次操作都校验当前成员身份。')}</p></article><article><CloudUploadOutlined /><h3>{tt('云端报告附件')}</h3><p>{tt('生产环境支持七牛云存储，报告独立管理，公开展示与内部维护使用同一份数据。')}</p></article></div><div className="landing-metrics"><div><strong>3</strong><span>{tt('追溯生成维度')}</span></div><div><strong>4</strong><span>{tt('独立操作权限')}</span></div><div><strong>30 / 7 / 3 / 1</strong><span>{tt('报告到期提醒节点')}</span></div><div><strong>26</strong><span>{tt('公开页展示语言')}</span></div></div></div>
      </section>

      <Pricing onSelect={(plan) => { setSelectedPlan(plan); scrollToContact(); }} lang={lang} />
      <Contact plan={selectedPlan} lang={lang} />

      <section className="landing-cta"><div className="landing-container"><span className="landing-overline light">START YOUR BATTERY PASSPORT</span><h2>{tt('让每一颗电池，')}<br />{tt('都拥有值得信赖的数字身份。')}</h2><p>{tt('从产品档案开始，建立属于你的电池法规追溯服务。')}</p><div><Link to="/login?mode=register" className="landing-button light-button">{tt('免费注册')} <ArrowRightOutlined /></Link><Link to="/login" className="landing-text-link">{tt('已有账号，直接登录')}</Link></div></div></section>
      <footer className="landing-footer"><div className="landing-container"><div className="footer-main"><div><Brand light lang={lang} /><p>{tt('电池法规二维码追溯查询服务')}<br />{tt('让产品信息更清晰，让企业协作更可信。')}</p></div><div className="footer-links"><section><b>{tt('产品')}</b><a href="#capabilities">{tt('产品能力')}</a><a href="#workflow">{tt('发布流程')}</a><a href="#experience">{tt('数字档案')}</a><Link to="/lookup">{tt('公开查询')}</Link><Link to="/directory">{tt('企业目录')}</Link><Link to="/guide">{tt('使用教程')}</Link><Link to="/faq">{tt('常见问题')}</Link></section><section><b>{tt('开始使用')}</b><Link to="/login">{tt('账号登录')}</Link><Link to="/login?mode=register">{tt('免费注册')}</Link><Link to="/forgot-password">{tt('找回密码')}</Link></section></div></div><div className="footer-bottom"><span>{tt('© 2026 硬蚂电池追溯')} · <IcpFiling /></span><span>Designed for Regulation (EU) 2023/1542</span></div></div></footer>
      <FloatingActions language={lang} languageOptions={languageOptions} onLanguageChange={setLang} onConsult={scrollToContact} labels={{ backToTop: tt('返回顶部'), language: tt('切换语言'), consult: tt('立即咨询') }} />
    </main>
  );
}
