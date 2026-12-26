import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button, Drawer, Modal, Segmented, Space, Switch, message } from 'antd';
import { DesktopOutlined, DownOutlined, GlobalOutlined, LeftOutlined, MobileOutlined, RightOutlined, SaveOutlined, ToolOutlined } from '@ant-design/icons';
import { StyleProvider } from '@ant-design/cssinjs';
import { createPortal } from 'react-dom';
import PublicTrace from '../pages/PublicTrace';
import LanguageDropdown from './LanguageDropdown';
import { PreviewPortalContext } from './PreviewPortalContext';
import api from '../api';
import { can, useApp } from '../store';
import { LANGUAGE_OPTIONS } from '../../../shared/languages.js';
import { PLAIN_ACCENTS, PLAIN_STYLES, TRACE_THEMES, normalizeTheme, normalizeThemeConfig } from '../../../shared/traceThemes.js';
import SelectMenu from './SelectMenu';

/**
 * 手机预览：在 iframe 里按真实手机视口渲染公开页。
 * iframe 文档在组件存活期间不变，数据刷新只重渲染内部组件，因此滚动位置可以保留：
 * 持续记录文档的滚动位置，数据或语言变化、子组件完成渲染后（layout 阶段，先于绘制）再恢复回去。
 */
export function MobilePreview({ data, lang, onLangChange }) {
  const [frame, setFrame] = useState(null);
  const lastScrollTop = useRef(0);

  const initializeFrame = (event) => {
    const doc = event.currentTarget.contentDocument;
    if (!doc?.body || !doc?.head) return;
    doc.head.querySelectorAll('[data-preview-style]').forEach((node) => node.remove());
    document.head.querySelectorAll('style, link[rel="stylesheet"]').forEach((node) => {
      const clone = node.cloneNode(true);
      clone.setAttribute('data-preview-style', '');
      doc.head.appendChild(clone);
    });
    doc.addEventListener('scroll', () => { lastScrollTop.current = doc.scrollingElement?.scrollTop || 0; }, { capture: true, passive: true });
    setFrame({ body: doc.body, head: doc.head });
  };

  useLayoutEffect(() => {
    const scrolling = frame?.head?.ownerDocument?.scrollingElement;
    if (scrolling) scrolling.scrollTop = lastScrollTop.current;
  }, [data, lang, frame]);

  return <>
    <iframe
      className="product-preview-frame"
      title="手机预览"
      srcDoc={'<!doctype html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body></body></html>'}
      onLoad={initializeFrame}
    />
    {frame && createPortal(
      <StyleProvider container={frame.head}>
        <PreviewPortalContext.Provider value={frame.body}>
          <PublicTrace previewData={data} previewLang={lang} onPreviewLangChange={onLangChange} />
        </PreviewPortalContext.Provider>
      </StyleProvider>,
      frame.body,
    )}
  </>;
}

function PreviewLanguage({ value, onChange }) {
  return <LanguageDropdown value={value} onChange={onChange} options={LANGUAGE_OPTIONS} label={value === 'zh' ? '选择语言' : 'Change language'} placement="bottomRight">
    <button type="button" className="product-preview-language" aria-label="Language"><GlobalOutlined /><span>{LANGUAGE_OPTIONS.find((item) => item.code === value)?.nativeName || value.toUpperCase()}</span><DownOutlined /></button>
  </LanguageDropdown>;
}

