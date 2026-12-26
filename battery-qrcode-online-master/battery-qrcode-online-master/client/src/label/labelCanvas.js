// 标签画布：基于开源画布库 fabric 的编辑器封装与离屏渲染。
// 画布坐标单位是 px（96dpi），标签的真实尺寸由 widthMm / heightMm 决定，导出时按 300dpi 栅格化。
import { Canvas, StaticCanvas, Textbox, Rect, Image as FabricImage } from 'fabric';
import QRCode from 'qrcode';
import { fillVisibleText, minSizeOf, qrContentOf, toPx } from '../../../shared/labelModel.js';

export const LABEL_FONT = "'Inter','PingFang SC','Microsoft YaHei','Noto Sans CJK SC',sans-serif";
const ACCENT = '#17634a';
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 8;

const qrCache = new Map();
// 只缓存解码好的 <img>：fabric 对象不能跨画布复用（会被后加入的画布「抢走」），每次使用都新建
const elementCache = new Map();

/** 生成二维码图片（按内容缓存，拖动元素时不会重复计算）。 */
export async function qrDataUrl(content) {
  const text = String(content || '').trim() || ' ';
  if (!qrCache.has(text)) {
    qrCache.set(text, QRCode.toDataURL(text, {
      width: 600, margin: 0, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' },
    }).catch((error) => { qrCache.delete(text); throw error; }));
  }
  return qrCache.get(text);
}

function loadImage(src) {
  if (!elementCache.has(src)) {
    elementCache.set(src, new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('图片加载失败'));
      image.src = src;
    }).catch((error) => { elementCache.delete(src); throw error; }));
  }
  return elementCache.get(src);
}

const round = (value) => Math.round(value * 100) / 100;

/** 统一的选中样式：圆角控制点、不显示旋转控制柄。 */
function decorate(object, extra = {}) {
  object.set({
    cornerStyle: 'circle',
    cornerSize: 8,
    touchCornerSize: 16,
    transparentCorners: false,
    cornerColor: '#ffffff',
    cornerStrokeColor: ACCENT,
    borderColor: ACCENT,
    borderScaleFactor: 1.5,
    padding: 2,
    lockRotation: true,
    ...extra,
  });
  object.setControlsVisibility({ mtr: false });
  return object;
}

let placeholderCache = null;
/** 编辑器里「暂时取不到追溯链接的二维码」的占位图：让用户仍能选中、摆放，导出时不会画出。 */
function qrPlaceholderDataUrl() {
  if (placeholderCache) return placeholderCache;
  const canvas = document.createElement('canvas');
  canvas.width = 240;
  canvas.height = 240;
  const context = canvas.getContext('2d');
  context.fillStyle = '#f3f4f2';
  context.fillRect(0, 0, 240, 240);
  context.strokeStyle = '#9aa39d';
  context.setLineDash([10, 8]);
  context.lineWidth = 4;
  context.strokeRect(6, 6, 228, 228);
  context.fillStyle = '#5f6b64';
  context.textAlign = 'center';
  context.font = 'bold 34px sans-serif';
  context.fillText('二维码', 120, 108);
  context.font = '22px sans-serif';
  context.fillText('未取到追溯链接', 120, 146);
  placeholderCache = canvas.toDataURL('image/png');
  return placeholderCache;
}

/**
 * 把标签元素列表转成 fabric 对象；图片 / 二维码加载失败的元素会被跳过。
 * draft=true 为编辑器模式：取不到追溯链接的二维码画成灰色占位图（导出时则跳过，不打空码）。
 * 编辑时文字原样显示（占位符不替换，如「S/N: {SN}」「额定参数: {标称电压}」），方便看出哪里用的是占位符；
 * 预览（draft 且 preview）与导出时替换成实际内容，没取到值的占位符所在的整行不显示。
 */
