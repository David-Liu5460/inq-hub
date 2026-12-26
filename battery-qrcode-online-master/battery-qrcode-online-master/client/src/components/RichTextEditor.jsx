import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import ReactQuill, { Quill } from 'react-quill-new';
import { AlignCenterOutlined, AlignLeftOutlined, AlignRightOutlined, DeleteOutlined, VerticalAlignBottomOutlined, VerticalAlignMiddleOutlined, VerticalAlignTopOutlined } from '@ant-design/icons';
import { message } from 'antd';
import 'react-quill-new/dist/quill.snow.css';
import RichTextImageModal from './RichTextImageModal';
import api from '../api';
import { syncListMarkerSize } from '../utils/listMarkers.js';

// Quill 默认的 image 只保留 src；这里放开 width/height/style，图片插入后可调整尺寸
const IMAGE_ATTRS = ['width', 'height', 'style', 'alt', 'data-align', 'data-valign'];
const BaseImage = Quill.import('formats/image');
const Delta = Quill.import('delta');
class ResizableImage extends BaseImage {
  static formats(domNode) {
    return IMAGE_ATTRS.reduce((formats, name) => {
      const value = domNode.getAttribute(name);
      if (value) formats[name] = value;
      return formats;
    }, {});
  }

  format(name, value) {
    if (!IMAGE_ATTRS.includes(name)) { super.format(name, value); return; }
    if (value) this.domNode.setAttribute(name, value);
    else this.domNode.removeAttribute(name);
  }
}
Quill.register({ 'formats/image': ResizableImage }, true);

// 字号用内联样式存储（与公开页的 CSS 白名单一致），粘贴的任意 px 字号也能保留
const SizeStyle = Quill.import('attributors/style/size');
SizeStyle.whitelist = null;
Quill.register(SizeStyle, true);

// width/height 是图片自身的属性（见 ResizableImage），不是 Quill 内置 format，
// 写进 formats 会触发 "Cannot register width/height" 告警
const formats = [
  'header', 'size', 'bold', 'italic', 'underline', 'strike', 'color', 'background',
  'list', 'indent', 'align', 'blockquote', 'link', 'image',
];

const SIZE_PRESETS = [
  { key: 's', label: '小', width: 56 },
  { key: 'm', label: '中', width: 120 },
  { key: 'l', label: '大', width: 240 },
];

/**
 * 按 Quill 文档位置取图片节点。
 * 同一内置图标插入多次会共用同一个上传 URL，用 src 查找永远命中第一个，
 * 导致调整第二张图后工具条串到第一张；文档位置是唯一的，用它定位。
 */
function imageAt(quill, index) {
  if (!quill || index == null) return null;
  try {
    const blot = quill.getLeaf(Math.max(0, Math.min(index, quill.getLength() - 1)))?.[0];
    return blot?.domNode?.tagName === 'IMG' ? blot.domNode : null;
  } catch {
    return null;
  }
}

/** base64 Data URL 转 File，便于走统一上传接口。 */
function dataUrlToFile(dataUrl, name) {
  const [meta, base64] = String(dataUrl).split(',');
  if (!base64) return null;
  const mime = meta.match(/data:(.*?);/)?.[1] || 'image/png';
  const extension = (mime.split('/')[1] || 'png').split('+')[0];
  const binary = atob(base64);
  const buffer = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) buffer[index] = binary.charCodeAt(index);
  return new File([buffer], name || `paste-${Date.now()}.${extension}`, { type: mime });
}

// 段落样式：Quill 用 false（无 value 属性）表示正文
const HEADER_OPTIONS = [
  { value: '2', label: '标题 2' },
  { value: '3', label: '标题 3' },
  { value: '', label: '正文' },
];

// 字号：value 为 Quill size 格式，label 为下拉展示数字，preview 为下拉内的预览字号（收敛上限 32px）
const SIZE_OPTIONS = [
  { value: '8px', label: '8', preview: 10 },
  { value: '9px', label: '9', preview: 10 },
  { value: '10px', label: '10', preview: 10 },
  { value: '12px', label: '12', preview: 12 },
  { value: '14px', label: '14', preview: 14 },
  { value: '16px', label: '16', preview: 16 },
  { value: '18px', label: '18', preview: 18 },
  { value: '20px', label: '20', preview: 20 },
  { value: '24px', label: '24', preview: 24 },
  { value: '32px', label: '32', preview: 32 },
  { value: '64px', label: '64', preview: 32 },
  { value: '128px', label: '128', preview: 32 },
];

