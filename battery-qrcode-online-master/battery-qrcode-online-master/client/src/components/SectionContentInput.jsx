import React, { useState } from 'react';
import { Button, Input, Segmented, Tooltip } from 'antd';
import { ArrowDownOutlined, ArrowUpOutlined, DeleteOutlined, PictureOutlined, PlusOutlined } from '@ant-design/icons';
import RichTextEditor from './RichTextEditor';
import RichTextImageModal from './RichTextImageModal';
import IconGlyph from './IconGlyph';
import { MAX_SECTION_IMAGES, MAX_SECTION_ITEMS, MAX_SECTION_TEXTS } from '../../../shared/sectionContent.js';

/** 读取板块负载（对象或 JSON 文本），只认三模式结构；空值返回 null。 */
function readPayload(value) {
  let raw = value;
  if (typeof raw === 'string') {
    try { raw = JSON.parse(value); } catch { return null; }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  return raw.mode === 'list' || raw.mode === 'html' || raw.mode === 'carousel' ? raw : null;
}

/**
 * 板块内容三模式编辑器，默认「自由编排」：
 * - 自由编排：富文本（RichTextEditor），可图文混排
 * - 逐项输入：一行一条，支持 emoji、独立编辑、上下移动、删除，每条可配图标
 *   （图标复用通用「插入图片 / 图标」弹窗：内置 / 企业图标库 / 上传）
 * - 轮播图+文案：图片组与文案组相互独立——多张图片轮播，多段文案依次展示
 * 三套内容分别存在负载的 items / html / images+texts 里，切换模式只改 mode，
 * 其它内容原样保留，因此来回切换不会丢内容；公开页按 mode 展示。
 */
export default function SectionContentInput({ value, onChange, richPlaceholder, itemPlaceholder = '输入一条内容，支持 emoji 与图标', structureReadOnly = false }) {
  const payload = readPayload(value);
  // 新建（无负载）默认自由编排；已有负载按其 mode 展示
  const mode = payload
    ? (payload.mode === 'carousel' ? 'carousel' : payload.mode === 'list' ? 'list' : 'html')
    : 'html';
  const items = Array.isArray(payload?.items) ? payload.items : [];
  const html = typeof payload?.html === 'string' ? payload.html : '';
  const images = Array.isArray(payload?.images) ? payload.images : [];
  const texts = Array.isArray(payload?.texts) ? payload.texts : [];
  // 布局：逐项输入默认左右（图标在左，与历史渲染一致），轮播图默认上下（图在上）。
  // layout/mediaFirst 只在用户显式调整时写入负载，存量内容不落字段、版式不变。
  const layout = payload?.layout === 'split' || payload?.layout === 'stacked'
    ? payload.layout
    : (mode === 'list' ? 'split' : 'stacked');
  const mediaFirst = payload?.mediaFirst !== false;
  const [iconPicking, setIconPicking] = useState(null);
  const [imagePicking, setImagePicking] = useState(null);

  // 所有变更统一走 emit：携带当前 mode/items/html/images/texts 与布局字段，切换互不丢内容
  const emit = (patch) => onChange({ mode, items, html, images, texts, layout, mediaFirst, ...patch });

  // 切换模式：仅切换展示模式，各套内容都保留
  const switchMode = (next) => {
    if (next === mode) return;
    emit({ mode: next });
  };

  const updateItems = (next) => emit({ mode: 'list', items: next });

  const updateCarousel = (patch) => emit({ mode: 'carousel', ...patch });

  const setItem = (index, patch) => updateItems(items.map((item, i) => (i === index ? { ...item, ...patch } : item)));

  const moveItem = (index, delta) => {
    const target = index + delta;
    if (target < 0 || target >= items.length) return;
    const next = [...items];
    [next[index], next[target]] = [next[target], next[index]];
    updateItems(next);
  };

  const removeItem = (index) => updateItems(items.filter((_, i) => i !== index));

  const addItem = () => updateItems([...items, { icon: null, text: '' }]);

  const setIcon = (url) => {
    if (iconPicking != null && items[iconPicking]) setItem(iconPicking, { icon: { url } });
    setIconPicking(null);
  };

  // 图片组（与文案组相互独立）
  const moveImage = (index, delta) => {
    const target = index + delta;
    if (target < 0 || target >= images.length) return;
    const next = [...images];
    [next[index], next[target]] = [next[target], next[index]];
    updateCarousel({ images: next });
  };

  const removeImage = (index) => updateCarousel({ images: images.filter((_, i) => i !== index) });

  const addImage = (url) => updateCarousel({ images: [...images, url] });

  const replaceImage = (url) => {
    if (imagePicking != null && images[imagePicking]) {
      const next = [...images];
      next[imagePicking] = url;
      updateCarousel({ images: next });
    }
    setImagePicking(null);
  };

  // 文案组（与图片组相互独立）
  const setText = (index, value) => updateCarousel({ texts: texts.map((text, i) => (i === index ? value : text)) });

  const moveText = (index, delta) => {
    const target = index + delta;
    if (target < 0 || target >= texts.length) return;
    const next = [...texts];
    [next[index], next[target]] = [next[target], next[index]];
    updateCarousel({ texts: next });
  };

  const removeText = (index) => updateCarousel({ texts: texts.filter((_, i) => i !== index) });

  const addText = () => updateCarousel({ texts: [...texts, ''] });

  return (
    <div className="section-content-input">
      <Segmented
        className="section-mode-switch"
        value={mode}
        onChange={switchMode}
        disabled={structureReadOnly}
        options={[{ label: '✍️ 自由编排', value: 'html' }, { label: '☰ 逐项输入', value: 'list' }, { label: '🖼 轮播图+文案', value: 'carousel' }]}
      />
      {structureReadOnly && <p className="form-hint">条目增删、排序、图标、轮播图片与布局请在中文内容中维护，当前语言只需修改文字。</p>}
      {mode === 'html' ? (
        <RichTextEditor
          value={html}
          onChange={(content) => emit({ mode: 'html', html: content || '' })}
          placeholder={richPlaceholder}
        />
      ) : (
        <>
          <div className="section-layout-switch">
            <Segmented
              size="small"
              value={layout}
              onChange={(next) => emit({ layout: next })}
              disabled={structureReadOnly}
              options={[{ label: '上下布局', value: 'stacked' }, { label: '左右布局', value: 'split' }]}
            />
            <Segmented
              size="small"
              value={mediaFirst ? 'media' : 'text'}
              onChange={(next) => emit({ mediaFirst: next === 'media' })}
              disabled={structureReadOnly}
              options={layout === 'split'
                ? [{ label: '图左文右', value: 'media' }, { label: '图右文左', value: 'text' }]
                : [{ label: '图上文下', value: 'media' }, { label: '图下文上', value: 'text' }]}
            />
          </div>
          {mode === 'carousel' ? (
            <div className="section-carousel-editor">
          <div className="section-carousel-block">
            <h4>轮播图片（{images.length}/{MAX_SECTION_IMAGES}）</h4>
            <div className="section-item-editor">
              {images.map((url, index) => (
                <div className="section-image-row" key={`${url}-${index}`}>
                  <Tooltip title="点击更换图片">
                    <button type="button" className="section-image-thumb" disabled={structureReadOnly} onClick={() => setImagePicking(index)}>
                      <img src={url} alt={`轮播图 ${index + 1}`} />
                    </button>
                  </Tooltip>
                  <div className="section-item-ops">
                    <Tooltip title="上移"><Button type="text" size="small" icon={<ArrowUpOutlined />} disabled={structureReadOnly || index === 0} onClick={() => moveImage(index, -1)} /></Tooltip>
                    <Tooltip title="下移"><Button type="text" size="small" icon={<ArrowDownOutlined />} disabled={structureReadOnly || index === images.length - 1} onClick={() => moveImage(index, 1)} /></Tooltip>
                    <Tooltip title="删除图片"><Button type="text" size="small" danger disabled={structureReadOnly} icon={<DeleteOutlined />} onClick={() => removeImage(index)} /></Tooltip>
                  </div>
                </div>
              ))}
              <Button type="dashed" block icon={<PlusOutlined />} disabled={structureReadOnly || images.length >= MAX_SECTION_IMAGES} onClick={() => setImagePicking('add')}>
                添加图片（最多 {MAX_SECTION_IMAGES} 张）
              </Button>
            </div>
          </div>
          <div className="section-carousel-block">
            <h4>配套文案（{texts.length}/{MAX_SECTION_TEXTS}）</h4>
            <div className="section-item-editor">
              {texts.map((text, index) => (
                <div className="section-item-row" key={index}>
                  <Input.TextArea
                    autoSize={{ minRows: 1, maxRows: 4 }}
                    value={text}
                    maxLength={500}
                    placeholder="输入一段文案"
                    onChange={(event) => setText(index, event.target.value)}
                  />
                  <div className="section-item-ops">
                    <Tooltip title="上移"><Button type="text" size="small" icon={<ArrowUpOutlined />} disabled={structureReadOnly || index === 0} onClick={() => moveText(index, -1)} /></Tooltip>
                    <Tooltip title="下移"><Button type="text" size="small" icon={<ArrowDownOutlined />} disabled={structureReadOnly || index === texts.length - 1} onClick={() => moveText(index, 1)} /></Tooltip>
                    <Tooltip title="删除文案"><Button type="text" size="small" danger disabled={structureReadOnly} icon={<DeleteOutlined />} onClick={() => removeText(index)} /></Tooltip>
                  </div>
                </div>
              ))}
              <Button type="dashed" block icon={<PlusOutlined />} disabled={structureReadOnly || texts.length >= MAX_SECTION_TEXTS} onClick={addText}>
                添加一段文案（最多 {MAX_SECTION_TEXTS} 段）
              </Button>
            </div>
          </div>
        </div>
          ) : (
            <div className="section-item-editor">
          {items.map((item, index) => (
            <div className="section-item-row" key={index}>
              <Tooltip title={item.icon?.url || item.icon?.type === 'builtin' ? '更换图标' : '设置图标'}>
                <button type="button" className={`section-item-icon${item.icon?.url || item.icon?.type === 'builtin' ? ' has-icon' : ''}`} disabled={structureReadOnly} onClick={() => setIconPicking(index)}>
                  {item.icon?.type === 'builtin'
                    ? <IconGlyph item={item.icon} size={30} />
                    : item.icon?.url ? <img src={item.icon.url} alt="图标" /> : <PictureOutlined />}
                </button>
              </Tooltip>
              <Input.TextArea
                autoSize={{ minRows: 1, maxRows: 4 }}
                value={item.text}
                maxLength={500}
                placeholder={itemPlaceholder}
                onChange={(event) => setItem(index, { text: event.target.value })}
              />
              <div className="section-item-ops">
                <Tooltip title="上移"><Button type="text" size="small" icon={<ArrowUpOutlined />} disabled={structureReadOnly || index === 0} onClick={() => moveItem(index, -1)} /></Tooltip>
                <Tooltip title="下移"><Button type="text" size="small" icon={<ArrowDownOutlined />} disabled={structureReadOnly || index === items.length - 1} onClick={() => moveItem(index, 1)} /></Tooltip>
                <Tooltip title="删除"><Button type="text" size="small" danger disabled={structureReadOnly} icon={<DeleteOutlined />} onClick={() => removeItem(index)} /></Tooltip>
              </div>
            </div>
          ))}
          <Button type="dashed" block icon={<PlusOutlined />} disabled={structureReadOnly || items.length >= MAX_SECTION_ITEMS} onClick={addItem}>
            添加一条（最多 {MAX_SECTION_ITEMS} 条，支持 emoji）
          </Button>
            </div>
          )}
        </>
      )}
      <RichTextImageModal open={iconPicking != null} onClose={() => setIconPicking(null)} onInsert={setIcon} />
      <RichTextImageModal
        open={imagePicking != null}
        onClose={() => setImagePicking(null)}
        onInsert={(url) => (imagePicking === 'add' ? addImage(url) : replaceImage(url))}
      />
    </div>
  );
}