export async function createObjects(elements, { values = {}, traceUrlById = {}, traceIdByType = {}, draft = false, preview = false } = {}) {
  const objects = await Promise.all(elements.map(async (element) => {
    const position = { left: element.x, top: element.y };
    const tag = { elId: element.id, kind: element.type };
    if (element.type === 'text') {
      const text = decorate(new Textbox(draft && !preview ? element.text : fillVisibleText(element.text, values), {
        ...position,
        width: element.width,
        fontSize: element.fontSize,
        fontWeight: element.bold ? '700' : '400',
        textAlign: element.align || 'left',
        fill: element.color || '#000000',
        fontFamily: LABEL_FONT,
        lineHeight: 1.15,
      }));
      // 只允许左右拉宽（改变换行），上下控制柄会拉伸变形；字号不设下限
      text.setControlsVisibility({ mtr: false, mt: false, mb: false });
      text.minScaleLimit = 0;
      // 原文（含占位符）记在 sourceText 上：回传元素时以它为准；预览模式下画布上显示的是替换后的文字
      text.sourceText = element.text;
      return text.set(tag);
    }
    if (element.type === 'box') {
      // perPixelTargetFind：方框只有边线可以点中，不会挡住框内元素的拖动
      return decorate(new Rect({ ...position, width: element.width, height: element.height, fill: 'transparent', stroke: '#000000', strokeWidth: element.strokeWidth ?? 1 }), { perPixelTargetFind: true }).set(tag);
    }
    let src = element.type === 'image' ? element.src : null;
    if (element.type === 'qrcode') {
      const content = qrContentOf(element, { values, traceUrlById, traceIdByType });
      // 追溯链接取不到（产品还没签发二维码）：编辑器里画占位图，导出时不画，避免打出扫出空内容的码
      if (element.qrMode === 'trace' && !content) {
        if (!draft) return null;
        src = qrPlaceholderDataUrl();
      } else {
        src = await qrDataUrl(content);
      }
    }
    if (!src) return null;
    const image = new FabricImage(await loadImage(src).catch(() => null));
    if (!image) return null;
    image.set(position);
    image.scaleX = element.width / (image.width || element.width);
    image.scaleY = element.height / (image.height || element.height);
    decorate(image, { cornerStyle: 'rect' });
    // 印得出来的最小尺寸：拖不小（保存时还有一层兜底）
    // 下限按图片原始尺寸折算（scaleX = 宽度 / 原始宽度）；用元素宽度会把下限放大几十倍，拖一下就弹到最大
    const min = minSizeOf(element);
    if (min && image.width && image.height) image.minScaleLimit = Math.max(min.width / image.width, min.height / image.height);
    // 图片与二维码保持等比：只保留四角控制柄
    image.setControlsVisibility({ mtr: false, mt: false, mb: false, ml: false, mr: false });
    return image.set(element.type === 'qrcode'
      ? { ...tag, qrMode: element.qrMode, qrText: element.qrText, traceType: element.traceType }
      : { ...tag, src: element.src, name: element.name, symbol: element.symbol });
  }));
  return objects.filter(Boolean);
}

/** fabric 对象 → 标签元素（缩放折算回宽高与字号，保存的数据始终是 scale=1 的形态）。 */
export function serializeObject(object) {
  const type = object.kind || 'text';
  const base = { id: object.elId, type, x: round(object.left), y: round(object.top) };
  if (type === 'text') {
    return {
      ...base,
      width: round(object.width * object.scaleX),
      // 文字内容以原文（含占位符）为准：画布对象上的 text 是替换占位符后的显示结果，直接回传会把占位符变成固定文字
      text: object.sourceText ?? object.text,
      fontSize: round(object.fontSize * object.scaleY),
      bold: Number(object.fontWeight) >= 600,
      align: object.textAlign || 'left',
      color: object.fill || '#000000',
    };
  }
  const size = { width: round(object.width * object.scaleX), height: round(object.height * object.scaleY) };
  if (type === 'qrcode') return { ...base, ...size, qrMode: object.qrMode, qrText: object.qrText, traceType: object.traceType };
  if (type === 'box') return { ...base, ...size, strokeWidth: round((object.strokeWidth || 1) * object.scaleX) };
  return { ...base, ...size, src: object.src, name: object.name, symbol: object.symbol };
}

