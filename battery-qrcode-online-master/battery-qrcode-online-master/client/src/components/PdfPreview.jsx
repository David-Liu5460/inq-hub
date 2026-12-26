import React, { useEffect, useRef, useState } from 'react';
import { Alert, Button, Modal, Spin } from 'antd';
import { CloseOutlined, DownloadOutlined, MinusOutlined, PlusOutlined, ShareAltOutlined } from '@ant-design/icons';
import { Document, Page, pdfjs } from 'react-pdf';
import 'react-pdf/dist/Page/TextLayer.css';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import { usePreviewPortalContainer } from './PreviewPortalContext';
import AttachmentShareModal from './AttachmentShareModal';

// PDF 渲染 worker：本地开发和同源部署时，资源地址就是同源的，直接用。
// 线上资源走 CDN 时它是跨域地址，浏览器不允许直接建跨域 worker（组件库会改用 blob: 地址，被 CSP 拦截），
// 这时改用同源的 /pdf.worker.min.mjs（构建时由 scripts/prepare-public.js 放进前端发布目录）。
// 这个文件还没发布时（单独更新了后端、还没发前端），退回资源地址，行为与之前一致。
const workerAsset = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url);
pdfjs.GlobalWorkerOptions.workerSrc = workerAsset.toString();
const SAME_ORIGIN_WORKER = '/pdf.worker.min.mjs';
const needsSameOriginWorker = () => workerAsset.origin !== window.location.origin;
// 单页应用对未知路径也会返回 index.html（200），所以要看响应类型是不是脚本，不能只看状态码
const sameOriginWorkerAvailable = async () => {
  try {
    const response = await fetch(SAME_ORIGIN_WORKER, { method: 'HEAD' });
    return (response.headers.get('content-type') || '').includes('javascript');
  } catch {
    return false;
  }
};

// 窄屏（手机）用全屏预览，桌面端保留居中弹窗
const NARROW_MAX = 768;
const isNarrowView = (view = window) => (view?.innerWidth || 1024) <= NARROW_MAX;
// 窄屏按视口宽度铺满（留出 24px 边距，避免出现横向滚动条），桌面端限制最大宽度；整页展示时可用宽度更大，上限放宽
const pageWidth = (view = window, narrow = false, fullscreen = false) => (narrow
  ? Math.max(240, (view?.innerWidth || 360) - 24)
  : Math.min(fullscreen ? 1000 : 820, Math.max(260, view.innerWidth - (fullscreen ? 80 : 110))));
// 页面占位高度比例：未取到真实页面尺寸前按 A4 估算
const DEFAULT_RATIO = 1.414;

let resolveWorkerSrc = null;
/** 确认同源 worker 文件已发布后再加载文档（只检查一次；资源同源时不需要检查）。 */
const ensureWorkerSrc = () => {
  if (!needsSameOriginWorker()) return Promise.resolve();
  resolveWorkerSrc ||= sameOriginWorkerAvailable().then((ok) => {
    pdfjs.GlobalWorkerOptions.workerSrc = ok ? SAME_ORIGIN_WORKER : workerAsset.toString();
  });
  return resolveWorkerSrc;
};

/**
 * @param {object} props
 * @param {object|null} props.shareTarget `{ productId, item }`：传入后支持「单独分享」——入口默认隐藏，
 *   连点标题三下才出现分享按钮（公开页访客看不到；企业成员需要链接时自己调出来）
 * @param {React.ReactNode} props.footNote 页脚：显示在文档末尾（分享页用，与公开页页脚一致）
 * @param {boolean} props.fullscreen 整页展示（附件分享页用）：不套弹窗，组件直接铺满浏览器窗口
 */