export default function ProductPreviewModal({ data, notice, title = '发布效果预览（不会保存或发布）', onClose, onPrevious, onNext, previousDisabled = false, nextDisabled = false, navigationLoading = 0 }) {
  const { company, setCompany } = useApp();
  const [device, setDevice] = useState('desktop');
  const [toolOpen, setToolOpen] = useState(true);
  const toolBtnRef = useRef(null);
  const toolPanelRef = useRef(null);
  const [lang, setLang] = useState(() => {
    try { return localStorage.getItem('bp_trace_language') || 'zh'; } catch { return 'zh'; }
  });
  // 风格可在此临时切换对比，正式生效需在企业资料中保存
  const [theme, setTheme] = useState(() => normalizeTheme(data?.company?.theme));
  const [themeConfig, setThemeConfig] = useState(() => normalizeThemeConfig(data?.company?.themeConfig));
  // 水印仅用于预览对比：默认跟随企业已保存配置，可临时开关查看效果
  const [watermarkEnabled, setWatermarkEnabled] = useState(Boolean(data?.company?.watermarkEnabled));
  const previewWasOpen = useRef(false);
  useEffect(() => {
    if (!data) { previewWasOpen.current = false; return; }
    if (!previewWasOpen.current) setDevice('desktop');
    previewWasOpen.current = true;
    setToolOpen(true);
    setTheme(normalizeTheme(data.company?.theme));
    setThemeConfig(normalizeThemeConfig(data.company?.themeConfig));
    setWatermarkEnabled(Boolean(data.company?.watermarkEnabled));
  }, [data]);
  // 工具浮窗改为锚定在抽屉标题栏内，点击面板外或按 ESC 收起
  useEffect(() => {
    if (!toolOpen) return undefined;
    const onPointerDown = (event) => {
      if (toolPanelRef.current?.contains(event.target) || toolBtnRef.current?.contains(event.target)) return;
      // 面板内的下拉列表挂在 body 上（portal），点选项时不能收起浮窗，否则选择会被中断
      if (event.target.closest?.('.ant-popover, .ant-select-dropdown, .ant-dropdown, .ant-picker-dropdown')) return;
      setToolOpen(false);
    };
    const onKeyDown = (event) => { if (event.key === 'Escape') setToolOpen(false); };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [toolOpen]);
  const previewData = useMemo(
    () => (data ? { ...data, company: { ...data.company, theme, themeConfig, watermarkEnabled } } : data),
    [data, theme, themeConfig, watermarkEnabled],
  );

  // 当前选择是否与企业已保存的风格不同（紧凑主题的配色/版式仅在紧凑主题下生效）
  const savedTheme = normalizeTheme(company?.theme);
  const savedThemeConfig = normalizeThemeConfig(company?.themeConfig);
  const themeChanged = theme !== savedTheme
    || (theme === 'plain' && (themeConfig.accent !== savedThemeConfig.accent || themeConfig.style !== savedThemeConfig.style));
  const canSaveTheme = can(company, 'profile') && Boolean(company?.id);
  const saveTheme = () => {
    setToolOpen(false);
    Modal.confirm({
      title: '保存为企业默认风格？',
      content: '保存后本企业全部产品的公开追溯页都会使用该风格，无需再进入企业资料修改。',
      okText: '保存风格',
      onOk: async () => {
        const result = await api.put(`/companies/${company.id}/theme`, { theme, themeConfig });
        setCompany({ ...company, theme: result.theme || theme, themeConfig: result.themeConfig || themeConfig });
        message.success('企业默认风格已保存，公开档案即刻生效');
      },
    });
  };

  // 顶部只留标题与工具入口，其余切换项收进右侧悬浮工具面板，避免标题栏越加越挤
  // 浮层层级统一交给 antd 按父容器累加（Drawer → Popover → 下拉面板），不再硬编码数值
  const tools = (
    <div className="preview-tool-panel">
      <div className="preview-tool-row">
        <span className="preview-tool-label">语言</span>
        <PreviewLanguage value={lang} onChange={setLang} />
      </div>
      <div className="preview-tool-row">
        <span className="preview-tool-label">风格</span>
        <SelectMenu
          value={theme}
          onChange={setTheme}
          options={TRACE_THEMES.map((item) => ({ value: item.key, label: item.label, description: item.description }))}
          ariaLabel="公开档案风格"
        />
      </div>
      {theme === 'plain' && <>
        <div className="preview-tool-row">
          <span className="preview-tool-label">配色</span>
          <SelectMenu
            value={themeConfig.accent}
            onChange={(accent) => setThemeConfig((value) => ({ ...value, accent }))}
            options={PLAIN_ACCENTS.map((item) => ({ value: item.key, label: `配色 · ${item.label}` }))}
            ariaLabel="紧凑主题配色"
          />
        </div>
        <div className="preview-tool-row">
          <span className="preview-tool-label">版式</span>
          <SelectMenu
            value={themeConfig.style}
            onChange={(style) => setThemeConfig((value) => ({ ...value, style }))}
            options={PLAIN_STYLES.map((item) => ({ value: item.key, label: `版式 · ${item.label}`, description: item.description }))}
            ariaLabel="紧凑主题版式"
          />
        </div>
      </>}
      <div className="preview-tool-row">
        <span className="preview-tool-label">水印</span>
        <Switch checked={watermarkEnabled} onChange={setWatermarkEnabled} />
      </div>
      {watermarkEnabled && <p className="preview-tool-note">水印内容：{previewData?.company?.watermarkText || '未设置（默认取企业名称）'}</p>}
      <div className="preview-tool-row">
        <span className="preview-tool-label">设备</span>
        <Segmented
          value={device}
          onChange={setDevice}
          options={[
            { value: 'desktop', label: '电脑预览', icon: <DesktopOutlined /> },
            { value: 'mobile', label: '手机预览', icon: <MobileOutlined /> },
          ]}
        />
      </div>
      {canSaveTheme && (
        <Button block type="primary" icon={<SaveOutlined />} disabled={!themeChanged} onClick={saveTheme}>
          {themeChanged ? '保存为企业风格' : '已是企业风格'}
        </Button>
      )}
    </div>
  );

  return <Drawer
    className="product-preview-drawer"
    title={<div className="product-preview-heading">
      <span>{title}{data?.product?.model ? ` · ${data.product.model}` : ''}</span>
    </div>}
    extra={<>
      {(onPrevious || onNext) && <Space size={4}>
        <Button icon={<LeftOutlined />} disabled={previousDisabled} loading={navigationLoading === -1} onClick={onPrevious}>上一个</Button>
        <Button icon={<RightOutlined />} disabled={nextDisabled} loading={navigationLoading === 1} onClick={onNext}>下一个</Button>
      </Space>}
      <Button
        ref={toolBtnRef}
        className="product-preview-tool-btn"
        type="text"
        shape="circle"
        icon={<ToolOutlined />}
        aria-label="预览工具"
        aria-expanded={toolOpen}
        onClick={() => setToolOpen((value) => !value)}
      />
      {toolOpen && <div ref={toolPanelRef} className="preview-tool-float">{tools}</div>}
    </>}
    open={Boolean(data)}
    onClose={() => { setToolOpen(false); onClose(); }}
    width={device === 'desktop' ? 'min(1280px, 92vw)' : 'min(680px, 100vw)'}
    styles={{ body: { overflowY: 'auto', padding: 0 } }}
    destroyOnHidden
  >
    {notice && <div className={`preview-notice preview-notice-bar${notice.warn ? ' is-warn' : ''}`} role="status">{notice.text}</div>}
    {previewData && (device === 'mobile'
      ? <div className="product-preview-stage mobile"><div className="product-preview-device"><MobilePreview data={previewData} lang={lang} onLangChange={setLang} /></div></div>
      : <PublicTrace previewData={previewData} previewLang={lang} onPreviewLangChange={setLang} />)}
  </Drawer>;
}