/** 交互式编辑器：封装 fabric Canvas，负责视图缩放平移、选中、键盘操作，并把改动回传为标签元素。 */
export class LabelEditor {
  constructor(element, handlers) {
    this.handlers = handlers;
    this.zoom = 1;
    this.pan = { x: 0, y: 0 };
    this.width = 0;
    this.height = 0;
    this.loadToken = 0;
    this.model = [];
    this.building = false;
    this.spaceDown = false;
    // 预览模式：文字显示替换占位符后的实际内容，画布只读
    this.preview = false;
    this.dragging = null;
    // 必须在创建 Canvas 之前取：fabric 会把 <canvas> 包进自己的容器，之后取到的父节点就不是舞台了
    this.wrapper = element.parentElement;
    this.canvas = new Canvas(element, {
      preserveObjectStacking: true,
      selection: false,
      stopContextMenu: true,
      backgroundColor: '#ffffff',
    });
    this.container = this.canvas.wrapperEl;
    const select = () => this.handlers.onSelect?.(this.activeId());
    this.canvas.on('object:modified', () => this.emitChange());
    // 只有在画布上直接输入时文字才会真的变化：这时输入的就是原文
    this.canvas.on('text:changed', ({ target }) => { if (target) target.sourceText = target.text; this.emitChange(); });
    this.canvas.on('selection:created', select);
    this.canvas.on('selection:updated', select);
    this.canvas.on('selection:cleared', select);
    // 预览模式下画布只读、选不中元素，进不到文字编辑；这里兜底：万一进入编辑，换回原文（含占位符），改的是占位符本身。
    // 不这样做的话，只是点进文字再点出来，保存的就会是「型号: ABC123」这种固定文字，占位符丢失。
    this.canvas.on('text:editing:entered', ({ target }) => {
      if (target?.sourceText != null && target.sourceText !== target.text) {
        target.set('text', target.sourceText);
        target.initDimensions();
        target.setCoords();
        target.hiddenTextarea.value = target.text;
        target.setSelectionStart(0);
        target.setSelectionEnd(0);
        this.canvas.requestRenderAll();
      }
      this.handlers.onEditing?.(true);
    });
    this.canvas.on('text:editing:exited', ({ target }) => {
      if (target?.sourceText != null) {
        target.set('text', this.displayText(target.sourceText));
        target.initDimensions();
        target.setCoords();
        this.canvas.requestRenderAll();
      }
      this.handlers.onEditing?.(false);
    });
    const upper = this.canvas.upperCanvasEl;
    upper.addEventListener('wheel', this.onWheel, { passive: false });
    upper.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
  }

  /** 画布上显示的文字：编辑时是原文（含占位符），预览时是替换后的实际内容。 */
  displayText(source) {
    return this.preview ? fillVisibleText(source, this.context?.values || {}) : source;
  }

  activeId() {
    const object = this.canvas.getActiveObject();
    return object && !Array.isArray(object) ? object.elId || null : null;
  }

  emitChange() {
    if (this.building) return;
    // 没画到画布上的元素（如暂时取不到追溯链接的二维码）原样保留，否则拖一下别的元素就把它弄丢了
    const changed = new Map(this.canvas.getObjects().map((object) => [object.elId, serializeObject(object)]));
    this.handlers.onChange?.(this.model.map((element) => changed.get(element.id) || element));
  }

