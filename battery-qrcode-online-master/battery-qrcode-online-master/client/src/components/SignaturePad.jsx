import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Checkbox, Space, message } from 'antd';
import { ClearOutlined, UndoOutlined, UploadOutlined } from '@ant-design/icons';
import { cutOutSignature } from '../../../shared/signatureCutout';
// 样式随组件走：此前写在 serviceAgreement.css 里，只有服务协议面板引入，其它调用方的画布会失去尺寸约束
import './SignaturePad.css';

const STROKE = { color: '#1c2a24', width: 2.6 };
/** 画布固定输出比例，签名图片按同一比例嵌进协议 */
const RATIO = 3;
/** 上传图片按这个像素宽度处理，清晰度足够且 PNG 体积小 */
const IMPORT_WIDTH = 1200;
/** 后端限制签名图 data URL 不超过 40 万字符，这里留出余量；超过时输出会自动缩小 */
const IMPORT_MAX_LENGTH = 330000;
const SIGNATURE_FILE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

const loadImage = (url) => new Promise((resolve, reject) => {
  const image = new Image();
  image.onload = () => resolve(image);
  image.onerror = () => reject(new Error('image load failed'));
  image.src = url;
});

/**
 * 把文件读成 data URL 再加载图片。页面的内容安全策略只放行 data: 来源的图片，
 * 不允许 blob: 地址，所以不能用 URL.createObjectURL。
 */
const readAsDataUrl = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result || ''));
  reader.onerror = () => reject(new Error('file read failed'));
  reader.readAsDataURL(file);
});

/** 上传的图片等比缩进一块工作画布（比例悬殊的图片两侧会留空）。 */
async function readIntoWork(file, canvas) {
  const image = await loadImage(await readAsDataUrl(file));
  const width = Math.max(IMPORT_WIDTH, canvas.width);
  const height = Math.round(width / RATIO);
  const work = document.createElement('canvas');
  work.width = width;
  work.height = height;
  const context = work.getContext('2d', { willReadFrequently: true });
  const scale = Math.min(width / image.width, height / image.height);
  const drawnWidth = Math.max(1, Math.round(image.width * scale));
  const drawnHeight = Math.max(1, Math.round(image.height * scale));
  context.drawImage(image, Math.round((width - drawnWidth) / 2), Math.round((height - drawnHeight) / 2), drawnWidth, drawnHeight);
  return { image, work, context, width, height };
}

/** 抠图：只保留笔迹，裁掉四周后居中放进画布。没有识别到笔迹时返回 null。 */
function buildCutout(source, canvas) {
  const { work, context, width, height } = source;
  const frame = context.getImageData(0, 0, width, height);
  const ink = cutOutSignature(frame);
  if (!ink) return null;
  context.putImageData(frame, 0, 0);
  // 笔迹高度约占画布七成、上下留边，宽度方向最多占九成；与手写签名的观感一致
  const fit = Math.min((height * 0.7) / ink.height, (width * 0.9) / ink.width);
  const targetWidth = Math.max(1, Math.round(ink.width * fit));
  const targetHeight = Math.max(1, Math.round(ink.height * fit));
  const output = document.createElement('canvas');
  output.width = canvas.width;
  output.height = canvas.height;
  output.getContext('2d').drawImage(work, ink.left, ink.top, ink.width, ink.height,
    Math.round((output.width - targetWidth) / 2), Math.round((output.height - targetHeight) / 2), targetWidth, targetHeight);
  return output.toDataURL('image/png');
}

/** 原图：不做任何处理，整张图等比放进画布。 */
function buildOriginal(image, canvas) {
  const fit = Math.min(canvas.width / image.width, canvas.height / image.height);
  const output = document.createElement('canvas');
  output.width = canvas.width;
  output.height = canvas.height;
  const drawnWidth = Math.max(1, Math.round(image.width * fit));
  const drawnHeight = Math.max(1, Math.round(image.height * fit));
  output.getContext('2d').drawImage(image, Math.round((canvas.width - drawnWidth) / 2), Math.round((canvas.height - drawnHeight) / 2), drawnWidth, drawnHeight);
  return output.toDataURL('image/png');
}

