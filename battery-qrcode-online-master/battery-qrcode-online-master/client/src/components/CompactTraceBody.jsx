import React from 'react';
import { AppstoreOutlined, BarcodeOutlined, CalendarOutlined, CloudOutlined, CompassOutlined, DashboardOutlined, DeleteOutlined, DownloadOutlined, EnvironmentOutlined, ExperimentOutlined, FieldNumberOutlined, FileDoneOutlined, FilePdfOutlined, FileTextOutlined, GlobalOutlined, InboxOutlined, MailOutlined, NodeIndexOutlined, PhoneOutlined, PictureOutlined, ProfileOutlined, PushpinOutlined, SafetyCertificateOutlined, ShopOutlined, TagOutlined, ThunderboltOutlined, UserOutlined, WarningOutlined } from '@ant-design/icons';
import { Carousel, Image } from 'antd';
import SectionContent from './SectionContent';
import DocGallery from './DocGallery';
import IconGlyph from './IconGlyph';
import { PROMOTE_URL } from './FloatingActions';
import { sectionHasContent, pickSectionDisplay } from '../../../shared/sectionContent.js';
import { resolveAttachmentTitle } from '../../../shared/productOptions.js';
import { formatPercentage, parsePercentage } from '../../../shared/percentage.js';
import { CARBON_METHODOLOGIES, RECYCLED_METALS } from '../../../shared/carbonFootprint.js';
import { normalizeSectionOrder } from '../../../shared/sectionOrder.js';

/**
 * 「紧凑卡片」主题：完全按 szouyi.com/yxl 那份欧盟电池信息页的版式重排
 * （460px 单列、渐变标题卡、白卡 + 圆角 + 阴影、label/value 行、3 列危害物卡、
 *  化学组成表、a)~f) 字母编号、可折叠的安全警告与报告列表），仅替换配色为松青系。
 */

