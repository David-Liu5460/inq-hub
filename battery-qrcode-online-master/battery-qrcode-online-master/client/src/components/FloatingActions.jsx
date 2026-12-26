import React from 'react';
import LanguageDropdown, { LanguageTrigger } from './LanguageDropdown';
import { MessageOutlined, VerticalAlignTopOutlined } from '@ant-design/icons';

/** 推广落地页：公开页页脚「我要制作」入口 */
export const PROMOTE_URL = 'https://battery.inmark-tech.com/';

/** 工信部 ICP 备案信息：所有对外页面底部共用，备案号按法规固定中文展示，不随语言切换。 */
export const ICP_FILING = { number: '粤ICP备2026179364号', url: 'https://beian.miit.gov.cn/' };

export function IcpFiling({ className = '' }) {
  return <a className={`icp-filing${className ? ` ${className}` : ''}`} href={ICP_FILING.url} target="_blank" rel="noreferrer">{ICP_FILING.number}</a>;
}

export function FloatingLanguage({ language, languageOptions, onLanguageChange, label, loading = false }) {
  const current = languageOptions?.find((item) => item.code === language);
  return <div className="floating-language-bar">
    <LanguageDropdown value={language} onChange={onLanguageChange} options={languageOptions} label={label} placement="bottomRight">
      <button type="button" className="floating-language-button" aria-label={label} aria-busy={loading} title={label}>
        <LanguageTrigger flag={current?.flag} code={language} nativeName={current?.nativeName} loading={loading} />
      </button>
    </LanguageDropdown>
  </div>;
}

export function FloatingQuickActions({ onConsult, labels }) {
  return <div className="floating-quick-actions">
    <button type="button" className="floating-quick-action" aria-label={labels.backToTop} title={labels.backToTop} onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}><VerticalAlignTopOutlined /></button>
    <button type="button" className="floating-quick-action primary" aria-label={labels.consult} title={labels.consult} onClick={onConsult}><MessageOutlined /></button>
  </div>;
}

/**
 * 公开页统一悬浮工具栏：
 * - 语言切换固定在右上角（带国旗图标），下拉展开时避免被右侧内容遮挡；
 * - 返回顶部 / 咨询保留在右下角。
 * 预览模式由 PublicTrace 拆开渲染，两组按钮分别在预览内容内 sticky 定位。
 */
export default function FloatingActions({ language, languageOptions, onLanguageChange, onConsult, labels, languageLoading = false }) {
  return <>
    <FloatingLanguage language={language} languageOptions={languageOptions} onLanguageChange={onLanguageChange} label={labels.language} loading={languageLoading} />
    <FloatingQuickActions onConsult={onConsult} labels={labels} />
  </>;
}
