import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Carousel, Form, Image, Input, Modal, Result, Spin, Tag, message } from 'antd';
import { ArrowUpOutlined, CheckCircleFilled, ClockCircleOutlined, CloudOutlined, CompassOutlined, ContainerOutlined, DashboardOutlined, DatabaseOutlined, DeploymentUnitOutlined, DownloadOutlined, EnvironmentOutlined, FilePdfOutlined, FileTextOutlined, FireOutlined, GlobalOutlined, GoldOutlined, InboxOutlined, MailOutlined, PhoneOutlined, PushpinOutlined, RocketOutlined, ThunderboltOutlined, UserOutlined } from '@ant-design/icons';
import { useParams } from 'react-router-dom';
import DOMPurify from 'dompurify';
import api from '../api';
import SectionContent from '../components/SectionContent';
import IconGlyph from '../components/IconGlyph';
import { sectionHasContent } from '../../../shared/sectionContent.js';
import { isEmail, isPhone } from '../../../shared/contactValidation.js';
import { LANGUAGE_CODES, LANGUAGE_OPTIONS } from '../../../shared/languages.js';
import { DEMO_TRACE_DATA } from '../../../shared/demoProduct.js';
import { getTraceDictionary, hazardousSubstancesTitle } from '../i18n/publicTrace';
import FloatingActions, { FloatingLanguage, FloatingQuickActions, PROMOTE_URL } from '../components/FloatingActions';
import TopNoticeBar from '../components/TopNoticeBar';
import CompactTraceBody from '../components/CompactTraceBody';
import OverviewLabel from '../components/label/OverviewLabel';
import { overviewLabelOf } from '../../../shared/labelModel.js';
import { normalizeTheme, normalizeThemeConfig } from '../../../shared/traceThemes.js';
import { normalizeSectionOrder } from '../../../shared/sectionOrder.js';
import { normalizeSectionContent, pickSectionDisplay } from '../../../shared/sectionContent.js';
import { isDocAttachment, resolveAttachmentTitle } from '../../../shared/productOptions.js';
import DocGallery from '../components/DocGallery';
import { watermarkStyle } from '../../../shared/watermark.js';
import { resolveProductField } from '../../../shared/localizedProduct.js';
import { normalizeWebsiteUrl } from '../../../shared/websiteUrl.js';
import { formatPercentage, parsePercentage } from '../../../shared/percentage.js';
import { CARBON_METHODOLOGIES, RECYCLED_METALS } from '../../../shared/carbonFootprint.js';

const PdfPreview = React.lazy(() => import('../components/PdfPreview'));

function readSsrState() {
  if (typeof document === 'undefined') return null;
  try { return JSON.parse(document.getElementById('ssr-state')?.textContent || 'null'); }
  catch (error) { console.warn('SSR 初始数据解析失败', error); return null; }
}

function initialLanguage() {
  if (typeof window === 'undefined') return 'en';
  // 公开页语言只由 URL 的 ?lang= 决定：与服务端 SSR 完全一致，首屏不闪动；
  // 未指定时内置默认英语（不再回退本地缓存，避免与 SSR 不一致导致刷新闪烁）。
  const requested = new URLSearchParams(window.location.search).get('lang');
  const normalized = String(requested || '').toLowerCase().split('-')[0].replace('nb', 'no').replace('nn', 'no');
  if (LANGUAGE_CODES.includes(normalized)) return normalized;
  return 'en';
}

