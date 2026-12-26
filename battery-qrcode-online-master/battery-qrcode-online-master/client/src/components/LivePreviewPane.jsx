import React from 'react';
import { CloseOutlined } from '@ant-design/icons';
import { MobilePreview } from './ProductPreviewModal';
import { LANGUAGE_OPTIONS } from '../../../shared/languages.js';

/**
 * 产品编辑抽屉右侧的实时预览：按手机版式渲染公开页，随左侧表单内容变化，语言跟随表单的「内容语言」。
 * 电脑版式仍通过「预览发布效果」在大窗口查看。
 * data：与「预览发布效果」同一份数据结构（公开页服务端数据 + 表单值覆盖）。
 * syncStatus：表单的保存状态，保留以兼容调用方。
 * notice：翻译 / 发布状态提示（后台翻译进行中或已完成、已发布产品有未发布修改），{ text, warn }。
 */
export default function LivePreviewPane({ data, lang, syncStatus = 'idle', notice, onClose }) {
  const languageLabel = LANGUAGE_OPTIONS.find((item) => item.code === lang)?.label || '中文';
  return (
    <aside className="live-preview-pane">
      <div className="live-preview-head">
        <div className="product-cell">
          <b>实时预览</b>
          <span>手机版式 · 跟随表单语言：{languageLabel}</span>
        </div>
        <button type="button" className="live-preview-close" aria-label="关闭实时预览" onClick={onClose}><CloseOutlined /></button>
      </div>
      <p className="live-preview-note">
        附件显示的是已保存的内容：新上传的附件会在点击「保存产品」后出现在这里。
      </p>
      {notice && <p className={`preview-notice${notice.warn ? ' is-warn' : ''}`} role="status">{notice.text}</p>}
      <div className="live-preview-stage">
        {data
          ? <div className="live-preview-device"><MobilePreview data={data} lang={lang} /></div>
          : <div className="live-preview-empty">正在准备预览…</div>}
      </div>
    </aside>
  );
}
