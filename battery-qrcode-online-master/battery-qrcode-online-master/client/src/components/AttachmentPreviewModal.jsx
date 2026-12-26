import React, { Suspense } from 'react';
import { Modal } from 'antd';

const PdfPreview = React.lazy(() => import('./PdfPreview'));

const isPdf = (item) => /^application\/pdf$/i.test(item?.mimeType || '') || /\.pdf$/i.test(item?.originalName || '');

/**
 * 后台页内查看附件：PDF 走 PdfPreview 弹窗，图片走大图弹窗。
 * 只使用服务端下发的签名预览地址（30 分钟有效），不暴露原始文件地址；
 * 不允许下载的附件没有 downloadUrl，弹窗里也就没有下载入口。
 */
export default function AttachmentPreviewModal({ item, onClose }) {
  if (!item) return null;
  const title = item.displayName || item.originalName || '附件';
  if (!isPdf(item)) {
    return (
      <Modal open title={title} onCancel={onClose} footer={null} centered width="min(960px, 96vw)" destroyOnHidden>
        <img src={item.viewUrl} alt={title} style={{ display: 'block', maxWidth: '100%', maxHeight: '80vh', margin: '0 auto' }} />
      </Modal>
    );
  }
  return (
    <Suspense fallback={null}>
      <PdfPreview
        open
        file={item.viewUrl}
        downloadUrl={item.downloadUrl}
        title={title}
        onClose={onClose}
        text={{ loadError: '预览链接已过期或文件加载失败，请刷新页面后重试' }}
      />
    </Suspense>
  );
}
