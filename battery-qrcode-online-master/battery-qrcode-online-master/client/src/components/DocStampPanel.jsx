import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Card, Popconfirm, Space, Spin, message } from 'antd';
import { DeleteOutlined, UploadOutlined } from '@ant-design/icons';
import api from '../api';
import { MIN_TRANSPARENT_RATIO, TRANSPARENT_ALPHA, removeBackground, transparentRatioOf } from './docStampBackground.js';
import { useApp } from '../store';
import { DOC_STAMP_MAX_LENGTH } from '../../../shared/docConfig.js';
import './docPrint.css';

/** 电子章接受的图片格式：PNG / WebP / JPG，上传时自动去掉背景（见 docStampBackground.js） */
const STAMP_FILE_TYPES = ['image/png', 'image/webp', 'image/jpeg'];
/** 电子章在声明文件里约 110px 宽，保存时最长边压到这个像素，印刷清晰且体积小 */
const MAX_SIDE = 900;
// 后端限制电子章 data URL 不超过 DOC_STAMP_MAX_LENGTH 个字符，这里留出余量；超过时输出会自动缩小
const MAX_LENGTH = DOC_STAMP_MAX_LENGTH * 0.8;
const loadImage = (url) => new Promise((resolve, reject) => {
  const image = new Image();
  image.onload = () => resolve(image);
  image.onerror = () => reject(new Error('image load failed'));
  image.src = url;
});

/** 把文件读成 data URL 再加载图片：页面的内容安全策略不允许 blob: 地址。 */
const readAsDataUrl = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result || ''));
  reader.onerror = () => reject(new Error('file read failed'));
  reader.readAsDataURL(file);
});

/**
 * 上传的图片 → 电子章 PNG data URL：白底 / 纯色底的自动去掉背景，透明底的去掉印章内部的大块留白
 * （否则电子章盖在签名上时，留白会挡住签名）。然后裁掉四周的空白，必要时缩小到能保存为止。去不掉背景或图片里没有内容时抛错，由调用方提示。
 */
async function buildStamp(file) {
  const image = await loadImage(await readAsDataUrl(file));
  const scale = Math.min(1, MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  let frame = context.getImageData(0, 0, canvas.width, canvas.height);
  if (!removeBackground(frame)) throw new Error('stamp background is not plain');
  context.putImageData(frame, 0, 0);
  frame = context.getImageData(0, 0, canvas.width, canvas.height);
  // 透明像素还是太少，说明背景没有去掉
  if (transparentRatioOf(frame) < MIN_TRANSPARENT_RATIO) throw new Error('stamp background is not plain');
  // 找出不透明内容所在的矩形
  let left = canvas.width;
  let top = canvas.height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < canvas.height; y += 1) {
    for (let x = 0; x < canvas.width; x += 1) {
      if (frame.data[(y * canvas.width + x) * 4 + 3] < TRANSPARENT_ALPHA) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  if (right < 0) throw new Error('stamp is empty');
  // 四周留一点边距，避免印章贴着图片边缘被裁掉
  const pad = Math.round(Math.max(right - left + 1, bottom - top + 1) * 0.04);
  const sx = Math.max(0, left - pad);
  const sy = Math.max(0, top - pad);
  const sw = Math.min(canvas.width, right + 1 + pad) - sx;
  const sh = Math.min(canvas.height, bottom + 1 + pad) - sy;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const ratio = 0.8 ** attempt;
    const output = document.createElement('canvas');
    output.width = Math.max(1, Math.round(sw * ratio));
    output.height = Math.max(1, Math.round(sh * ratio));
    output.getContext('2d').drawImage(canvas, sx, sy, sw, sh, 0, 0, output.width, output.height);
    const url = output.toDataURL('image/png');
    if (url.length <= MAX_LENGTH) return url;
  }
  throw new Error('stamp is too large');
}

/**
 * 已保存的电子章如果印章内部还留着白底（盖在签名上会挡住签名），算出去掉内部留白后的图片；
 * 不需要处理或处理不了时返回空字符串。只计算、不改已保存的电子章，由用户点按钮后再保存。
 */
async function cleanStampInterior(stamp) {
  try {
    const image = await loadImage(stamp);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, image.naturalWidth);
    canvas.height = Math.max(1, image.naturalHeight);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(image, 0, 0);
    const frame = context.getImageData(0, 0, canvas.width, canvas.height);
    const before = transparentRatioOf(frame);
    if (!removeBackground(frame) || transparentRatioOf(frame) - before < 0.01) return '';
    context.putImageData(frame, 0, 0);
    return canvas.toDataURL('image/png');
  } catch {
    return '';
  }
}

/**
 * DoC 声明文件的盖章：企业上传一个透明底的电子章（PNG 图片），全企业的声明文件在落款的签名旁自动盖章。
 * 在这里上传即生效，不需要逐个产品设置；点「取消盖章」后声明文件恢复为只有签名。
 */