// 图片对齐：水平（块级左右/居中）+ 垂直（与文字基线对齐），以 data 属性存储
const H_ALIGN = [
  { key: 'left', label: '左对齐', icon: <AlignLeftOutlined /> },
  { key: 'center', label: '居中', icon: <AlignCenterOutlined /> },
  { key: 'right', label: '右对齐', icon: <AlignRightOutlined /> },
];
const V_ALIGN = [
  { key: 'top', label: '顶部对齐', icon: <VerticalAlignTopOutlined /> },
  { key: 'middle', label: '垂直居中', icon: <VerticalAlignMiddleOutlined /> },
  { key: 'bottom', label: '底部对齐', icon: <VerticalAlignBottomOutlined /> },
];

/**
 * 富文本编辑器：基于 Quill（react-quill-new）。
 * - 图片：弹窗上传 / 内置图标 / 企业图标库，插入后拖动右下角或点预设按钮调整大小
 * - 图标与图片都以普通 <img> 落库，可与文字段落混排
 */
export default function RichTextEditor({ value, onChange, placeholder }) {
  const quillRef = useRef(null);
  const wrapRef = useRef(null);
  const [imageOpen, setImageOpen] = useState(false);
  const [target, setTarget] = useState(null); // { img, top, left, width, height }
  const insertIndex = useRef(null);
  const dragging = useRef(null);

  // Quill 未挂载完成时 getEditor() 返回的对象不可用（访问会抛 non-instantiated editor），这里统一过滤
  const getQuill = () => {
    const editor = quillRef.current?.getEditor?.();
    return editor && editor.root ? editor : null;
  };

  const measure = useCallback((img) => {
    const wrap = wrapRef.current;
    if (!img || !wrap || !img.isConnected) { setTarget(null); return; }
    const quill = getQuill();
    const blot = quill ? Quill.find(img) : null;
    const index = blot ? quill.getIndex(blot) : null;
    const box = wrap.getBoundingClientRect();
    const rect = img.getBoundingClientRect();
    const next = {
      img,
      index,
      top: rect.top - box.top,
      left: rect.left - box.left,
      width: rect.width,
      height: rect.height,
      wrapWidth: box.width,
    };
    setTarget((current) => (
      current?.img === img
      && current.index === next.index
      && Math.abs(current.width - next.width) < 0.5
      && Math.abs(current.height - next.height) < 0.5
      && Math.abs(current.top - next.top) < 0.5
      && Math.abs(current.left - next.left) < 0.5
        ? current
        : next
    ));
  }, []);

  const modules = useMemo(() => ({
    toolbar: {
      container: [
        [{ header: [2, 3, false] }],
        [{ size: SIZE_OPTIONS.map((item) => item.value) }],
        ['bold', 'italic', 'underline', 'strike'],
        [{ color: [] }, { background: [] }],
        [{ list: 'ordered' }, { list: 'bullet' }],
        [{ indent: '-1' }, { indent: '+1' }, { align: [] }],
        ['blockquote', 'link', 'image'],
        ['clean'],
      ],
      handlers: {
        image: () => {
          const quill = getQuill();
          if (!quill) return;
          // 记录插入位置，弹窗操作期间焦点会离开编辑器
          const range = quill.getSelection(true);
          insertIndex.current = range?.index ?? quill.getLength();
          setImageOpen(true);
        },
      },
    },
  }), []);

  const insertImage = (url, options = {}) => {
    const quill = getQuill();
    if (!quill || !url) return;
    const index = Math.min(insertIndex.current ?? quill.getLength(), Math.max(0, quill.getLength() - 1));
    quill.focus();
    quill.insertEmbed(index, 'image', url, 'user');
    if (options.width) quill.formatText(index, 1, { width: String(options.width) }, 'user');
    // 徽标类小图默认与文字垂直居中，避免基线错位
    quill.formatText(index, 1, { 'data-valign': options.valign || 'middle' }, 'user');
    quill.setSelection(index + 1, 0, 'user');
    setImageOpen(false);
    requestAnimationFrame(() => {
      const img = imageAt(quill, index);
      if (img) measure(img);
    });
  };

  /** 把图片属性写回 Quill 文档（delta 方式，只改该 embed 的属性，不重建整篇内容）。 */
  const writeImageAttrs = (img, attrs) => {
    const quill = getQuill();
    if (!quill || !img) return;
    const blot = Quill.find(img);
    if (!blot) return;
    const index = quill.getIndex(blot);
    if (index == null || index < 0) return;
    quill.updateContents(new Delta().retain(index).retain(1, attrs), 'user');
  };

  /** 写回后 Quill 会重建图片节点，按文档位置重新定位并刷新工具条。 */
  const relocate = (index) => {
    const quill = getQuill();
    if (!quill) return;
    requestAnimationFrame(() => {
      const next = imageAt(quill, index);
      if (next) measure(next);
      else setTarget(null);
    });
  };

  const applyWidth = (width) => {
    const img = target?.img;
    if (!img) return;
    // 「原图」按图片自身像素宽度处理
    const next = width == null ? (img.naturalWidth || null) : Math.round(width);
    if (!next) return;
    // 先改 DOM，视觉立即生效
    img.setAttribute('width', String(next));
    img.style.width = `${next}px`;
    writeImageAttrs(img, { width: String(next) });
    relocate(target.index);
  };

  /** 设置图片对齐方式：水平用块级 margin，垂直用 vertical-align。 */
  const applyAlign = (attr, value) => {
    const img = target?.img;
    if (!img) return;
    if (value) img.setAttribute(attr, value);
    else img.removeAttribute(attr);
    writeImageAttrs(img, { [attr]: value || false });
    relocate(target.index);
  };

  const removeImage = () => {
    const quill = getQuill();
    const img = target?.img;
    if (!quill || !img) return;
    const blot = Quill.find(img);
    if (!blot) return;
    quill.deleteText(quill.getIndex(blot), 1, 'user');
    setTarget(null);
  };

  const startDrag = (event) => {
    event.preventDefault();
    const img = target?.img;
    if (!img) return;
    dragging.current = { img, startX: event.clientX, startWidth: img.getBoundingClientRect().width };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const onDragMove = (event) => {
    const state = dragging.current;
    if (!state) return;
    const next = Math.round(Math.max(32, Math.min(720, state.startWidth + (event.clientX - state.startX))));
    // 拖动过程中直接改 DOM，保证跟手；松手后再写回 Quill，避免每帧触发变更
    state.img.setAttribute('width', String(next));
    state.img.style.width = `${next}px`;
    state.next = next;
    // 选框尺寸跟着图片走（直接改 DOM，不触发 React 重渲染，避免卡顿）
    const tools = state.img.closest?.('.rt-image-tools');
    if (tools) {
      tools.style.width = `${next}px`;
      tools.style.height = `${state.img.getBoundingClientRect().height}px`;
    }
  };

  const endDrag = () => {
    const state = dragging.current;
    dragging.current = null;
    if (!state) return;
    if (state.img) state.img.style.removeProperty('width');
    if (state.next) applyWidth(state.next);
  };

  const onClickCapture = (event) => {
    // 点击尺寸工具栏时不重算目标，否则按钮拿到的是已被清空的 target
    if (event.target?.closest?.('.rt-image-tools')) return;
    const img = event.target?.closest?.('img');
    if (!img || !wrapRef.current?.contains(img)) { setTarget(null); return; }
    requestAnimationFrame(() => measure(img));
  };

  // ---- 拖拽移动图片：dragstart 记录原图位置，drop 时按落点在 Quill 文档中搬移 ----
  const moveDrag = useRef(null);

  const onDragStartCapture = (event) => {
    const img = event.target?.closest?.('img');
    if (!img || !wrapRef.current?.contains(img)) return;
    const quill = getQuill();
    const blot = Quill.find(img);
    if (!quill || !blot) return;
    moveDrag.current = {
      index: quill.getIndex(blot),
      src: img.getAttribute('src'),
      width: img.getAttribute('width'),
      align: img.getAttribute('data-align'),
      valign: img.getAttribute('data-valign'),
    };
    setTarget(null);
  };

  const onDragOverCapture = (event) => {
    if (!moveDrag.current) return; // 外部拖入的内容不干预
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  };

  /** 用浏览器光标定位把拖放坐标换算成 Quill 文档 index。 */
  const dropIndexAtPoint = (quill, x, y) => {
    const range = typeof document.caretRangeFromPoint === 'function'
      ? document.caretRangeFromPoint(x, y)
      : (() => {
        const position = document.caretPositionFromPoint?.(x, y);
        if (!position) return null;
        const fallback = document.createRange();
        fallback.setStart(position.offsetNode, position.offset);
        return fallback;
      })();
    if (!range || !quill.root.contains(range.startContainer)) return null;
    const node = range.startContainer;
    if (node.nodeType === Node.TEXT_NODE) {
      const textBlot = Quill.find(node);
      return textBlot ? quill.getIndex(textBlot) + range.startOffset : null;
    }
    const blot = Quill.find(node);
    if (!blot?.domNode?.getBoundingClientRect) return null;
    const rect = blot.domNode.getBoundingClientRect();
    const after = rect.width === 0 || rect.height > rect.width * 2
      ? y > rect.top + rect.height / 2
      : x > rect.left + rect.width / 2;
    return quill.getIndex(blot) + (after ? Math.max(1, blot.length()) : 0);
  };

  const onDropCapture = (event) => {
    const state = moveDrag.current;
    if (!state) return;
    event.preventDefault();
    event.stopPropagation();
    moveDrag.current = null;
    const quill = getQuill();
    if (!quill) return;
    const dropIndex = dropIndexAtPoint(quill, event.clientX, event.clientY);
    if (dropIndex == null) return;
    let index = dropIndex;
    if (index > state.index) index -= 1;
    if (index === state.index) return;
    quill.deleteText(state.index, 1, 'user');
    quill.insertEmbed(index, 'image', state.src, 'user');
    const formats = {};
    if (state.width) formats.width = state.width;
    if (state.align) formats['data-align'] = state.align;
    if (state.valign) formats['data-valign'] = state.valign;
    if (Object.keys(formats).length) quill.formatText(index, 1, formats, 'user');
    setTarget(null);
  };

  const onDragEndCapture = () => { moveDrag.current = null; };

  // 列表序号/圆点跟随文字大小：监听 Quill 文档变化（含初始 value 装载）
  useEffect(() => {
    const quill = quillRef.current?.getEditor();
    if (!quill) return undefined;
    const sync = () => requestAnimationFrame(() => syncListMarkerSize(quill.root));
    quill.on('text-change', sync);
    sync();
    return () => quill.off('text-change', sync);
  }, []);

  /**
   * 粘贴图片处理：Quill 默认把剪贴板图片写成 base64 Data URL，
   * 这类地址体积大、服务端也不接受（公开档案只允许自家存储/HTTPS 地址），
   * 保存后图片会整块丢失。这里在粘贴瞬间取到图片文件，上传后换成正式图片地址。
   */
  const pasteImageRef = useRef(null);

  const uploadPastedImage = useCallback(async (file) => {
    const quill = getQuill();
    if (!quill || !file) return;
    const key = 'rich-paste-image';
    message.loading({ content: '正在上传粘贴的图片…', key, duration: 0 });
    try {
      const body = new FormData();
      body.append('file', file);
      const result = await api.post('/uploads/product-image', body);
      const url = result?.url;
      message.destroy(key);
      if (!url) { message.error('图片上传失败，请改用工具栏「插入图片」上传'); return; }
      // Quill 可能已经插入了 base64 图片，就地替换；没有则直接插入
      setTimeout(() => {
        const current = getQuill();
        if (!current) { message.error('图片已上传，但编辑器未就绪，请手动插入'); return; }
        try {
          const dataImages = [...current.root.querySelectorAll('img[src^="data:"]')];
          const target = dataImages[dataImages.length - 1];
          if (target) {
            const blot = Quill.find(target);
            const index = blot ? current.getIndex(blot) : null;
            if (index != null && index >= 0) {
              // 删除 base64 版本再插入正式地址，比改 embed 属性更可靠
              current.deleteText(index, 1, 'user');
              current.insertEmbed(index, 'image', url, 'user');
            } else {
              target.setAttribute('src', url);
            }
          } else {
            const range = current.getSelection(true);
            current.insertEmbed(range?.index ?? Math.max(0, current.getLength() - 1), 'image', url, 'user');
          }
          message.success('粘贴的图片已上传并插入正文');
        } catch {
          message.error('图片已上传，但插入正文失败，请手动插入');
        }
      }, 0);
    } catch {
      message.destroy(key);
      message.error('图片上传失败，请改用工具栏「插入图片」上传');
    }
  }, []);

  /** 捕获粘贴事件中的图片文件（Quill 内部事件不暴露 source，改在 DOM 层拦截） */
  const onPasteCapture = useCallback((event) => {
    const items = Array.from(event.clipboardData?.items || []);
    const imageItem = items.find((item) => item.kind === 'file' && String(item.type || '').startsWith('image/'));
    const file = imageItem?.getAsFile();
    if (!file) return;
    // 不阻止默认行为：让 Quill 正常把图片插入为 base64，随后在 delta 里替换成正式地址，
    // 否则图片不在文档 delta 中，替换后仍会被编辑器用初始内容覆盖回去
    if (!getQuill()) return;
    pasteImageRef.current = file;
    uploadPastedImage(file);
  }, [uploadPastedImage]);

  // 工具栏下拉：Quill 的下拉只渲染 value（英文 Normal/Heading 2…），
  // 这里把中文文案写入 data-label，主题 CSS 用 content:attr(data-label) 渲染；同时补悬浮提示
  useEffect(() => {
    const quill = quillRef.current?.getEditor();
    const toolbar = quill?.getModule('toolbar')?.container;
    if (!toolbar) return;
    const range = quill.getSelection();
    const formats = range ? quill.getFormat(range) : {};
    const apply = (cls, options, fallback, title, currentValue) => {
      const select = toolbar.querySelector(`select.ql-${cls}`);
      // Quill 把 picker 容器插在 select 之前（兄弟节点），closest 取不到，要从父级找
      const picker = select?.parentElement?.querySelector('.ql-picker');
      if (!select || !picker) return;
      const items = [...picker.querySelectorAll('.ql-picker-item')];
      options.forEach((option) => {
        const node = [...select.options].find((one) => (one.getAttribute('value') || '') === option.value);
        if (node) node.textContent = option.label;
        const item = items.find((one) => (one.getAttribute('data-value') || '') === option.value);
        if (!item) return;
        item.setAttribute('data-label', option.label);
        if (option.preview) item.style.fontSize = `${option.preview}px`;
      });
      const label = picker.querySelector('.ql-picker-label');
      if (!label) return;
      label.title = title;
      label.setAttribute('aria-label', title);
      const active = options.find((option) => option.value === (currentValue || ''));
      label.setAttribute('data-label', active?.label || fallback);
    };
    apply('header', HEADER_OPTIONS, '正文', '段落样式', formats.header == null ? '' : String(formats.header));
    apply('size', SIZE_OPTIONS, '16', '字号', formats.size == null ? '' : String(formats.size));
    // 光标所在段落没有对应格式时，Quill 不会重置下拉文案，这里同步回默认值
    const syncLabels = () => {
      const selection = quill.getSelection();
      const current = selection ? quill.getFormat(selection) : {};
      [['header', HEADER_OPTIONS, '正文'], ['size', SIZE_OPTIONS, '16']].forEach(([cls, options, fallback]) => {
        const label = toolbar.querySelector(`.ql-picker.ql-${cls} .ql-picker-label`);
        if (!label) return;
        const value = current[cls] == null ? '' : String(current[cls]);
        if (!options.some((option) => option.value === value)) label.setAttribute('data-label', fallback);
      });
    };
    quill.on('editor-change', syncLabels);
    return () => quill.off('editor-change', syncLabels);
  }, []);

  useEffect(() => {
    if (!target) return undefined;
    const close = () => setTarget(null);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => { window.removeEventListener('scroll', close, true); window.removeEventListener('resize', close); };
  }, [target]);

  // 工具条默认悬浮在图片上方；贴近编辑器顶部或左右边缘时自动收进可视范围
  const toolsRef = useRef(null);
  const [toolStyle, setToolStyle] = useState(null);
  useLayoutEffect(() => {
    if (!target || !toolsRef.current) { setToolStyle(null); return; }
    const bar = toolsRef.current.querySelector('.rt-image-toolbar');
    const barWidth = bar?.offsetWidth || 210;
    const barHeight = bar?.offsetHeight || 34;
    const gap = 8;
    // 工具条比编辑器还宽（图片很小或编辑器很窄）时，固定到编辑器左上角，避免被裁切
    if (barWidth > target.wrapWidth - 8) {
      setToolStyle({ left: 4 - target.left, top: -target.top });
      return;
    }
    const centerX = target.left + Math.min(target.width, target.wrapWidth) / 2;
    const left = Math.max(4, Math.min(centerX - barWidth / 2, target.wrapWidth - barWidth - 4));
    const fitsAbove = target.top - barHeight - gap >= 0;
    setToolStyle({ left, top: fitsAbove ? -(barHeight + gap) : target.height + gap });
  }, [target]);

  return (
    <div
      className="rich-text-editor-wrap"
      ref={wrapRef}
      onClickCapture={onClickCapture}
      onPasteCapture={onPasteCapture}
      onDragStartCapture={onDragStartCapture}
      onDragOverCapture={onDragOverCapture}
      onDropCapture={onDropCapture}
      onDragEndCapture={onDragEndCapture}
    >
      <ReactQuill
        ref={quillRef}
        className="rich-text-editor"
        theme="snow"
        value={value || ''}
        // 空文档的 HTML 是 <p><br></p> 之类的空标签，因此按「有文字或有图片」判断是否有内容。
        // 只在用户真实编辑（source === 'user'）时向外传播：组件挂载 / 外部回填走 setContents（source 为 'api'），
        // getSemanticHTML 会把存量 HTML 规范化（属性顺序、空段落等），原样回传会让表单被误判为「有未保存修改」。
        // 本组件内的程序化插入（图片、拖放、属性写回）均显式使用 'user' 源，不受影响。
        onChange={(content, delta, source, editor) => {
          if (target && !target.img?.isConnected) setTarget(null);
          if (source !== 'user') return;
          const hasImage = /<img[\s>]/i.test(content || '');
          onChange(hasImage || editor.getText().trim() ? content : null);
        }}
        modules={modules}
        formats={formats}
        placeholder={placeholder}
      />
      {target && (
        <div className="rt-image-tools" ref={toolsRef} style={{ top: target.top, left: target.left, width: Math.max(target.width, 40), height: target.height }}>
          <div className="rt-image-toolbar" style={toolStyle}>
            {SIZE_PRESETS.map((preset) => (
              <button type="button" key={preset.key} onClick={() => applyWidth(preset.width)}>{preset.label}</button>
            ))}
            <button type="button" onClick={() => applyWidth(null)}>原图</button>
            <span className="rt-image-toolbar-divider" />
            {H_ALIGN.map((item) => (
              <button
                type="button"
                key={`h-${item.key}`}
                className={target?.img?.getAttribute('data-align') === item.key ? 'active' : ''}
                title={item.label}
                aria-label={item.label}
                onClick={() => applyAlign('data-align', item.key)}
              >{item.icon}</button>
            ))}
            <span className="rt-image-toolbar-divider" />
            {V_ALIGN.map((item) => (
              <button
                type="button"
                key={`v-${item.key}`}
                className={target?.img?.getAttribute('data-valign') === item.key ? 'active' : ''}
                title={item.label}
                aria-label={item.label}
                onClick={() => applyAlign('data-valign', item.key)}
              >{item.icon}</button>
            ))}
            <span className="rt-image-toolbar-divider" />
            <button type="button" className="danger" aria-label="删除图片" onClick={removeImage}><DeleteOutlined /></button>
          </div>
          <span
            className="rt-image-handle"
            onPointerDown={startDrag}
            onPointerMove={onDragMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            role="presentation"
          />
        </div>
      )}
      <RichTextImageModal open={imageOpen} onClose={() => setImageOpen(false)} onInsert={insertImage} />
    </div>
  );
}
