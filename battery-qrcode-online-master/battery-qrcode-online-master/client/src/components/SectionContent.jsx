import React, { useEffect, useRef } from 'react';
import { Carousel } from 'antd';
import DOMPurify from 'dompurify';
import { pickSectionDisplay } from '../../../shared/sectionContent.js';
import { syncListMarkerSize } from '../utils/listMarkers.js';
import IconGlyph from './IconGlyph';
import { findIcon } from './iconLibrary';

const SANITIZE = {
  ALLOWED_TAGS: ['p', 'br', 'h2', 'h3', 'h4', 'strong', 'b', 'em', 'i', 'u', 's', 'ul', 'ol', 'li', 'a', 'span', 'blockquote', 'img'],
  ALLOWED_ATTR: ['href', 'target', 'rel', 'style', 'class', 'src', 'alt', 'width', 'height', 'data-align', 'data-valign'],
};

/**
 * 板块内容渲染：自由编排 → 富文本；逐项输入 → 图标 + 文本列表。
 * 按负载里的 mode 决定展示哪一套；mode 指向的内容为空时自动回退到另一套。
 * variant 控制主题样式类（classic 经典文档 / compact 紧凑卡片）。
 */
export default function SectionContent({ value, variant = 'classic', ordered = false }) {
  const ref = useRef(null);
  const display = pickSectionDisplay(value);
  const items = display?.mode === 'list' ? display.items : null;
  const html = display?.mode === 'html' && typeof window !== 'undefined'
    ? DOMPurify.sanitize(display.html || '', SANITIZE)
    : (display?.html || '');
  // 布局：逐项输入缺省左右（图标在左，与历史一致），轮播图缺省上下（图在上）；
  // 仅当负载显式携带 layout/mediaFirst 时才改变版式。
  const layoutCls = display?.layout
    ? ` layout-${display.layout}${display.mediaFirst === false ? ' media-last' : ''}`
    : '';

  useEffect(() => { if (!items) syncListMarkerSize(ref.current); }, [html, items]);

  if (display?.mode === 'carousel' && (display.images?.length || display.texts?.length)) {
    return (
      <div className={`section-carousel ${variant === 'compact' ? 'compact' : 'classic'}${layoutCls}`}>
        {display.images?.length > 0 && (
          <Carousel dots={display.images.length > 1} draggable>
            {display.images.map((url, index) => (
              <div className="section-carousel-slide" key={`${url}-${index}`}>
                <img src={url} alt="" loading="lazy" />
              </div>
            ))}
          </Carousel>
        )}
        {display.texts?.length > 0 && (
          <div className="section-carousel-texts">
            {display.texts.map((text, index) => <p key={index}>{text}</p>)}
          </div>
        )}
      </div>
    );
  }

  if (items?.length) {
    const ListTag = ordered ? 'ol' : 'ul';
    return (
      <ListTag className={`section-items ${variant === 'compact' ? 'compact' : 'classic'}${ordered ? ' ordered' : ''}${layoutCls}`}>
        {items.map((item, index) => {
          const glyph = item.icon?.type === 'builtin' && Boolean(findIcon(item.icon.key)?.glyph);
          return (
            <li key={index}>
              {item.icon?.type === 'builtin'
                ? <span className={`section-item-icon${glyph ? ' glyph' : ''}`}><IconGlyph item={item.icon} size={glyph ? 15 : 30} glyphSized={glyph} /></span>
                : item.icon?.url && <img className="section-item-icon" src={item.icon.url} alt="" width={26} height={26} />}
              <span>{item.text}</span>
            </li>
          );
        })}
      </ListTag>
    );
  }
  if (!html) return null;
  return <div className={variant === 'compact' ? 'ct-rich' : 'rich-text-content'} ref={ref} dangerouslySetInnerHTML={{ __html: html }} />;
}