const stripTags = (value) => String(value || '').replace(/<[^>]*>/g, ' ').replace(/&(?:nbsp|#160);/gi, ' ').trim();
const hasContent = (value) => {
  // 板块双模式负载
  if (value && typeof value === 'object' && !Array.isArray(value)) return sectionHasContent(value);
  return /<img[\s>]/i.test(String(value || '')) || stripTags(value).length > 0;
};

function Rows({ items }) {
  const list = items.filter((item) => hasContent(item.value));
  if (!list.length) return null;
  return <>{list.map((item, index) => <div className="ct-row" key={`${item.label}-${index}`}><div className="ct-l">{item.icon && <span className="ct-field-icon">{item.icon}</span>}{item.label}</div><div className="ct-v">{item.value}</div></div>)}</>;
}

export default function CompactTraceBody({ model }) {
  const {
    p, c, t, productName, companyName, companyAddress, reports, productImages,
    baseSpecifications, operatingSpecifications, customSpecifications,
    rawMaterials, hazardousSubstances, otherHazardousSubstances, extinguishingAgents, recycledContent,
    safetyWarnings, certifications, carbonFootprintNote, environmentalImpact,
    wasteManagement, complianceStatement, overview, overviewLabel = null, docs = [], docHref = null,
    sectionOrder, hasEnvironment, hasCarbonFootprint, onOpenPdf, previewData, currentLang, demo, hazardTitle,
  } = model;
  const specCards = baseSpecifications.filter((item) => hasContent(item.value)).slice(0, 4);
  // 成分按是否配置比例分组：有比例走表格式占比行，无比例走紧凑标签
  const hasRatio = (item) => Boolean(parsePercentage(item.percentage));
  const rawMaterialBars = rawMaterials.filter(hasRatio);
  const rawMaterialTags = rawMaterials.filter((item) => !hasRatio(item));
  const operatingRows = [...operatingSpecifications, ...customSpecifications.map((item) => ({ label: item.name, icon: <TagOutlined />, value: item.value }))];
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
  // 头部：型号为主标题，产品名称单独一行展示（型号为空时以产品名称兜底）
  const headTitle = p.model || productName;
  const showProductName = Boolean(productName) && productName !== headTitle;
  // 顶部副标题：产品类型 + 电池类别（化学体系独立展示在「电池识别」区）
  const subtitle = [model.productType, model.category].filter(hasContent).join(' · ');
  const identification = [
    { label: t.model, icon: <TagOutlined />, value: p.model },
    { label: t.batch, icon: <BarcodeOutlined />, value: model.batchNo },
    { label: t.category, icon: <AppstoreOutlined />, value: model.category },
    { label: t.chemistry, icon: <ExperimentOutlined />, value: model.chemistry },
    { label: t.order, icon: <FileTextOutlined />, value: model.customerOrderNo },
    { label: t.serialNo, icon: <FieldNumberOutlined />, value: model.serialNo },
    { label: 'INP No.', icon: <FieldNumberOutlined />, value: p.inpNo },
    { label: t.reportNo, icon: <FileDoneOutlined />, value: p.reportNo },
    { label: t.version, icon: <NodeIndexOutlined />, value: model.version },
  ];
  const manufacturing = [
    { label: t.place, icon: <ShopOutlined />, value: model.manufacturePlace },
    { label: t.date, icon: <CalendarOutlined />, value: model.manufacturingDate },
  ];
  // 信息总览：按所选模式展示（逐项输入按「标签：值」拆成键值对，自由编排渲染富文本）
  const overviewPayload = pickSectionDisplay(overview);
  const overviewItems = (overviewPayload?.mode === 'list' ? overviewPayload.items : [])
    .map((item) => {
      const text = String(item.text || '').trim();
      const matched = text.match(/^([^：:]{1,40})[：:]\s*(.+)$/);
      return { label: matched ? matched[1].trim() : '', value: matched ? matched[2].trim() : text, icon: item.icon?.url || null };
    })
    .filter((item) => item.value);

  // 各逻辑模块渲染器：与经典主题共用一套模块 key，按企业配置的顺序拼装，内部版式不变
  const sectionRenderers = {
    overview: () => (overviewPayload || overviewLabel) && (
      <section className="ct-card ct-overview">
        {/* 产品标签排在信息总览内容前面；没有填写信息总览时，这张卡片里只有标签 */}
        {(overviewPayload ? overviewPayload.mode !== 'html' : true) && <div className="ct-cap"><span className="title-icon"><DashboardOutlined /></span>{t.overview}</div>}
        {overviewLabel}
        {overviewPayload && (overviewPayload.mode === 'list' ? (
          <div className="ct-grid">
            {overviewItems.map((item, index) => (
              <div className={`ct-spec ct-c${(index % 4) + 1}`} key={index}>
                {item.label && <span>{item.label}</span>}
                <b>{item.icon && <img className="ct-overview-icon" src={item.icon} alt="" />}{item.value}</b>
              </div>
            ))}
          </div>
        ) : <SectionContent value={overviewPayload} variant="compact" />)}
      </section>
    ),
    manufacturer: () => (
      <section className="ct-card ct-company">
        <div className="ct-cap"><span className="title-icon"><IconGlyph item={{ type: 'builtin', key: 'factory' }} size={20} /></span>{t.manufacturer}</div>
        <div className="ct-name">{c.logoUrl && <img className="ct-logo" src={c.logoUrl} alt="" />}{companyName}{c.brand && <span className="manufacturer-brand">{t.brand}<span className="manufacturer-brand-value">{c.brand}</span></span>}</div>
        {companyAddress && <div className="ct-addr"><EnvironmentOutlined /> {companyAddress}</div>}
        {c.postalCode && <div className="ct-addr manufacturer-postal"><PushpinOutlined /> {t.postalCode}: {c.postalCode}</div>}
        <div className="ct-links">
          {model.contactPerson && <span><UserOutlined /> {model.contactPerson}</span>}
          {c.phone && <a href={`tel:${String(c.phone).replace(/[^\d+]/g, '')}`}><PhoneOutlined /> {c.phone}</a>}
          {c.email && <a href={`mailto:${c.email}`}><MailOutlined /> {c.email}</a>}
          {c.website && <a href={c.website} target="_blank" rel="noreferrer"><GlobalOutlined /> {String(c.website).replace(/^https?:\/\//, '')}</a>}
          {demo && <a href="/">返回首页</a>}
        </div>
      </section>
    ),
    identity: () => (
      <>
        <section className="ct-card">
          <div className="ct-cap"><span className="title-icon"><ProfileOutlined /></span>{t.id}</div>
          <Rows items={identification} />
          {productImages.length > 0 && (
            <>
              <div className="ct-cap ct-cap-inline"><span className="title-icon"><PictureOutlined /></span>{t.productImages}</div>
              <Image.PreviewGroup>
                <Carousel dots={productImages.length > 1} draggable>
                  {productImages.map((url, index) => (
                    <div className="ct-gallery" key={`${url}-${index}`}>
                      <Image src={url} alt={`${productName}-${index + 1}`} loading="lazy" />
                    </div>
                  ))}
                </Carousel>
              </Image.PreviewGroup>
            </>
          )}
        </section>
        {manufacturing.some((item) => hasContent(item.value)) && (
          <section className="ct-card">
            <div className="ct-cap"><span className="title-icon"><ShopOutlined /></span>{t.place} / {t.date}</div>
            <Rows items={manufacturing} />
          </section>
        )}
      </>
    ),
    specifications: () => (specCards.length > 0 || operatingRows.some((item) => hasContent(item.value))) && (
      <section className="ct-card">
        <div className="ct-cap"><span className="title-icon"><CompassOutlined /></span>{t.specs}</div>
        {specCards.length > 0 && (
          <div className="ct-grid">
            {specCards.map((item, index) => (
              <div className={`ct-spec ct-c${(index % 4) + 1}`} key={item.label}>
                <span>{item.label}</span>
                <b>{item.value}</b>
              </div>
            ))}
          </div>
        )}
        {operatingRows.some((item) => hasContent(item.value)) && (
          <>
            <div className="ct-cap ct-cap-inline"><span className="title-icon"><ThunderboltOutlined /></span>{t.operating}</div>
            <Rows items={operatingRows} />
          </>
        )}
      </section>
    ),
    materials: () => (
      <>
        {hazardousSubstances.length > 0 && (
          <section className="ct-card">
            <div className="ct-cap"><span className="title-icon"><IconGlyph item={p.sectionIcons?.hazardousSubstances || { type: 'builtin', key: 'hazard' }} size={20} /></span>{hazardTitle || t.hazardousSubstances}</div>
            <div className="ct-hz">
              {hazardousSubstances.map((item, index) => {
                const name = typeof item === 'string' ? item : item.name;
                const formula = typeof item === 'string' ? '' : item.formula;
                const result = typeof item === 'string' ? '' : item.result;
                return (
                  <div className="ct-hz-i" key={`${name}-${index}`}>
                    {formula && <div className="ct-sym">{formula}</div>}
                    <div className="ct-nm">{name}</div>
                    {result && <div className="ct-st">{result}</div>}
                  </div>
                );
              })}
            </div>
            {extinguishingAgents.length > 0 && (
              <>
                <div className="ct-cap ct-cap-inline"><span className="title-icon"><IconGlyph item={{ type: 'builtin', key: 'extinguisher' }} size={20} /></span>{t.extinguishingAgents}</div>
                <div className="ct-tags">{extinguishingAgents.map((item) => <span key={item}>{item}</span>)}</div>
              </>
            )}
          </section>
        )}
        {otherHazardousSubstances.length > 0 && (
          <section className="ct-card">
            <div className="ct-cap"><span className="title-icon"><IconGlyph item={p.sectionIcons?.otherHazardousSubstances || { type: 'builtin', key: 'hazard' }} size={20} /></span>{t.otherHazardousSubstances}</div>
            <div className="ct-hz ct-hz-alert">
              {otherHazardousSubstances.map((item, index) => {
                const name = typeof item === 'string' ? item : item.name;
                const formula = typeof item === 'string' ? '' : item.formula;
                const result = typeof item === 'string' ? '' : item.result;
                return (
                  <div className="ct-hz-i" key={`${name}-${index}`}>
                    {formula && <div className="ct-sym">{formula}</div>}
                    <div className="ct-nm">{name}</div>
                    {result && <div className="ct-st">{result}</div>}
                  </div>
                );
              })}
            </div>
          </section>
        )}
        {rawMaterials.length > 0 && (
          <section className="ct-card">
            <div className="ct-cap"><span className="title-icon"><IconGlyph item={p.sectionIcons?.rawMaterials || { type: 'builtin', key: 'materials' }} size={20} /></span>{t.rawMaterials}</div>
            {/* 成分有比例才显示表格式占比行；无比例的用紧凑标签 */}
            {rawMaterialBars.length > 0 && (
              <div className="ct-tbl">
                {rawMaterialBars.map((item, index) => {
                  const name = typeof item === 'string' ? item : item.name;
                  return <div className="ct-tr" key={`${name}-${index}`}><span>{name}</span><b>{formatPercentage(item.percentage)}</b></div>;
                })}
              </div>
            )}
            {rawMaterialTags.length > 0 && (
              <div className="ct-tags">{rawMaterialTags.map((item, index) => <span key={`${`${typeof item === 'string' ? item : item.name}`}-${index}`}>{typeof item === 'string' ? item : item.name}</span>)}</div>
            )}
          </section>
        )}
      </>
    ),
    environment: () => hasEnvironment && (
      <section className="ct-card">
        <div className="ct-cap"><span className="title-icon"><CloudOutlined /></span>{t.environment}</div>
        {hasCarbonFootprint && (
          <div className="ct-row"><div className="ct-l"><span className="ct-field-icon"><CloudOutlined /></span>{t.carbonFootprint}</div><div className="ct-v">{p.carbonFootprintKgCo2e != null ? `${p.carbonFootprintKgCo2e} kg CO₂e` : '—'}</div></div>
        )}
        {recycledContent.length > 0 && (
          <div className="ct-row"><div className="ct-l"><span className="ct-field-icon"><InboxOutlined /></span>{t.recycled}</div><div className="ct-v">{recycledContent.map((item) => `${typeof item === 'string' ? item : item.name}${item.percentage != null ? ` ${formatPercentage(item.percentage)}` : ''}`).join(' · ')}</div></div>
        )}
        {recycledMetalsText && (
          <div className="ct-row"><div className="ct-l"><span className="ct-field-icon"><InboxOutlined /></span>{t.recycledMetals}</div><div className="ct-v">{recycledMetalsText}</div></div>
        )}
        {methodologyLabel && (
          <div className="ct-row"><div className="ct-l"><span className="ct-field-icon"><ProfileOutlined /></span>{t.carbonMethodology}</div><div className="ct-v">{[methodologyLabel, ...declarationParts].join(' · ')}</div></div>
        )}
      </section>
    ),
    safety: () => (
      <>
        {sectionHasContent(wasteManagement) && (
          <details className="ct-details ct-waste" open>
            <summary><DeleteOutlined /> {t.wasteManagement}</summary>
            <div className="ct-body">
              <SectionContent value={wasteManagement} variant="compact" />
            </div>
          </details>
        )}
        {sectionHasContent(safetyWarnings) && (
          <details className="ct-details ct-warn" open>
            <summary><WarningOutlined /> {t.safetyWarning}</summary>
            <div className="ct-body">
              <SectionContent value={safetyWarnings} variant="compact" ordered />
            </div>
          </details>
        )}
        {/* 碳足迹核算说明与有害物质的环境与健康影响并入「安全与合规」区块，排在安全警告之后 */}
        {sectionHasContent(environmentalImpact) && (
          <details className="ct-details ct-waste" open>
            <summary><DeleteOutlined /> {t.environmentalImpact}</summary>
            <div className="ct-body">
              <SectionContent value={environmentalImpact} variant="compact" />
            </div>
          </details>
        )}
        {sectionHasContent(carbonFootprintNote) && (
          <details className="ct-details ct-waste" open>
            <summary><CloudOutlined /> {t.carbonFootprintNote}</summary>
            <div className="ct-body">
              <SectionContent value={carbonFootprintNote} variant="compact" />
            </div>
          </details>
        )}
        {/* 符合性声明：一个可折叠区块（与其它板块同样的标题栏与正文字号），
            内部依次为认证标签、DOC 文件，再以分割线接声明正文 */}
        {(sectionHasContent(complianceStatement) || certifications.length > 0 || docs.length > 0 || docHref) && (
          <details className="ct-details ct-waste" open>
            <summary><SafetyCertificateOutlined /> {t.compliance}</summary>
            <div className="ct-body">
              {certifications.length > 0 && <div className="ct-tags">{certifications.map((item) => <span key={item}>{item}</span>)}</div>}
              <DocGallery items={docs} language={currentLang} onOpenPdf={onOpenPdf} />
              {sectionHasContent(complianceStatement) && (certifications.length > 0 || docs.length > 0) && <hr className="ct-divider" />}
              <SectionContent value={complianceStatement} variant="compact" />
              {docHref && <a className="ct-btn ct-btn-solid" href={docHref} target="_blank" rel="noreferrer">{t.viewDoc}</a>}
            </div>
          </details>
        )}
      </>
    ),
    reports: () => reports.length > 0 && (
      <details className="ct-details ct-reports" open>
        <summary><FilePdfOutlined /> {t.reports}</summary>
        <div className="ct-body">
          {reports.map((item) => (
            <div className="ct-rep" key={item.id}>
              <div className="ct-rep-main">
                <div className="ct-rep-name">{resolveAttachmentTitle(item, currentLang) || item.originalName || item.reportType || t.testReport}</div>
                <div className="ct-rep-meta">
                  {[item.reportNo, item.validUntil ? `${t.expires} ${item.validUntil}` : t.longTerm, item.fileSize ? `${(item.fileSize / 1024 / 1024).toFixed(2)} MB` : '']
                    .filter(Boolean).join(' · ')}
                  {item.expired && <em> {t.expired}</em>}
                </div>
              </div>
              <div className="ct-rep-actions">
                <button type="button" className="ct-btn" onClick={() => onOpenPdf(item)}><FilePdfOutlined /> {t.viewOnline}</button>
                {item.downloadUrl && <a className="ct-btn ct-btn-solid" href={item.downloadUrl}><DownloadOutlined /> {t.download}</a>}
              </div>
            </div>
          ))}
        </div>
      </details>
    ),
  };

  return (
    <div className="ct">
      <header className="ct-head">
        <div className="ct-m">{headTitle}</div>
        {showProductName && <div className="ct-pn">{productName}</div>}
        {subtitle && <div className="ct-t">{subtitle}</div>}
      </header>

      {normalizeSectionOrder(sectionOrder).map((key) => (
        <React.Fragment key={key}>{sectionRenderers[key]?.()}</React.Fragment>
      ))}

      <div className="ct-foot">{companyName} · {t.footer}<a className="ct-promote-link" href={PROMOTE_URL} target="_blank" rel="noreferrer">{t.promote}</a></div>
    </div>
  );
}