function Section({ number, title, children, className = '' }) {
  return <section className={`trace-section ${className}`}><div className="trace-section-title"><span>{number}</span><h2>{title}</h2></div>{children}</section>;
}
/** 标签 / 值网格。rows=true 时逐行显示（标签左、值右），规格类参数用这种，格子并排时数值和单位容易折行挤在一起。 */
function DataGrid({ items, rows = false }) {
  return <div className={`trace-data-grid${rows ? ' is-rows' : ''}`}>{items.filter((item) => item.value != null && item.value !== '').map((item, index) => <div className="trace-data" key={`${item.label}-${index}`}><span>{item.label}</span><b>{item.value}</b></div>)}</div>;
}
function RichTextContent({ value }) {
  return <SectionContent value={value} variant="classic" />;
}
const materialName = (item) => typeof item === 'string' ? item : item.name;
const formatSize = (size) => size ? `${(size / 1024 / 1024).toFixed(2)} MB` : '';
const hasContent = (value) => {
  if (typeof value === 'number') return Number.isFinite(value);
  // 板块双模式负载（{mode,html}|{mode,items}）
  if (value && typeof value === 'object' && !Array.isArray(value)) return sectionHasContent(value);
  const text = String(value ?? '');
  // 富文本可能只有图片（图文混排），标签剥掉后为空也应视为有内容
  if (/<img[\s>]/i.test(text)) return true;
  return text.replace(/<[^>]*>/g, ' ').replace(/&(?:nbsp|#160);/gi, ' ').trim().length > 0;
};

export default function PublicTrace({ previewData = null, demo = false, initialData = null, initialLang = '', previewLang = '', onPreviewLangChange = null }) {
  const { token: routeToken, companyId: shortCompanyId, productId: shortProductId, traceId: shortTraceId } = useParams();
  // 短链接 /t/{企业id}/{产品id}/{二维码id}：地址栏没有令牌，公开页按它指向的普通二维码渲染，地址保持短链接不变
  const isShortLink = Boolean(shortProductId);
  const [shortToken, setShortToken] = useState(null);
  const providedData = previewData || (demo ? DEMO_TRACE_DATA : null);
  const [serverState] = useState(() => {
    if (providedData) return null;
    if (initialData) return { data: initialData, language: initialLang };
    const state = readSsrState();
    if (isShortLink) return state?.data?.trace?.shortLink ? state : null;
    return state?.data?.trace?.token === routeToken ? state : null;
  });
  // 短链接页面用的令牌：服务端渲染已带上的，或按短链接换取到的
  const token = routeToken || shortToken || serverState?.data?.trace?.token || null;
  const [data, setData] = useState(providedData || serverState?.data || null);
  const [error, setError] = useState(null);
  const [lang, setLang] = useState(() => serverState?.language || initialLang || initialLanguage());
  // 预览模式下语言由预览弹窗工具栏控制（iframe 内的浮层触发器不可靠）
  const currentLang = previewLang || lang;
  const [langBusy, setLangBusy] = useState(false);
  const pendingLanguages = useRef(new Set());
  // 首屏只带中英配置，切换到其它语言时按需拉取该语言片段并合并进当前数据
  const loadLanguage = useCallback(async (code) => {
    if (!token || providedData || demo || code === 'zh' || code === 'en') return;
    if (pendingLanguages.current.has(code)) return;
    pendingLanguages.current.add(code);
    try {
      const result = await api.get(`/public/trace/${token}/translations/${code}`, { silent: true });
      setData((prev) => prev ? {
        ...prev,
        product: { ...prev.product, translations: { ...(prev.product.translations || {}), [code]: result.translations || {} } },
      } : prev);
    } catch (error) {
      console.warn('语言内容加载失败', error);
    } finally {
      pendingLanguages.current.delete(code);
    }
  }, [token, providedData, demo]);
  const changeLang = async (next) => {
    if (onPreviewLangChange) { onPreviewLangChange(next); return; }
    // 等语言数据到位后再切换，避免先显示英文回退内容再跳变
    if (!data?.product?.translations?.[next]) {
      setLangBusy(true);
      try { await loadLanguage(next); } finally { setLangBusy(false); }
    }
    setLang(next);
  };
  const [pdfPreview, setPdfPreview] = useState(null);
  const [leadOpen, setLeadOpen] = useState(false);
  const [leadSubmitting, setLeadSubmitting] = useState(false);
  const [leadForm] = Form.useForm();
  const loaded = useRef(Boolean(serverState?.data));
  const visitRecorded = useRef(false);
  const t = getTraceDictionary(currentLang);

  const openLeadForm = () => {
    if (!data?.consultationEnabled) { message.info(t.leadUnavailable); return; }
    leadForm.resetFields(); setLeadOpen(true);
  };
  const submitLead = async () => {
    const values = await leadForm.validateFields();
    setLeadSubmitting(true);
    try {
      const result = await api.post(demo ? '/public/demo/leads' : `/public/trace/${token}/leads`, values);
      message.success(result.message || t.leadSuccess); setLeadOpen(false);
    } finally { setLeadSubmitting(false); }
  };

  useEffect(() => {
    if (providedData) { setData(providedData); setError(null); return; }
    // 短链接页面的令牌还没拿到时先按短链接换取，拿到后再按普通公开页处理
    if (!token) {
      if (!isShortLink) return;
      api.get(`/public/short-link/${shortCompanyId}/${shortProductId}/${shortTraceId}`, { silent: true })
        .then((result) => { setShortToken(result.trace.token); loaded.current = true; setData(result); })
        .catch((err) => setError({ status: err.response?.status, message: err.friendlyMessage || t.unavailable }));
      return;
    }
    if (loaded.current) {
      if (serverState?.data && !visitRecorded.current) {
        visitRecorded.current = true;
        api.post(`/public/trace/${token}/visit`, {}, { silent: true })
          .catch((error) => console.warn('公开访问统计记录失败', error));
      }
      return;
    }
    loaded.current = true;
    api.get(`/public/trace/${token}`, { silent: true })
      .then(setData)
      .catch((err) => setError({ status: err.response?.status, message: err.friendlyMessage || t.unavailable }));
  }, [providedData, token, serverState, isShortLink, shortCompanyId, shortProductId, shortTraceId, t]);
  useEffect(() => {
    localStorage.setItem('bp_trace_language', currentLang);
    document.documentElement.lang = currentLang;
    if (!providedData) {
      const url = new URL(window.location.href);
      // 默认英语不写入 ?lang=，避免打开二维码页即出现地址栏跳转（视觉闪动）；
      // 只有用户主动切换语言或 URL 已带语言参数时才同步，且使用静默替换而非刷新。
      if (currentLang === 'en' && !url.searchParams.has('lang')) return;
      url.searchParams.set('lang', currentLang);
      window.history.replaceState(null, '', url);
    }
  }, [currentLang, providedData]);
  // CSR 兜底：SSR 未下发当前语言（如直接带 ?lang= 打开但服务端未渲染）时自动补齐
  useEffect(() => {
    if (!data || providedData || demo) return;
    if (currentLang === 'zh' || currentLang === 'en') return;
    if (data.product?.translations?.[currentLang]) return;
    loadLanguage(currentLang);
  }, [data, currentLang, providedData, demo, loadLanguage]);

  if (error) {
    // 403 只来自订阅门禁：企业会员过期时展示续费引导，其它情况沿用档案不可用提示
    const expired = error.status === 403;
    if (expired) {
      // 到期页没有语言切换入口，而公开页默认英语、语言只由 ?lang= 决定：
      // 中英双语同时展示，保证扫码进来的中英文访客都看得懂；当前语言的在前
      const primary = currentLang === 'zh' ? getTraceDictionary('zh') : getTraceDictionary('en');
      const secondary = currentLang === 'zh' ? getTraceDictionary('en') : getTraceDictionary('zh');
      return (
        <div className="public-error">
          <Result
            status="403"
            title={<span className="public-error-bilingual public-error-bilingual-title"><span>{primary.subscriptionExpiredTitle}</span><span className="public-error-secondary">{secondary.subscriptionExpiredTitle}</span></span>}
            subTitle={<span className="public-error-bilingual public-error-bilingual-text"><span>{primary.subscriptionExpired}</span><span className="public-error-secondary">{secondary.subscriptionExpired}</span></span>}
          />
        </div>
      );
    }
    return <div className="public-error"><Result status="404" title={t.errorTitle} subTitle={error.message} /></div>;
  }
  if (!data) return <div className="page-loading public-loading"><Spin size="large" /><p>{t.loading}</p></div>;
  const { product: p, company: c, attachments = [] } = data;
  const website = normalizeWebsiteUrl(c?.website);
  const company = { ...c, website };
  // 有害物质标题的「（除镉铅汞外）」说明由企业资料开关控制（默认显示）
  const hazardTitle = hazardousSubstancesTitle(t, c?.hazardExclusionNote);
  // 仅当企业关闭「（除镉铅汞外）」说明时，才展示新增的「有害物质（除铅镉汞以外）」区块
  const showOtherHazardous = c?.hazardExclusionNote === false;
  const theme = normalizeTheme(c?.theme);
  // 紧凑卡片主题的细分配置：配色与版式（预览弹窗里可临时切换对比）
  const themeConfig = normalizeThemeConfig(c?.themeConfig);
  const v = (field) => resolveProductField(p, field, currentLang);
  const productName = v('productName');
  // 顶部型号卡副标题：产品类型 + 电池类别（产品类型为独立字段，与化学体系无关）
  const heroSubtitle = [v('productType'), v('category')].filter(Boolean).join(' · ');
  const companyName = currentLang === 'zh' ? c.name : c.nameEn || c.name;
  const companyAddress = currentLang === 'zh' ? c.address : c.addressEn || c.address;
  // 联系人：非中文语言优先英文名，未填写时回退中文
  const contactPerson = currentLang === 'zh' ? c.contactPerson : c.contactPersonEn || c.contactPerson;
  const rawMaterials = (v('rawMaterials') || []).filter((item) => hasContent(materialName(item)));
  // 成分按是否配置比例分组：有比例走占比条，无比例走紧凑标签，不再展示成整行空条
  const rawMaterialBars = rawMaterials.filter((item) => parsePercentage(item.percentage));
  const rawMaterialTags = rawMaterials.filter((item) => !(item.percentage != null && Number.isFinite(Number(item.percentage))));
  const hazardousSubstances = (v('hazardousSubstances') || []).filter((item) => hasContent(materialName(item)));
  const otherHazardousSubstances = showOtherHazardous
    ? (v('otherHazardousSubstances') || []).filter((item) => hasContent(materialName(item)))
    : [];
  const extinguishingAgents = (v('extinguishingAgents') || []).filter(hasContent);
  const recycledContent = (v('recycledContent') || []).filter((item) => hasContent(materialName(item)));
  const safetyWarnings = normalizeSectionContent(v('safetyWarnings'));
  const certifications = (v('certifications') || []).filter(hasContent);
  const customSpecifications = (v('customSpecifications') || []).filter((item) => hasContent(item.name) && hasContent(item.value));
  const carbonFootprintNote = v('carbonFootprintNote');
  const environmentalImpact = v('environmentalImpact');
  const wasteManagement = v('wasteManagement');
  const complianceStatement = v('complianceStatement');
  // 信息总览：按所选模式展示（逐项输入拆键值对，自由编排直接渲染富文本）
  const overview = normalizeSectionContent(v('overview'));
  const overviewDisplay = pickSectionDisplay(overview);
  const hasOverview = overviewDisplay != null;
  // 自由编排模式由内容自行组织版面，不再显示板块标题
  const overviewFreeLayout = overviewDisplay?.mode === 'html';
  // 信息总览里展示的标签：公开页、产品列表预览、管理员预览、编辑页预览共用 overviewLabelOf 这一条规则
  const overviewLabel = overviewLabelOf({
    preview: Boolean(previewData), formTemplateId: p.labelTemplateId, savedTemplateId: data.labelTemplateId, labelOverview: data.labelOverview,
  });
  const showLabel = overviewLabel.show;
  const baseSpecifications = [
    { key: 'weight', icon: <InboxOutlined />, label: t.weight, value: p.weightG != null ? `${p.weightG} g` : null },
    { key: 'voltage', icon: <ThunderboltOutlined />, label: t.voltage, value: p.nominalVoltage != null ? `${p.nominalVoltage} V` : null },
    { key: 'capacity', icon: <DatabaseOutlined />, label: t.capacity, value: p.capacityMah != null ? `${p.capacityMah} mAh` : null },
    { key: 'energy', icon: <GoldOutlined />, label: t.energy, value: p.energyWh != null ? `${p.energyWh} Wh` : null },
    { key: 'dimensions', icon: <CompassOutlined />, label: t.dimensions, value: v('dimensions') },
    { key: 'cycle', icon: <ClockCircleOutlined />, label: t.cycle, value: v('cycleLife') },
  ];
  const operatingSpecifications = [
    { key: 'chargeCurrent', icon: <ThunderboltOutlined />, label: t.chargeCurrent, value: v('chargeCurrent') },
    { key: 'dischargeCurrent', icon: <ThunderboltOutlined />, label: t.dischargeCurrent, value: v('dischargeCurrent') },
    { key: 'maxChargeCurrent', icon: <ArrowUpOutlined />, label: t.maxChargeCurrent, value: v('maxChargeCurrent') },
    { key: 'maxDischargeCurrent', icon: <ArrowUpOutlined />, label: t.maxDischargeCurrent, value: v('maxDischargeCurrent') },
    { key: 'chargeCutoffVoltage', icon: <ThunderboltOutlined />, label: t.chargeCutoffVoltage, value: v('chargeCutoffVoltage') },
    { key: 'dischargeCutoffVoltage', icon: <ThunderboltOutlined />, label: t.dischargeCutoffVoltage, value: v('dischargeCutoffVoltage') },
    { key: 'chargeTemp', icon: <FireOutlined />, label: t.chargeTemp, value: v('chargeTemp') },
    { key: 'dischargeTemp', icon: <CloudOutlined />, label: t.dischargeTemp, value: v('dischargeTemp') },
    { key: 'storageTemp', icon: <ContainerOutlined />, label: t.storageTemp, value: v('storageTemp') },
    { key: 'thicknessExpansion', icon: <DeploymentUnitOutlined />, label: t.thicknessExpansion, value: v('thicknessExpansion') },
  ];
  const hasBaseSpecifications = baseSpecifications.some((item) => hasContent(item.value));
  const hasOperatingSpecifications = operatingSpecifications.some((item) => hasContent(item.value));
  const hasSpecifications = hasBaseSpecifications || hasOperatingSpecifications || customSpecifications.length > 0;
  const hasMaterials = rawMaterials.length > 0 || hazardousSubstances.length > 0 || otherHazardousSubstances.length > 0 || extinguishingAgents.length > 0;
  // 「环境信息」只放量化数据（碳足迹数值、再生材料含量）；碳足迹核算说明与有害物质的环境与健康影响
  // 并入「安全与合规」，与安全警告、废旧电池管理、符合性声明放在同一面板
  // 钴锂镍铅再生料比例与碳足迹方法学：共享字段（不翻译），金属名与方法学名称按当前语言取字典
  const recycledMetalsText = RECYCLED_METALS
    .filter((metal) => p.recycledMetals?.[metal.key] != null)
    .map((metal) => `${t.metalNames?.[metal.key] || metal.label} ${p.recycledMetals[metal.key]}%`)
    .join(' · ');
  const methodologyLabel = p.carbonFootprintMethodology
    ? (t.methodologyLabels?.[p.carbonFootprintMethodology] || CARBON_METHODOLOGIES.find((item) => item.value === p.carbonFootprintMethodology)?.label || p.carbonFootprintMethodology)
    : '';
  const declarationParts = [
    p.carbonFootprintDeclarationVersion ? `${t.carbonDeclaration || 'Declaration'} ${p.carbonFootprintDeclarationVersion}` : '',
    p.carbonFootprintDeclarationDate ? String(p.carbonFootprintDeclarationDate).slice(0, 10) : '',
  ].filter(Boolean);
  const hasCarbonValue = p.carbonFootprintKgCo2e != null;
  const hasCarbonFootprint = hasCarbonValue || Boolean(methodologyLabel)
    || Boolean(recycledMetalsText) || declarationParts.length > 0;
  const hasEnvironment = hasCarbonFootprint || recycledContent.length > 0;
  const hasEnvironmentalImpact = hasContent(environmentalImpact);
  const hasCarbonNote = hasContent(carbonFootprintNote);
  // 图标改为在富文本/逐项列表里内联插入，不再单独配置板块图标
  const hasSafety = sectionHasContent(safetyWarnings) || sectionHasContent(wasteManagement);
  // 符合性声明（DOC）文件在「合规声明」里平铺展示，不进「检测报告与文件」
  const docFiles = attachments.filter(isDocAttachment);
  // 声明文件（DoC）：公开页看服务端下发的 docAvailable（开关开启且已选签名）；
  // 后台预览被表单值覆盖后 product.docEnabled 存在，以表单值为准（此时 product.docSignatureId 可能为空）
  const docReady = p.docEnabled != null ? Boolean(p.docEnabled && p.docSignatureId) : Boolean(p.docAvailable);
  // 后台预览按产品当前保存值生成；公开页按已发布快照生成，并把当前语言带过去
  const docHref = !docReady || !p.id || String(p.id) === 'PREVIEW'
    ? null
    : (previewData ? `/doc/preview/${p.id}` : `/doc/${encodeURIComponent(token)}?lang=${encodeURIComponent(currentLang)}`);
  const hasCompliance = certifications.length > 0 || hasContent(complianceStatement) || docFiles.length > 0 || docReady;
  const hasSafetyCompliance = hasSafety || hasEnvironmentalImpact || hasCarbonNote || hasCompliance;
  const reports = attachments.filter((item) => !isDocAttachment(item)).map((item) => ({ ...item, expired: item.validUntil && new Date(item.validUntil) < new Date().setHours(0, 0, 0, 0) }));
  const productImages = (Array.isArray(p.images) ? p.images : []).filter((url) => typeof url === 'string' && url);
  // 公开档案防复制水印：由企业资料开启，内容默认取企业中英文名称
  const watermarkBackground = watermarkStyle({ enabled: c?.watermarkEnabled, text: c?.watermarkText });
  const floatingLabels = {
    backToTop: currentLang === 'zh' ? '返回顶部' : 'Back to top',
    language: currentLang === 'zh' ? '切换语言' : 'Change language',
    consult: t.consult,
  };
  // 公开页模块展示顺序由企业资料配置，缺省回退默认顺序
  const sectionOrder = normalizeSectionOrder(c?.sectionOrder);
  // 经典文档版式：按配置顺序渲染各模块，编号与侧栏锚点同步跟随
  let classicNumber = 0;
  const nextNumber = () => String(++classicNumber).padStart(2, '0');
  const classicSectionRenderers = {
    overview: () => (hasOverview || showLabel) && <section className="trace-overview">
      {(!hasOverview || !overviewFreeLayout) && <h3 className="trace-overview-title"><span className="title-icon"><DashboardOutlined /></span>{t.overview}</h3>}
      {showLabel && <OverviewLabel token={data.trace.token} templateId={overviewLabel.templateId} product={p} company={company} language={currentLang} />}
      {hasOverview && <SectionContent value={overview} variant="classic" />}
    </section>,
    manufacturer: () => <Section number={nextNumber()} title={t.manufacturer} className="manufacturer-section"><div className="manufacturer-card"><div className="manufacturer-identity">{company.logoUrl && <img className="manufacturer-logo" src={company.logoUrl} alt="" />}<div><h3><span className="title-icon"><IconGlyph item={{ type: 'builtin', key: 'factory' }} size={22} /></span>{companyName}{c.brand && <span className="manufacturer-brand">{t.brand}<span className="manufacturer-brand-value">{c.brand}</span></span>}</h3><p><EnvironmentOutlined /> {companyAddress || t.noData}</p>{c.postalCode && <p className="manufacturer-postal"><PushpinOutlined /> {t.postalCode}: {c.postalCode}</p>}</div></div><div className="contact-list">{contactPerson && <span><UserOutlined /> {t.contactPerson}: {contactPerson}</span>}{c.phone && <span><PhoneOutlined /> {c.phone}</span>}{c.email && <a href={`mailto:${c.email}`}><MailOutlined /> {c.email}</a>}{website && <a href={website} target="_blank" rel="noreferrer"><GlobalOutlined /> {website}</a>}</div></div></Section>,
    identity: () => <div id="identity"><Section number={nextNumber()} title={t.id}><DataGrid items={[{ label: t.model, value: p.model }, { label: t.batch, value: v('batchNo') }, { label: t.order, value: v('customerOrderNo') }, { label: t.serialNo, value: v('serialNo') }, { label: t.version, value: v('version') }, { label: t.category, value: v('category') }, { label: t.chemistry, value: v('chemistry') }, { label: t.date, value: v('manufacturingDate') }, { label: t.place, value: v('manufacturePlace') }, { label: 'INP No.', value: p.inpNo }, { label: t.reportNo, value: p.reportNo }]} />{productImages.length > 0 && <><h3 className="subsection-heading">{t.productImages || (currentLang === 'zh' ? '产品图片' : 'Product images')}</h3><div className="product-gallery"><Image.PreviewGroup><Carousel dots={productImages.length > 1} draggable>{productImages.map((url, index) => <div className="product-gallery-slide" key={`${url}-${index}`}><Image src={url} alt={`${productName}-${index + 1}`} loading="lazy" /></div>)}</Carousel></Image.PreviewGroup></div></>}</Section></div>,
    specifications: () => hasSpecifications && <div id="specifications"><Section number={nextNumber()} title={t.specs}>
      {hasBaseSpecifications && <DataGrid items={baseSpecifications} rows />}
      {hasOperatingSpecifications && <><h3 className="subsection-heading">{t.operating}</h3><DataGrid items={operatingSpecifications} rows /></>}
      {customSpecifications.length > 0 && <><h3 className="subsection-heading">{t.customSpecifications}</h3><DataGrid items={customSpecifications.map((item) => ({ label: item.name, value: item.value }))} rows /></>}
    </Section></div>,
    materials: () => hasMaterials && <div id="materials"><Section number={nextNumber()} title={t.materials}><div className={`material-layout${!rawMaterials.length || (!hazardousSubstances.length && !otherHazardousSubstances.length && !extinguishingAgents.length) ? ' single' : ''}`}>
      {rawMaterials.length > 0 && <div><h3><span className="title-icon"><IconGlyph item={p.sectionIcons?.rawMaterials || { type: 'builtin', key: 'materials' }} size={20} /></span>{t.rawMaterials}</h3>
        {rawMaterialBars.length > 0 && <div className="material-bars">{rawMaterialBars.map((item, index) => <div className="material-bar" key={`${materialName(item)}-${index}`}><div><span>{materialName(item)}</span><b>{formatPercentage(item.percentage)}</b></div><div className="bar-track"><i style={{ width: `${Math.min(100, parsePercentage(item.percentage)?.max || 0)}%` }} /></div></div>)}</div>}
        {rawMaterialTags.length > 0 && <div className="plain-tags material-tags">{rawMaterialTags.map((item, index) => <span key={`${materialName(item)}-${index}`}>{materialName(item)}</span>)}</div>}
      </div>}
      {(hazardousSubstances.length > 0 || otherHazardousSubstances.length > 0 || extinguishingAgents.length > 0) && <div>
        {hazardousSubstances.length > 0 && <><h3><span className="title-icon"><IconGlyph item={p.sectionIcons?.hazardousSubstances || { type: 'builtin', key: 'hazard' }} size={20} /></span>{hazardTitle}</h3><div className="substance-list">{hazardousSubstances.map((item, index) => <div key={index}><div><span>{materialName(item)}</span>{item.result && <small className="substance-result">{item.result}</small>}</div>{item.formula && <b>{item.formula}</b>}</div>)}</div></>}
        {otherHazardousSubstances.length > 0 && <><h3><span className="title-icon"><IconGlyph item={p.sectionIcons?.otherHazardousSubstances || { type: 'builtin', key: 'hazard' }} size={20} /></span>{t.otherHazardousSubstances}</h3><div className="substance-list substance-list-alert">{otherHazardousSubstances.map((item, index) => <div key={index}><div><span>{materialName(item)}</span>{item.result && <small className="substance-result">{item.result}</small>}</div>{item.formula && <b>{item.formula}</b>}</div>)}</div></>}
        {extinguishingAgents.length > 0 && <><h3 className="extinguishing"><span className="title-icon"><IconGlyph item={{ type: 'builtin', key: 'extinguisher' }} size={20} /></span>{t.extinguishingAgents}</h3><div className="plain-tags">{extinguishingAgents.map((item) => <span key={item}>{item}</span>)}</div></>}
      </div>}
    </div></Section></div>,
    environment: () => hasEnvironment && <Section number={nextNumber()} title={t.environment}><div className={`environment-grid${!hasCarbonValue || (!recycledContent.length && !recycledMetalsText && !methodologyLabel) ? ' single' : ''}`}>
      {hasCarbonValue && <div className="carbon-card"><span>{t.carbonFootprint}</span><strong>{p.carbonFootprintKgCo2e}<small> kg CO₂e</small></strong></div>}
      {(recycledContent.length > 0 || recycledMetalsText || methodologyLabel) && <div>
        {recycledContent.map((item, index) => <div className="recycled-row" key={index}><span>{t.recycled} {materialName(item)}</span><b>{item.percentage != null ? formatPercentage(item.percentage) : '—'}</b></div>)}
        {recycledMetalsText && <div className="recycled-row"><span>{t.recycledMetals}</span><b>{recycledMetalsText}</b></div>}
        {methodologyLabel && <div className="recycled-row"><span>{t.carbonMethodology}</span><b>{[methodologyLabel, ...declarationParts].join(' · ')}</b></div>}
      </div>}
    </div></Section>,
    safety: () => hasSafetyCompliance && <div id="safety"><Section number={nextNumber()} title={t.safetyCompliance}>
      {sectionHasContent(safetyWarnings) && <div className="warning-box"><h3>{t.safetyWarning}</h3><SectionContent value={safetyWarnings} variant="classic" ordered /></div>}
      {hasContent(wasteManagement) && <div className="waste-copy"><h3>{t.wasteManagement}</h3><RichTextContent value={wasteManagement} /></div>}
      {hasEnvironmentalImpact && <div className="waste-copy"><h3>{t.environmentalImpact}</h3><RichTextContent value={environmentalImpact} /></div>}
      {hasCarbonNote && <div className="waste-copy"><h3>{t.carbonFootprintNote}</h3><RichTextContent value={carbonFootprintNote} /></div>}
      {hasCompliance && <div className="compliance-card"><div>{certifications.length > 0 && <div className="plain-tags">{certifications.map((item) => <span key={item}>{item}</span>)}</div>}<RichTextContent value={complianceStatement} /><DocGallery items={docFiles} title={t.docDeclarations} language={currentLang} onOpenPdf={setPdfPreview} />{docHref && <div className="doc-view"><Button href={docHref} target="_blank" icon={<FileTextOutlined />}>{t.viewDoc}</Button></div>}</div></div>}
    </Section></div>,
    reports: () => reports.length > 0 && <div id="documents"><Section number={nextNumber()} title={t.reports}><div className="report-list">{reports.map((item) => <article className="report-item" key={item.id}><FilePdfOutlined /><div className="report-info"><h3>{resolveAttachmentTitle(item, currentLang) || item.reportType || t.testReport}</h3><p>{item.originalName}</p><span>{item.reportNo || '—'} · {formatSize(item.fileSize)}</span></div><div className="report-validity">{item.expired && <Tag color="red">{t.expired}</Tag>}<span>{item.validUntil ? `${t.expires} ${item.validUntil}` : t.longTerm}</span></div><div className="report-actions"><Button onClick={() => setPdfPreview(item)} icon={<FilePdfOutlined />}>{t.viewOnline}</Button>{item.downloadUrl && <Button href={item.downloadUrl} icon={<DownloadOutlined />}>{t.download}</Button>}</div></article>)}</div></Section></div>,
  };
  const classicNavBySection = {
    identity: ['identity', t.id, true],
    specifications: ['specifications', t.specs, hasSpecifications],
    materials: ['materials', t.materials, hasMaterials],
    safety: ['safety', t.safetyCompliance, hasSafetyCompliance],
    reports: ['documents', t.reports, reports.length > 0],
  };

  return (
    <main className={`public-trace theme-${theme} ct-a-${themeConfig.accent} ct-s-${themeConfig.style}${providedData ? ' public-trace-embedded' : ''}${previewData ? ' public-trace-preview' : ''}`}>
      {watermarkBackground && <div className="trace-watermark" style={watermarkBackground} aria-hidden="true" />}
      {previewData && <div className="preview-language-slot"><FloatingLanguage language={currentLang} languageLoading={langBusy} languageOptions={LANGUAGE_OPTIONS} onLanguageChange={changeLang} label={floatingLabels.language} /></div>}
      {!previewData && (
        <TopNoticeBar
          delay={2000}
          icon={<RocketOutlined />}
          message={t.promoBarText}
          actionText={t.promoBarAction}
          actionHref={PROMOTE_URL}
          closeLabel={t.promoBarClose}
          storageKey="bp_trace_promo_closed"
        />
      )}
      {theme === 'plain' ? (
        <CompactTraceBody model={{
          p, c: company, t, currentLang, productName, companyName, companyAddress, reports, productImages,
          baseSpecifications, operatingSpecifications, customSpecifications, rawMaterials, hazardousSubstances,
          otherHazardousSubstances, extinguishingAgents, recycledContent, safetyWarnings, certifications, carbonFootprintNote,
          environmentalImpact, wasteManagement, complianceStatement, overview, overviewLabel: showLabel ? <OverviewLabel fill token={data.trace.token} templateId={overviewLabel.templateId} product={p} company={company} language={currentLang} /> : null,
          sectionOrder, hasEnvironment, hasCarbonFootprint, category: v('category'), productType: v('productType'), chemistry: v('chemistry'), batchNo: v('batchNo'), customerOrderNo: v('customerOrderNo'), serialNo: v('serialNo'), manufacturingDate: v('manufacturingDate'),
          version: v('version'), contactPerson, manufacturePlace: v('manufacturePlace'), onOpenPdf: setPdfPreview, previewData, demo, docs: docFiles, docHref, hazardTitle,
        }} />
      ) : (<>
      <section className="trace-hero" id="top">
        <div className="hero-grid">
          <div className="hero-copy"><span className="eyebrow light">{t.regulation}</span><div className="verified-line"><CheckCircleFilled /> {t.verified}</div><h1>{productName}</h1><div className="hero-model">{p.model}</div>{heroSubtitle && <p>{heroSubtitle}</p>}<div className="hero-tags">{p.batchNo && <span>{`${t.batch} ${v('batchNo')}`}</span>}{p.manufacturingDate && <span>{p.manufacturingDate}</span>}</div></div>
          <div className="battery-emblem" aria-hidden="true"><div className="battery-outline"><div className="battery-terminal" /><div className="battery-core"><span>Li</span><small>ENERGY<br />DOCUMENTED</small></div></div><div className="emblem-ring ring-one" /><div className="emblem-ring ring-two" /></div>
        </div>
        <div className="hero-metrics">{[[t.capacity, p.capacityMah, 'mAh'], [t.voltage, p.nominalVoltage, 'V'], [t.energy, p.energyWh, 'Wh'], [t.weight, p.weightG, 'g']].map(([label, value, unit]) => <div key={label}><span>{label}</span><strong>{value ?? '—'} <small>{value != null && unit}</small></strong></div>)}</div>
      </section>
      <div className="trace-content">
        <aside className="trace-aside"><div className="aside-sticky"><span>DOCUMENT</span><b>{p.model}</b><nav>{sectionOrder.map((key) => classicNavBySection[key]).filter(Boolean).filter(([, , visible]) => visible).map(([id, label]) => <a href={`#${id}`} key={id}>{label}</a>)}</nav><div className="document-code">BP / {String(p.id).padStart(6, '0')}</div></div></aside>
        <div className="trace-main">
          {sectionOrder.map((key) => <React.Fragment key={key}>{classicSectionRenderers[key]?.()}</React.Fragment>)}
        </div>
      </div>
      <footer className="public-footer"><div className="public-brand"><span className="brand-mark">B</span><span>硬蚂电池追溯</span></div><p>{companyName}</p><span>{t.footer} · Trace ID {(data.trace.shortLink ? data.trace.shortLink.url.replace(/^https?:\/\/[^/]+/i, '') : `${data.trace.token.slice(0, 12).toUpperCase()}`)}</span></footer>
      </>)}
      {!previewData
        ? <FloatingActions language={currentLang} languageLoading={langBusy} languageOptions={LANGUAGE_OPTIONS} onLanguageChange={changeLang} onConsult={openLeadForm} labels={floatingLabels} />
        : <FloatingQuickActions onConsult={openLeadForm} labels={floatingLabels} />}
      <Modal title={`${t.leadTitle} · ${p.model}`} open={leadOpen} onCancel={() => setLeadOpen(false)} onOk={submitLead} okText={t.leadSubmit} confirmLoading={leadSubmitting} width={560}>
        <p className="modal-intro">{productName} · {t.leadSubtitle}</p>
        <Form form={leadForm} layout="vertical" onFinish={submitLead}>
          <div className="form-grid two"><Form.Item name="name" label={t.leadName} rules={[{ required: true, message: t.leadName }]}><Input maxLength={80} /></Form.Item><Form.Item name="email" label={t.leadEmail} rules={[{ required: true, message: t.leadEmail }, { validator: (_, value) => (!value || isEmail(value) ? Promise.resolve() : Promise.reject(new Error(t.leadEmailInvalid))) }]}><Input maxLength={190} /></Form.Item></div>
          <div className="form-grid two"><Form.Item name="phone" label={t.leadPhone} rules={[{ validator: (_, value) => (!value || isPhone(value) ? Promise.resolve() : Promise.reject(new Error(t.leadPhoneInvalid))) }]}><Input maxLength={80} /></Form.Item><Form.Item name="companyName" label={t.leadCompany}><Input maxLength={190} /></Form.Item></div>
          <Form.Item name="message" label={t.leadMessage}><Input.TextArea rows={5} maxLength={5000} showCount /></Form.Item>
        </Form>
      </Modal>
      {pdfPreview && <React.Suspense fallback={null}><PdfPreview
        open
        file={pdfPreview.viewUrl}
        downloadUrl={pdfPreview.downloadUrl}
        title={resolveAttachmentTitle(pdfPreview, currentLang) || pdfPreview.reportType || pdfPreview.originalName}
        onClose={() => setPdfPreview(null)}
        // 企业成员在公开页看附件时，也能直接调出「单独分享」（连点标题三下）；示例档案没有真实产品，不支持
        shareTarget={demo || !data?.product?.id ? null : { productId: data.product.id, item: pdfPreview }}
        text={{ download: t.download, loadError: t.pdfLoadError, previewOnly: t.previewOnly }}
      /></React.Suspense>}
    </main>
  );
}