  /** 应用当前缩放与平移：画布尺寸 = 标签尺寸 × 缩放，平移用容器位移实现。 */
  applyView() {
    const zoom = this.zoom;
    this.canvas.setDimensions({ width: Math.max(1, Math.round(this.width * zoom)), height: Math.max(1, Math.round(this.height * zoom)) });
    this.canvas.setZoom(zoom);
    this.container.style.transform = `translate(${this.pan.x}px, ${this.pan.y}px)`;
    this.handlers.onView?.({ zoom, pan: { ...this.pan } });
  }

  setSize(width, height) {
    this.width = width;
    this.height = height;
  }

  /** 适应窗口：留白后等比缩放并居中。 */
  fit(padding = 40) {
    const box = this.wrapper.getBoundingClientRect();
    if (!this.width || !this.height || !box.width) return;
    const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.min((box.width - padding * 2) / this.width, (box.height - padding * 2) / this.height)));
    this.zoom = zoom;
    this.pan = { x: (box.width - this.width * zoom) / 2, y: (box.height - this.height * zoom) / 2 };
    this.applyView();
  }

  /** 按指定倍率缩放；anchor 为相对舞台左上角的点，缩放时保持该点下的内容不动。 */
  zoomTo(next, anchor) {
    const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next));
    if (zoom === this.zoom) return;
    const ratio = zoom / this.zoom;
    if (anchor) this.pan = { x: anchor.x - (anchor.x - this.pan.x) * ratio, y: anchor.y - (anchor.y - this.pan.y) * ratio };
    this.zoom = zoom;
    this.applyView();
    this.handlers.onManualZoom?.();
  }

  stagePoint(event) {
    const box = this.wrapper.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  onWheel = (event) => {
    event.preventDefault();
    // 触控板双指捏合同样会带 ctrlKey
    if (event.ctrlKey || event.metaKey) {
      this.zoomTo(this.zoom * (event.deltaY < 0 ? 1.1 : 0.9), this.stagePoint(event));
    } else {
      this.pan = { x: this.pan.x - event.deltaX, y: this.pan.y - event.deltaY };
      this.applyView();
    }
  };

  onMouseDown = (event) => {
    // 鼠标中键，或按住空格 + 左键：拖动平移画布
    if (event.button !== 1 && !(event.button === 0 && this.spaceDown)) return;
    event.preventDefault();
    this.dragging = { x: event.clientX, y: event.clientY };
    this.canvas.skipTargetFind = true;
  };

  onMouseMove = (event) => {
    if (!this.dragging) return;
    this.pan = { x: this.pan.x + event.clientX - this.dragging.x, y: this.pan.y + event.clientY - this.dragging.y };
    this.dragging = { x: event.clientX, y: event.clientY };
    this.applyView();
  };

  onMouseUp = () => {
    if (!this.dragging) return;
    this.dragging = null;
    this.canvas.skipTargetFind = this.readonly;
  };

  /** 只读权限时禁止选中画布元素，只能缩放平移查看。预览模式同样不能选中（见 setPreview）。 */
  setReadonly(readonly) {
    this.readonly = Boolean(readonly);
    this.applyReadonly();
  }

  applyReadonly() {
    const locked = this.readonly || this.preview;
    if (locked) this.canvas.discardActiveObject();
    this.canvas.skipTargetFind = locked;
    this.canvas.requestRenderAll();
  }

  /**
   * 切换预览模式：开启后文字显示替换占位符后的实际内容（没取到值的整行不显示，与打印一致），画布只读；
   * 关闭后回到编辑状态，文字原样显示（含占位符）。切换后需要重新装载画布，由调用方负责。
   */
  setPreview(preview) {
    this.preview = Boolean(preview);
    this.applyReadonly();
  }

  /** 按指定倍率缩放并把标签放回舞台中央。 */
  zoomCentered(next) {
    this.zoomTo(next);
    const box = this.wrapper.getBoundingClientRect();
    this.pan = { x: (box.width - this.width * this.zoom) / 2, y: (box.height - this.height * this.zoom) / 2 };
    this.applyView();
    this.handlers.onManualZoom?.();
  }

  onKeyDown = (event) => {
    if (event.code === 'Space') this.spaceDown = true;
    if (event.target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
    if (event.key === 'Escape') { this.canvas.discardActiveObject(); this.canvas.requestRenderAll(); return; }
    const object = this.canvas.getActiveObject();
    if (!object || Array.isArray(object) || object.isEditing) return;
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      this.handlers.onDelete?.(object.elId);
      return;
    }
    const step = event.shiftKey ? 5 : 1;
    const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (!moves[event.key]) return;
    event.preventDefault();
    object.set({ left: object.left + moves[event.key][0], top: object.top + moves[event.key][1] });
    object.setCoords();
    this.canvas.requestRenderAll();
    this.emitChange();
  };

  onKeyUp = (event) => {
    if (event.code === 'Space') this.spaceDown = false;
  };

  /** 用标签元素列表重建画布，保持原来选中的元素。 */
  async load(elements, context) {
    const token = ++this.loadToken;
    const activeId = this.activeId();
    this.building = true;
    try {
      const objects = await createObjects(elements, { ...context, draft: true, preview: this.preview });
      if (token !== this.loadToken) return;
      this.model = elements;
      this.context = context;
      this.canvas.remove(...this.canvas.getObjects());
      this.canvas.add(...objects);
      const active = objects.find((object) => object.elId === activeId);
      if (active) this.canvas.setActiveObject(active);
      this.canvas.requestRenderAll();
    } finally {
      if (token === this.loadToken) this.building = false;
    }
  }

  select(id) {
    if (!this.model.some((element) => element.id === id)) return;
    const object = this.canvas.getObjects().find((item) => item.elId === id);
    if (object) {
      this.canvas.setActiveObject(object);
      this.canvas.requestRenderAll();
    }
    // 图层列表里点谁就选谁（哪怕它暂时没画在画布上），否则属性面板打不开
    this.handlers.onSelect?.(id);
  }

  /**
   * 批量改写画布上文字的原文（如把固定文字转成占位符），并重新显示。
   * @param transform (sourceText) => 新的原文；返回值与原来相同的不算改动
   * @returns 改动的文字元素个数
   */
  transformTexts(transform) {
    let changed = 0;
    for (const object of this.canvas.getObjects()) {
      if (object.kind !== 'text' || object.isEditing) continue;
      const source = object.sourceText ?? object.text;
      const next = transform(source);
      if (next === source) continue;
      object.sourceText = next;
      object.set('text', this.displayText(next));
      object.initDimensions();
      object.setCoords();
      changed += 1;
    }
    this.canvas.requestRenderAll();
    if (changed) this.emitChange();
    return changed;
  }

  /** 调整图层顺序后回传元素列表。 */
  reorder(id, move) {
    const object = this.canvas.getObjects().find((item) => item.elId === id);
    if (!object) return;
    move(object);
    this.emitChange();
  }

  destroy() {
    const upper = this.canvas.upperCanvasEl;
    upper.removeEventListener('wheel', this.onWheel);
    upper.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    this.loadToken += 1;
    this.canvas.dispose();
  }
}

/** 离屏渲染一张标签：dpi 默认 300，保证二维码与文字的打印清晰度；缩略图等只需屏幕清晰时可调低。 */
export async function renderLabelPng(elements, { widthMm, heightMm, values, traceUrlById, traceIdByType, dpi = 300 }) {
  const stage = new StaticCanvas(document.createElement('canvas'), {
    width: toPx(widthMm), height: toPx(heightMm), backgroundColor: '#ffffff', enableRetinaScaling: false,
  });
  try {
    stage.add(...await createObjects(elements, { values, traceUrlById, traceIdByType }));
    return await stage.toDataURL({ format: 'png', multiplier: dpi / 96 });
  } finally {
    stage.dispose();
  }
}
