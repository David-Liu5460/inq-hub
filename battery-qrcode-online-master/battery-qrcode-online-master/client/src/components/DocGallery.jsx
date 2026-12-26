import React from 'react';
import { Image } from 'antd';
import { FilePdfOutlined } from '@ant-design/icons';
import { resolveAttachmentTitle } from '../../../shared/productOptions.js';

const isImage = (item) => /^image\//.test(item?.mimeType || '');

/**
 * 符合性声明（DOC）文件平铺展示：图片点击放大预览（多张可左右切换），PDF 点击打开在线预览。
 */
export default function DocGallery({ items = [], title, language = 'zh', onOpenPdf }) {
  if (!items.length) return null;
  return (
    <div className="doc-gallery-wrap">
      {title && <h3 className="subsection-heading">{title}</h3>}
      <div className="doc-gallery">
        <Image.PreviewGroup>
          {items.map((item) => {
            const name = resolveAttachmentTitle(item, language) || item.originalName || 'DOC';
            return (
              <figure className={`doc-card${isImage(item) ? '' : ' doc-card-pdf'}`} key={item.id}>
                {isImage(item) ? (
                  <Image src={item.viewUrl} alt={name} loading="lazy" />
                ) : (
                  <button type="button" className="doc-card-pdf-btn" onClick={() => onOpenPdf?.(item)} aria-label={name}>
                    <FilePdfOutlined />
                    <span>PDF</span>
                  </button>
                )}
                <figcaption title={name}>{name}</figcaption>
              </figure>
            );
          })}
        </Image.PreviewGroup>
      </div>
    </div>
  );
}
