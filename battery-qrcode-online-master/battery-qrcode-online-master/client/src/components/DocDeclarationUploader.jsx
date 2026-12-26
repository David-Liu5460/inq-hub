import React, { forwardRef, useImperativeHandle, useState } from 'react';
import { Button, Image, Modal, Tag, Upload, message } from 'antd';
import { DeleteOutlined, EyeOutlined, FileImageOutlined, FilePdfOutlined, InboxOutlined } from '@ant-design/icons';
import api from '../api';
import AttachmentPreviewModal from './AttachmentPreviewModal';
import { DOC_REPORT_TYPE, MAX_DOC_ATTACHMENTS } from '../../../shared/productOptions.js';

// 符合性声明（DOC）：产品表单里的单独上传入口，接受图片或 PDF，公开页在「合规声明」里平铺展示。
const MAX_FILE_BYTES = 30 * 1024 * 1024;
const ACCEPT = '.pdf,application/pdf,image/png,image/jpeg,image/webp';
const isPdf = (item) => /^application\/pdf$/i.test(item?.mimeType || '') || /\.pdf$/i.test(item?.originalName || '');

const uploadDoc = (productId, file) => {
  const body = new FormData();
  body.append('file', file);
  body.append('reportType', DOC_REPORT_TYPE);
  return api.post(`/products/${productId}/attachments`, body);
};

const DocDeclarationUploader = forwardRef(function DocDeclarationUploader({ productId, items = [], editable, onChange }, ref) {
  const [pending, setPending] = useState([]);
  const [uploading, setUploading] = useState(0);
  // 页内查看：弹窗预览，不新开窗口暴露文件地址
  const [previewItem, setPreviewItem] = useState(null);
  const used = items.length + pending.length;
  const remaining = Math.max(0, MAX_DOC_ATTACHMENTS - used);

  // 新建产品时先暂存，保存产品后由 AttachmentManager 统一触发上传
  useImperativeHandle(ref, () => ({
    uploadPending: async (pid) => {
      let count = 0;
      for (const file of pending) { await uploadDoc(pid, file); count += 1; }
      setPending([]);
      return count;
    },
  }), [pending]);

  const uploadNow = async (file) => {
    setUploading((count) => count + 1);
    try {
      await uploadDoc(productId, file);
      message.success(`${file.name} 已上传`);
    } catch {
      message.error(`${file.name} 上传失败，请重试`);
    } finally {
      setUploading((count) => count - 1);
      onChange?.();
    }
  };

  const beforeUpload = (file) => {
    const picture = /^image\/(png|jpe?g|webp)$/.test(file.type) || /\.(png|jpe?g|webp)$/i.test(file.name);
    const pdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    if (!picture && !pdf) { message.error('符合性声明只支持 PDF 或 PNG / JPG / WEBP 图片'); return Upload.LIST_IGNORE; }
    if (file.size > MAX_FILE_BYTES) { message.error('单个文件不能超过 30MB'); return Upload.LIST_IGNORE; }
    if (!remaining) { message.error(`最多可上传 ${MAX_DOC_ATTACHMENTS} 份符合性声明文件`); return Upload.LIST_IGNORE; }
    if (!productId) { setPending((current) => [...current, file]); return false; }
    uploadNow(file);
    return false;
  };

  const remove = (item) => {
    Modal.confirm({
      title: '把这份符合性声明文件移入回收站？',
      content: '公开追溯页将不再展示此文件。文件会移入回收站，可在附件区右上角「已删除（回收站）」中恢复。',
      okText: '移入回收站',
      okButtonProps: { danger: true },
      onOk: async () => {
        await api.delete(`/products/${productId}/attachments/${item.id}`);
        message.success('已移入回收站，可在附件区右上角「已删除（回收站）」中恢复');
        onChange?.();
      },
    });
  };

  return (
    <section className="doc-uploader">
      <div className="doc-uploader-head">
        <div>
          <b>符合性声明（DOC）</b>
          <span className="muted">单独上传 DOC 文件的图片或 PDF；公开页在「合规声明」里平铺展示，点击可查看大图或在线预览 PDF。</span>
        </div>
        <Tag color={remaining ? 'green' : 'orange'}>{used} / {MAX_DOC_ATTACHMENTS}</Tag>
      </div>
      {(items.length > 0 || pending.length > 0) && (
        <div className="doc-thumb-grid">
          {items.map((item) => (
            <div className="doc-thumb" key={item.id}>
              {isPdf(item) ? (
                <button type="button" className="doc-thumb-pdf" onClick={() => setPreviewItem(item)} title="在线预览"><FilePdfOutlined /><span>PDF</span></button>
              ) : (
                <Image src={item.viewUrl} alt={item.displayName || item.originalName} width={112} height={140} style={{ objectFit: 'cover' }} />
              )}
              <div className="doc-thumb-name" title={item.originalName}>{item.originalName}</div>
              <div className="doc-thumb-actions">
                <Button type="link" size="small" icon={<EyeOutlined />} onClick={() => setPreviewItem(item)}>查看</Button>
                {editable && <Button type="text" size="small" danger icon={<DeleteOutlined />} onClick={() => remove(item)} />}
              </div>
            </div>
          ))}
          {pending.map((file, index) => (
            <div className="doc-thumb is-pending" key={`${file.name}-${index}`}>
              <div className="doc-thumb-pdf">{/\.pdf$/i.test(file.name) ? <FilePdfOutlined /> : <FileImageOutlined />}</div>
              <div className="doc-thumb-name" title={file.name}>{file.name}</div>
              <div className="doc-thumb-actions"><Button type="text" size="small" onClick={() => setPending((current) => current.filter((_, i) => i !== index))}>移除</Button></div>
            </div>
          ))}
        </div>
      )}
      {editable && remaining > 0 && (
        <Upload.Dragger multiple beforeUpload={beforeUpload} showUploadList={false} accept={ACCEPT} disabled={uploading > 0}>
          <p className="ant-upload-drag-icon"><InboxOutlined /></p>
          <p className="ant-upload-text">{uploading ? '正在上传…' : '上传符合性声明（图片或 PDF）'}</p>
          <p className="ant-upload-hint">{uploading ? '请稍候' : `支持 PNG / JPG / WEBP 图片和 PDF，可多选，单个不超过 30MB；还可上传 ${remaining} 份${productId ? '' : '，保存产品时自动上传'}`}</p>
        </Upload.Dragger>
      )}
      {!productId && editable && <p className="form-hint">新建产品时选择的 DOC 文件会在保存产品后自动上传。</p>}
      <AttachmentPreviewModal item={previewItem} onClose={() => setPreviewItem(null)} />
    </section>
  );
});

export default DocDeclarationUploader;