/**
 * 输出当前画布的 PNG；带照片背景的原图体积大，超过后端上限时逐步缩小到能保存为止。
 */
function encodeCanvas(canvas) {
  let url = canvas.toDataURL('image/png');
  for (let attempt = 1; url.length > IMPORT_MAX_LENGTH && attempt < 6; attempt += 1) {
    const ratio = 0.75 ** attempt;
    const smaller = document.createElement('canvas');
    smaller.width = Math.max(1, Math.round(canvas.width * ratio));
    smaller.height = Math.max(1, Math.round(canvas.height * ratio));
    smaller.getContext('2d').drawImage(canvas, 0, 0, smaller.width, smaller.height);
    url = smaller.toDataURL('image/png');
  }
  return url;
}

/**
 * 签名板：鼠标或手指在线手写，或上传签名图片（电脑上手写不好看的，可以上传手机拍的签名图片）。
 * 上传后默认自动抠图（只留笔迹），由用户看过效果后决定采用，也可以改用原图。
 * 输出透明背景的 PNG data URL；既没有笔画也没有图片时为空字符串。
 * 笔画用点序列保存，重绘、撤销、清空都不依赖画布上的残留像素。
 */
export default function SignaturePad({ onChange, disabled = false }) {
  const canvasRef = useRef(null);
  const fileRef = useRef(null);
  const strokesRef = useRef([]);
  // 上传的签名图片；画在笔画下面，可以在图片上继续手写补充
  const imageRef = useRef(null);
  const drawingRef = useRef(null);
  const [empty, setEmpty] = useState(true);
  const [strokeCount, setStrokeCount] = useState(0);
  const [importing, setImporting] = useState(false);
  // 上传后是否自动抠图（用户可以在上传前取消，直接用原图）
  const [autoCut, setAutoCut] = useState(true);
  // 本次上传的图片：original 原图、cutout 抠图结果（没识别到笔迹时为 null）、mode 当前用的是哪一份、decided 用户是否已确认
  const [imported, setImported] = useState(null);

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas) return;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    // 按设备像素比绘制，高分屏上笔迹不发虚
    context.scale(canvas.width / canvas.offsetWidth, canvas.height / canvas.offsetHeight);
    if (imageRef.current) context.drawImage(imageRef.current, 0, 0, canvas.offsetWidth, canvas.offsetHeight);
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.strokeStyle = STROKE.color;
    context.lineWidth = STROKE.width;
    for (const stroke of strokesRef.current) {
      context.beginPath();
      stroke.forEach(([x, y], index) => (index ? context.lineTo(x, y) : context.moveTo(x, y)));
      if (stroke.length === 1) {
        const [x, y] = stroke[0];
        context.lineTo(x + 0.1, y);
      }
      context.stroke();
    }
  }, []);

  /** 把当前签名（上传的图片 + 笔画）输出给表单，并同步「是否已签名」状态。 */
  const emit = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const hasInk = strokesRef.current.length > 0 || Boolean(imageRef.current);
    setEmpty(!hasInk);
    onChange?.(hasInk ? encodeCanvas(canvas) : '');
  }, [onChange]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const resize = () => {
      const width = Math.max(1, Math.round(canvas.offsetWidth * window.devicePixelRatio));
      canvas.width = width;
      canvas.height = Math.round(width / RATIO);
      redraw();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [redraw]);

  const pointOf = (event) => {
    const rect = canvasRef.current.getBoundingClientRect();
    return [event.clientX - rect.left, event.clientY - rect.top];
  };
  const start = (event) => {
    if (disabled) return;
    // 捕获指针后，笔画移出画布再移回来仍然连续
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* 个别环境不支持指针捕获，退化为仅画布内书写 */ }
    drawingRef.current = [pointOf(event)];
  };
  const move = (event) => {
    const stroke = drawingRef.current;
    if (!stroke) return;
    stroke.push(pointOf(event));
    redraw();
  };
  const finish = () => {
    if (!drawingRef.current) return;
    strokesRef.current.push(drawingRef.current);
    drawingRef.current = null;
    setStrokeCount(strokesRef.current.length);
    redraw();
    emit();
  };
  const undo = () => {
    strokesRef.current.pop();
    setStrokeCount(strokesRef.current.length);
    redraw();
    emit();
  };
  const clear = () => {
    strokesRef.current = [];
    imageRef.current = null;
    setStrokeCount(0);
    setImported(null);
    redraw();
    emit();
  };

  /** 把本次上传的某一份（抠图 / 原图）显示到画布上，替换之前的图片（已画的笔画保留）。 */
  const showImported = async (next) => {
    const url = next.mode === 'cutout' ? next.cutout : next.original;
    imageRef.current = await loadImage(url);
    setImported(next);
    redraw();
    emit();
  };

  /** 上传签名图片：默认先抠出笔迹给用户看，用户确认后采用；也可以改用原图。 */
  const importImage = async (event) => {
    const file = event.target.files?.[0];
    // 先清空选择，同一张图片重新选择时也能触发 change
    event.target.value = '';
    if (!file) return;
    if (!SIGNATURE_FILE_TYPES.includes(file.type)) {
      message.warning('请上传 PNG、JPG 或 WebP 格式的签名图片');
      return;
    }
    setImporting(true);
    try {
      const source = await readIntoWork(file, canvasRef.current);
      const original = buildOriginal(source.image, canvasRef.current);
      let cutout = null;
      try { cutout = buildCutout(source, canvasRef.current); } catch { /* 抠图失败不影响用原图 */ }
      const mode = autoCut && cutout ? 'cutout' : 'original';
      await showImported({ original, cutout, mode, decided: false });
      if (autoCut && !cutout) message.warning('图片里没有识别出可抠出的笔迹，已按原图加入，可以直接在上面手写补充');
    } catch {
      message.error('签名图片读取失败，请换一张图片重试');
    } finally {
      setImporting(false);
    }
  };

  const acceptCutout = () => showImported({ ...imported, mode: 'cutout', decided: true });
  const useOriginal = () => showImported({ ...imported, mode: 'original', decided: true });

  return (
    <div className="signature-pad">
      <canvas
        ref={canvasRef}
        className="signature-pad-canvas"
        aria-label="签名区域"
        onPointerDown={start} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish} onPointerLeave={finish}
      />
      {empty && <span className="signature-pad-hint">手写签名，或点击下方「上传图片」</span>}
      <input ref={fileRef} type="file" accept={SIGNATURE_FILE_TYPES.join(',')} style={{ display: 'none' }} tabIndex={-1} aria-hidden="true" onChange={importImage} />
      {imported && (
        <div className="signature-import-bar" role="status">
          <span className="signature-import-text">
            {imported.mode === 'cutout'
              ? (imported.decided ? '已采用抠图结果（已去掉背景）' : '已自动抠出笔迹、去掉背景，请确认效果')
              : (imported.decided ? '已改用原图（未抠图）' : '已加入原图（未抠图）')}
          </span>
          {imported.mode === 'cutout' && !imported.decided
            && <Button size="small" type="primary" onClick={acceptCutout}>采用抠图</Button>}
          {imported.mode === 'cutout'
            ? <Button size="small" onClick={useOriginal}>改用原图</Button>
            : imported.cutout && <Button size="small" onClick={acceptCutout}>{imported.decided ? '改用抠图' : '试试抠图'}</Button>}
        </div>
      )}
      <Space className="signature-pad-actions" wrap>
        <Button size="small" icon={<UploadOutlined />} disabled={disabled} loading={importing} onClick={() => fileRef.current?.click()}>上传图片</Button>
        <Checkbox checked={autoCut} disabled={disabled} onChange={(event) => setAutoCut(event.target.checked)}>上传后自动抠图</Checkbox>
        <Button size="small" icon={<UndoOutlined />} disabled={disabled || strokeCount === 0} onClick={undo}>撤销一笔</Button>
        <Button size="small" icon={<ClearOutlined />} disabled={disabled || empty} onClick={clear}>清空</Button>
      </Space>
    </div>
  );
}