export default function PdfPreview({ open, file, downloadUrl, title, onClose, text = {}, shareTarget = null, footNote = null, fullscreen = false }) {
  // 手机预览时挂载到 iframe 文档内，避免弹窗出现在手机框外
  const portalContainer = usePreviewPortalContainer();
  const view = portalContainer ? portalContainer.ownerDocument.defaultView : window;
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [scale, setScale] = useState(1);
  const [ratio, setRatio] = useState(DEFAULT_RATIO);
  const [narrow, setNarrow] = useState(() => isNarrowView(view));
  const [width, setWidth] = useState(() => pageWidth(view, isNarrowView(view), fullscreen));
  const [rendered, setRendered] = useState(() => new Set([1]));
  const scrollRef = useRef(null);
  const pageRefs = useRef(new Map());
  const frameRef = useRef(0);
  // 单独分享：连点标题三下解锁，每换一个文件重新隐藏
  const [shareUnlocked, setShareUnlocked] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const titleClicks = useRef({ count: 0, at: 0 });
  // worker 地址确认好之前不加载文档（资源同源时立即可用）
  const [workerReady, setWorkerReady] = useState(() => !needsSameOriginWorker());
  useEffect(() => {
    if (workerReady) return undefined;
    let cancelled = false;
    ensureWorkerSrc().then(() => { if (!cancelled) setWorkerReady(true); });
    return () => { cancelled = true; };
  }, [workerReady]);

  useEffect(() => {
    const resize = () => {
      const next = isNarrowView(view);
      setNarrow(next);
      setWidth(pageWidth(view, next, fullscreen));
    };
    resize();
    view.addEventListener('resize', resize);
    return () => view.removeEventListener('resize', resize);
  }, [view, fullscreen]);
  useEffect(() => {
    if (!open) return;
    setCurrentPage(1); setScale(1); setNumPages(0); setRatio(DEFAULT_RATIO); setRendered(new Set([1]));
    setShareUnlocked(false); setShareOpen(false);
    scrollRef.current?.scrollTo?.(0, 0);
  }, [open, file]);

  // 连点标题：1.5 秒内点到第三下才解锁，避免误触；没传 shareTarget 的场景不响应
  const onTitleClick = () => {
    if (!shareTarget) return;
    const now = Date.now();
    const state = titleClicks.current;
    if (now - state.at > 1500) state.count = 0;
    state.count += 1;
    state.at = now;
    if (state.count >= 3) { state.count = 0; setShareUnlocked(true); }
  };
  const openShare = () => setShareOpen(true);

  // 只渲染滚动到附近的页，避免大文件一次性渲染全部页
  useEffect(() => {
    const root = scrollRef.current;
    if (!root || !numPages) return undefined;
    const observer = new IntersectionObserver((entries) => {
      setRendered((current) => {
        const next = new Set(current);
        let changed = false;
        entries.forEach((entry) => {
          const page = Number(entry.target.dataset.page);
          if (entry.isIntersecting && !next.has(page)) { next.add(page); changed = true; }
        });
        return changed ? next : current;
      });
    }, { root, rootMargin: '120% 0px' });
    pageRefs.current.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [numPages, width, scale]);

  // 上下滚动直接翻页：当前页取视口中部所在的页
  const handleScroll = () => {
    if (frameRef.current) return;
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = 0;
      const root = scrollRef.current;
      if (!root) return;
      const middle = root.getBoundingClientRect().top + root.clientHeight / 2;
      let page = 1;
      pageRefs.current.forEach((element, number) => {
        if (element.getBoundingClientRect().top <= middle) page = number;
      });
      setCurrentPage((current) => (current === page ? current : page));
    });
  };
  useEffect(() => () => { if (frameRef.current) cancelAnimationFrame(frameRef.current); }, []);

  const pages = Array.from({ length: numPages }, (_, index) => index + 1);

  // 工具条 + 文档 + 页脚：弹窗和整页两种展示共用同一份内容
  const content = (
    <>
      <div className="pdf-preview-toolbar">
        <div className="pdf-preview-group">
          <span className="pdf-preview-counter">{currentPage} / {numPages || '—'}</span>
          <span className="muted">上下滚动翻页</span>
        </div>
        <div className="pdf-preview-group">
          <Button size="small" icon={<MinusOutlined />} aria-label="缩小" disabled={scale <= 0.6} onClick={() => setScale((value) => Math.max(0.6, value - 0.2))} />
          <span className="pdf-preview-counter">{Math.round(scale * 100)}%</span>
          <Button size="small" icon={<PlusOutlined />} aria-label="放大" disabled={scale >= 2} onClick={() => setScale((value) => Math.min(2, value + 0.2))} />
        </div>
        <div className="pdf-preview-group">
          {shareTarget && shareUnlocked && <Button size="small" icon={<ShareAltOutlined />} onClick={openShare}>分享</Button>}
          {/* 仅在允许下载时提供下载入口，禁止下载的附件不回退到预览地址 */}
          {downloadUrl ? <Button size="small" type="primary" icon={<DownloadOutlined />} href={downloadUrl}>{text.download || '下载'}</Button>
            : <span className="muted">{text.previewOnly || '仅在线预览，不提供下载'}</span>}
        </div>
      </div>
      {!workerReady
        ? <div className="pdf-preview-document"><div className="pdf-preview-loading"><Spin size="large" /></div></div>
        : <div className="pdf-preview-document" ref={scrollRef} onScroll={handleScroll}>
        <Document
          file={file}
          loading={<div className="pdf-preview-loading"><Spin size="large" /></div>}
          error={<Alert type="error" showIcon message={text.loadError || 'PDF 加载失败，请下载后查看'} />}
          onLoadSuccess={(pdf) => {
            setNumPages(pdf.numPages);
            setRendered(new Set([1]));
            pdf.getPage(1).then((page) => {
              const viewport = page.getViewport({ scale: 1 });
              if (viewport.width) setRatio(viewport.height / viewport.width);
            }).catch(() => { /* 取不到尺寸时按默认比例占位 */ });
          }}
        >
          {pages.map((page) => (
            <div
              key={page}
              className="pdf-preview-page"
              data-page={page}
              ref={(element) => {
                if (element) pageRefs.current.set(page, element);
                else pageRefs.current.delete(page);
              }}
              style={{ minHeight: Math.round(width * scale * ratio) }}
            >
              {rendered.has(page) && <Page pageNumber={page} width={width} scale={scale} />}
            </div>
          ))}
        </Document>
      </div>}
      {footNote && <div className="pdf-preview-foot">{footNote}</div>}
      {shareTarget && shareOpen && (
        // 公开页上的分享：不需要登录，凭据是这家企业的分享密码（管理后台的分享设置不需要密码）
        <AttachmentShareModal item={shareTarget.item} productId={shareTarget.productId} publicPage onChange={() => {}} onClose={() => setShareOpen(false)} />
      )}
    </>
  );

  // 整页展示：标题栏 + 工具条 + 文档区（占满剩余高度，内部滚动）+ 页脚
  if (fullscreen) {
    return (
      <div className="pdf-preview-fullscreen">
        <div className="pdf-preview-fullscreen-head">
          <span className="pdf-preview-title" onClick={onTitleClick}>{title}</span>
          {onClose && <Button type="text" icon={<CloseOutlined />} aria-label="关闭" onClick={onClose} />}
        </div>
        {content}
      </div>
    );
  }

  return (
    <Modal
      className="pdf-preview-modal"
      rootClassName="pdf-preview-modal-root"
      title={shareTarget ? <span className="pdf-preview-title" onClick={onTitleClick}>{title}</span> : title}
      open={open}
      onCancel={onClose}
      footer={null}
      width={narrow ? '100%' : 'min(960px, 96vw)'}
      getContainer={portalContainer || 'body'}
      styles={{ body: { maxHeight: narrow ? 'none' : '82vh', overflow: narrow ? 'hidden' : 'auto' } }}
    >
      {content}
    </Modal>
  );
}
