import React, { Suspense, useEffect, useState } from 'react';
import { Alert, Button, Result, Spin } from 'antd';
import { DownloadOutlined } from '@ant-design/icons';
import { useNavigate, useParams } from 'react-router-dom';
import api from '../api';
import { PROMOTE_URL } from '../components/FloatingActions';
import { getTraceDictionary } from '../i18n/publicTrace';

const PdfPreview = React.lazy(() => import('../components/PdfPreview'));

const isPdf = (item) => /^application\/pdf$/i.test(item?.mimeType || '') || /\.pdf$/i.test(item?.originalName || '');

/**
 * 附件分享链接页（/share/:token）：访客打开单独分享的链接，在这里在线预览（PDF 整页铺满窗口，图片是文件名 + 大图）。
 * 只使用服务端下发的同源代理地址，不暴露原始文件地址；不允许下载的附件没有下载入口。
 */
export default function AttachmentSharePage() {
  const { token } = useParams();
  const navigate = useNavigate();
  const [state, setState] = useState({ status: 'loading', item: null });

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading', item: null });
    api.get(`/public/share/${encodeURIComponent(token)}`, { silent: true })
      .then((item) => { if (!cancelled) setState({ status: 'ready', item }); })
      .catch((error) => { if (!cancelled) setState({ status: 'error', message: error.friendlyMessage || '分享的文件不存在或已取消分享' }); });
    return () => { cancelled = true; };
  }, [token]);

  if (state.status === 'loading') return <div className="page-loading"><Spin size="large" /></div>;
  if (state.status === 'error') {
    return (
      <Result
        status="404"
        title="无法打开这个分享"
        subTitle={state.message}
        extra={<Button type="primary" onClick={() => navigate('/')}>返回首页</Button>}
      />
    );
  }
  const item = state.item;
  const title = item.displayName || item.originalName || '附件';
  // 页脚与公开页一致：企业名称 · 平台说明 · 「我要制作」推广入口
  const t = getTraceDictionary('zh');
  const footNote = <>{item.companyName ? `${item.companyName} · ` : ''}{t.footer}<a className="ct-promote-link" href={PROMOTE_URL} target="_blank" rel="noreferrer">{t.promote}</a></>;
  if (!isPdf(item)) {
    return (
      <div className="share-image-page">
        <div className="share-image-head">
          <span className="share-image-title">{title}</span>
          {item.downloadUrl && <Button icon={<DownloadOutlined />} href={item.downloadUrl}>下载</Button>}
        </div>
        <img src={item.viewUrl} alt={title} />
        <div className="share-image-foot">{footNote}</div>
      </div>
    );
  }
  return (
    <Suspense fallback={null}>
      <PdfPreview
        open
        file={item.viewUrl}
        downloadUrl={item.downloadUrl}
        title={title}
        footNote={footNote}
        fullscreen
        onClose={() => (window.history.length > 1 ? navigate(-1) : navigate('/'))}
        text={{ loadError: '文件加载失败，请刷新页面重试' }}
      />
    </Suspense>
  );
}
