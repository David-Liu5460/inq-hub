import React, { useLayoutEffect, useRef, useState } from 'react';
import { ToolOutlined } from '@ant-design/icons';
import { findIcon } from './iconLibrary';
import { SECTION_ICON_ART } from './sectionIconArt';
import { systemIconUrl } from '../../../shared/iconAssets.js';
import { FORBIDDEN_COLOR, FORBIDDEN_SIGN } from './forbiddenSign';

// 少数图形可以直接复用通用图标库的现成图形。
const ICON_NODES = {
  tool: <ToolOutlined />,
};

/** 文字标识（UN38.3 等旧版文字图标）按容器宽度自动缩小，避免长字符被裁切。 */
function AutoFitGlyph({ text, size }) {
  const ref = useRef(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const el = ref.current;
    const box = el?.parentElement;
    if (!el || !box) return undefined;
    const fit = () => {
      const available = box.clientWidth - 10;
      const width = el.scrollWidth;
      setScale(width > 0 && available > 0 && width > available ? available / width : 1);
    };
    fit();
    let cancelled = false;
    document.fonts?.ready.then(() => { if (!cancelled) fit(); }).catch(() => {});
    const observer = new ResizeObserver(fit);
    observer.observe(box);
    return () => { cancelled = true; observer.disconnect(); };
  }, [text, size]);
  return <span ref={ref} className="icon-glyph" style={{ fontSize: size, transform: `scale(${scale})` }}>{text}</span>;
}

/** 禁止类内置符号的标准禁令标识：红圈 + 斜杠。预览与 iconToPngFile 栅格化输出保持一致。 */
function ForbiddenSlash({ size }) {
  const { cx, cy, r, strokeWidth, x1, y1, x2, y2 } = FORBIDDEN_SIGN;
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} focusable="false" aria-hidden="true" style={{ position: 'absolute', inset: 0 }}>
      <circle cx={cx} cy={cy} r={r} stroke={FORBIDDEN_COLOR} strokeWidth={strokeWidth} fill="none" />
      <path d={`M${x1} ${y1} L${x2} ${y2}`} stroke={FORBIDDEN_COLOR} strokeWidth={strokeWidth} strokeLinecap="round" fill="none" />
    </svg>
  );
}

/** 渲染单个内置图标或企业上传的图标图片。glyphSized=true 时文字标识用固定字号、不再按窄容器缩小。 */
export default function IconGlyph({ item, size = 30, glyphSized = false }) {
  if (item?.type === 'upload') return <img src={item.url} alt={item.name || '自定义图标'} width={size} height={size} />;
  const meta = findIcon(item?.key);
  // 合规符号：七牛上的规范图标图片（黑色图案、透明底）
  const image = item?.type === 'builtin' ? systemIconUrl(item?.key) : '';
  if (image) return <img src={image} alt={meta?.label || '合规符号'} width={size} height={size} loading="lazy" decoding="async" />;
  if (!meta) return null;
  let node;
  if (meta.glyph) {
    node = glyphSized
      ? <span className="icon-glyph" style={{ fontSize: size }}>{meta.glyph}</span>
      : <AutoFitGlyph text={meta.glyph} size={size} />;
  } else {
    const Art = SECTION_ICON_ART[meta.art];
    node = (
      <span className="icon-mark" style={{ fontSize: size }}>
        {Art ? <Art /> : (ICON_NODES[meta.icon] || null)}
      </span>
    );
  }
  if (!meta.forbidden) return node;
  return (
    <span style={{ position: 'relative', display: 'inline-flex', width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {node}
      <ForbiddenSlash size={size} />
    </span>
  );
}