export default function DocStampPanel() {
  const { company } = useApp();
  const fileRef = useRef(null);
  const [stamp, setStamp] = useState('');
  // 落款效果示意用的签名：{ name, image }，取签名库里的默认签名；签名库为空时为 null
  const [signature, setSignature] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  // 已保存的电子章里印章内部还留着白底时：去掉内部留白后的图片（空字符串表示不需要处理）
  const [interiorFix, setInteriorFix] = useState('');

  const load = useCallback(async () => {
    if (!company?.id) return;
    setLoading(true);
    try {
      // 落款效果示意用签名库里的默认签名（没有默认签名时用第一个）
      const [data, list] = await Promise.all([
        api.get(`/companies/${company.id}/doc/stamp`, { silent: true }),
        api.get(`/companies/${company.id}/doc/signatures`, { silent: true }).catch(() => []),
      ]);
      const saved = data?.stamp || '';
      setStamp(saved);
      setInteriorFix(saved ? await cleanStampInterior(saved) : '');
      const signatures = Array.isArray(list) ? list : [];
      const sample = signatures.find((item) => item.isDefault && item.signature) || signatures.find((item) => item.signature);
      setSignature(sample ? { name: sample.name, image: sample.signature } : null);
    } catch (error) {
      message.error(error?.friendlyMessage || '电子章加载失败');
    } finally {
      setLoading(false);
    }
  }, [company?.id]);

  useEffect(() => { load(); }, [load]);

  const save = async (next) => {
    setSaving(true);
    try {
      const data = await api.put(`/companies/${company.id}/doc/stamp`, { stamp: next }, { silent: true });
      setStamp(data?.stamp || '');
      setInteriorFix('');
      message.success(data?.message || (next ? '电子章已保存' : '已取消盖章'));
    } catch (error) {
      message.error(error?.friendlyMessage || '保存失败，请重试');
    } finally {
      setSaving(false);
    }
  };

  const upload = async (event) => {
    const file = event.target.files?.[0];
    // 先清空选择，同一张图片重新选择时也能触发 change
    event.target.value = '';
    if (!file) return;
    if (!STAMP_FILE_TYPES.includes(file.type)) {
      message.warning('请上传 PNG、WebP 或 JPG 图片');
      return;
    }
    setSaving(true);
    let next = '';
    try {
      next = await buildStamp(file);
    } catch (error) {
      setSaving(false);
      if (error?.message === 'stamp is not transparent' || error?.message === 'stamp background is not plain') message.error('没能自动去掉背景：请上传白底或纯色底的图片，印章四周留出空白、不要贴边；背景杂乱的图片请先处理成透明底的 PNG 再上传');
      else if (error?.message === 'stamp is empty') message.error('这张图片里没有内容，请换一张');
      else if (error?.message === 'stamp is too large') message.error('电子章图片太大，请换一张较小的图片');
      else message.error('电子章图片读取失败，请换一张图片重试');
      return;
    }
    await save(next);
  };

  return (
    <div className="doc-stamp-panel">
      <div className="doc-config-toolbar">
        <div>
          <h3 className="doc-signatures-title">电子章</h3>
          <p className="form-hint">上传企业的电子章后，全企业的声明文件默认都会在落款处把电子章盖在签名上，不需要逐个产品设置；个别产品不需要盖章时，在产品编辑页「声明文件签名」下方关闭「声明文件盖章」即可。透明底的 PNG / WebP 直接使用；白底或纯色底的图片（如 JPG、盖章扫描件）会自动去掉背景（包括圆章内部的留白，电子章盖在签名上时不会挡住签名），请让印章四周留出空白、不要贴边。</p>
        </div>
        <Space>
          {stamp && (
            <Popconfirm title="取消盖章？" description="取消后所有声明文件落款处不再显示电子章，签名不受影响。"
              okText="取消盖章" cancelText="再想想" onConfirm={() => save('')}>
              <Button danger icon={<DeleteOutlined />} disabled={saving}>取消盖章</Button>
            </Popconfirm>
          )}
          <Button type="primary" icon={<UploadOutlined />} loading={saving} onClick={() => fileRef.current?.click()}>
            {stamp ? '更换电子章' : '上传电子章'}
          </Button>
        </Space>
      </div>
      <input ref={fileRef} type="file" accept={STAMP_FILE_TYPES.join(',')} style={{ display: 'none' }} tabIndex={-1} aria-hidden="true" onChange={upload} />
      <Spin spinning={loading}>
        <Card>
          <div className="doc-stamp-layout">
            <div className="doc-stamp-field">
              <div className="doc-stamp-label">电子章图片</div>
              <div className="doc-stamp-preview">
                {stamp
                  ? <img src={stamp} alt="企业电子章" />
                  : <span className="muted">{saving ? '正在处理图片…' : '还没有上传电子章，点右上角「上传电子章」'}</span>}
              </div>
              {interiorFix && (
                <div className="doc-stamp-fix">
                  <span className="form-hint">这枚电子章的印章内部还有白底，盖在签名上会挡住签名。</span>
                  <Button size="small" loading={saving} onClick={() => save(interiorFix)}>去掉印章内部的白底</Button>
                </div>
              )}
            </div>
            <div className="doc-stamp-field">
              <div className="doc-stamp-label">落款效果</div>
              {/* 与声明文件的落款同一套样式：签名取签名库的默认签名，电子章压在签名上面 */}
              <div className="doc-stamp-sample">
                <div className={`doc-sign-ink${stamp ? ' doc-sign-ink-stamped' : ''}`}>
                  {signature?.image
                    ? <img className="doc-signature" src={signature.image} alt="" />
                    : <p className="doc-signature-missing">（签名）</p>}
                  {stamp && <img className="doc-stamp" src={stamp} alt="" />}
                </div>
                <p>姓名: <b>{signature?.name || '签署人姓名'}</b>　签署地点: 深圳　签署日期: 2026-12-11</p>
                <p className="doc-stamp-sample-note">
                  {signature
                    ? `签名取签名库里的默认签名「${signature.name}」，实际落款以各产品选用的签名为准。`
                    : '签名库里还没有签名，实际落款处显示产品选用的签名图片。'}
                </p>
              </div>
            </div>
          </div>
        </Card>
      </Spin>
    </div>
  );
}
