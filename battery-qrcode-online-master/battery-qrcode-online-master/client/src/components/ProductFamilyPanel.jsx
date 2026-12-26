import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Checkbox, Dropdown, Form, Image, Input, Modal, Radio, Select, Space, Spin, Switch, Table, Tabs, Tag, Tooltip, Typography, message } from 'antd';
import { CopyOutlined, DeleteOutlined, DownOutlined, DownloadOutlined, EditOutlined, EyeOutlined, FileTextOutlined, LinkOutlined, PlusOutlined, PrinterOutlined, ProfileOutlined, QrcodeOutlined, ReloadOutlined, SendOutlined, TagsOutlined, TeamOutlined, ThunderboltOutlined, TranslationOutlined, UndoOutlined, UnorderedListOutlined } from '@ant-design/icons';
import api from '../api';
import IconTooltip from './IconTooltip';
import TranslationProgress from './TranslationProgress';
import SelectMenu from './SelectMenu';
import LabelPrintModal from './label/LabelPrintModal';
import { can } from '../store';
import useStickyTab from '../utils/useStickyTab';

const statusMap = { draft: ['default', '草稿'], pending: ['processing', '待发布'], published: ['success', '已发布'] };
const typeMap = { batch: '批次', model: '型号', order: '客户单号', serial: '序列号' };
// 随码字段（随这张二维码保存，公开页覆盖产品档案的共享值）
const TRACE_META_LABELS = { batchNo: '批次', customerOrderNo: '订单号', manufacturingDate: '生产日期', serialNo: '序列号' };
const TRACE_INFO_KEYS = new Set(Object.keys(TRACE_META_LABELS));
/** 二维码的产品/随码信息取值：这张码自己保存的随码值优先，其次取所属产品档案值。 */
const traceInfoValue = (row, key) => String(row?.meta?.[key] || row?.[key] || '').trim();
// 生成二维码逐张码明细：每个字段一个独立输入框，第一列为主追溯值列（随维度变化），其余为随码字段
const TRACE_DIMENSION_FIELD = { model: null, batch: 'batchNo', order: 'customerOrderNo', serial: 'serialNo' };
const TRACE_FIELDS = {
  batchNo: { label: '批次号', placeholder: '如 20261103' },
  manufacturingDate: { label: '生产日期', placeholder: '如 2026-11-03' },
  serialNo: { label: '序列号', placeholder: '可填范围，如 SN0001~SN0010' },
  customerOrderNo: { label: '客户单号', placeholder: '如 PO-001' },
};
// 各维度展示的字段列（第一列是必填的主追溯值列）
const TRACE_COLUMNS_BY_TYPE = {
  model: ['batchNo', 'manufacturingDate', 'serialNo', 'customerOrderNo'],
  batch: ['batchNo', 'manufacturingDate', 'serialNo', 'customerOrderNo'],
  order: ['customerOrderNo', 'batchNo', 'manufacturingDate', 'serialNo'],
  serial: ['serialNo', 'batchNo', 'manufacturingDate', 'customerOrderNo'],
};
let traceRowSeed = 0;
const newTraceRow = () => ({ key: `row-${++traceRowSeed}`, batchNo: '', manufacturingDate: '', serialNo: '', customerOrderNo: '' });
const time = (value) => String(value || '').replace('T', ' ').slice(0, 16) || '—';
const productLabel = (item, suffix = '') => `${item.internalName || item.productName || item.model}${suffix}`;
const compareText = (a, b) => String(a || '').localeCompare(String(b || ''), 'zh-CN', { numeric: true });
/** 二维码下方展示的紧凑链接：去掉协议，保留「域名/路径」，过长时中间省略。 */
const compactUrl = (url) => {
  const text = String(url || '').replace(/^https?:\/\//, '');
  return text.length > 34 ? `${text.slice(0, 30)}…` : text;
};
/** 二维码所属产品的可读名称，用于排序与筛选项（对内命名可能重复，带上客户名称、产品名和型号区分）。 */
const traceProductLabel = (row) => {
  const role = row.isParent ? '主产品' : '子产品';
  const parts = [row.internalName || '未命名'];
  // 默认命名就是「主产品」时不再重复追加角色标签
  if (row.internalName !== role) parts.push(role);
  if (row.customerName) parts.push(`客户：${row.customerName}`);
  return [...parts, row.productName, row.model].filter(Boolean).join(' · ');
};

const QR_INFO_FONT = "'PingFang SC','Hiragino Sans GB','Microsoft YaHei',Arial,sans-serif";
/** 携带信息的排版选项：position = 信息相对二维码的位置，align = 文字对齐方式。 */
export const QR_INFO_POSITIONS = [
  { value: 'bottom', label: '下方' },
  { value: 'top', label: '上方' },
  { value: 'right', label: '右侧' },
  { value: 'left', label: '左侧' },
];
export const QR_INFO_ALIGNS = [
  { value: 'left', label: '左对齐' },
  { value: 'center', label: '居中' },
  { value: 'right', label: '右对齐' },
];
const QR_INFO_LAYOUT_KEY = 'bp_qr_info_layout';
const readInfoLayout = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(QR_INFO_LAYOUT_KEY) || 'null') || {};
    return {
      position: QR_INFO_POSITIONS.some((item) => item.value === saved.position) ? saved.position : 'bottom',
      align: QR_INFO_ALIGNS.some((item) => item.value === saved.align) ? saved.align : 'center',
    };
  } catch { return { position: 'bottom', align: 'center' }; }
};
/**
 * 「携带信息的二维码」：二维码 + 对内命名 / 产品型号 / 追溯值 / 链接等信息合成一张 PNG。
 * 信息可排在二维码的上 / 下 / 左 / 右，文字可左 / 中 / 右对齐；文字超出可用宽度时自动缩小字号。
 * 上下：文字区与二维码等宽；左右：文字区按最长一行自适应宽度，文字从顶部开始排。
 * @param options.labelMode 字段标签语言：英文用半角冒号，其余用全角冒号
 */
export async function composeQrWithInfo(dataUrl, lines, layout = {}, { labelMode = 'zh' } = {}) {
  const position = QR_INFO_POSITIONS.some((item) => item.value === layout.position) ? layout.position : 'bottom';
  const align = QR_INFO_ALIGNS.some((item) => item.value === layout.align) ? layout.align : 'center';
  const image = await new Promise((resolve, reject) => {
    // 本文件顶部导入的 Image 是 antd 组件，这里需要的是浏览器原生图片对象
    const picture = new window.Image();
    picture.onload = () => resolve(picture);
    picture.onerror = () => reject(new Error('二维码图片加载失败'));
    picture.src = dataUrl;
  });
  const qrWidth = image.naturalWidth || 640;
  const qrHeight = image.naturalHeight || qrWidth;
  const pad = Math.round(qrWidth * 0.07);
  const base = Math.round(qrWidth * 0.045);
  const lineHeight = Math.round(base * 1.7);
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  canvas.width = qrWidth;
  canvas.height = qrHeight;
  const side = position === 'left' || position === 'right';
  // 左右布局时文字区最宽不超过二维码宽度，再宽就缩小字号
  const maxTextWidth = qrWidth - pad * 2;
  const fitText = (text) => {
    let size = base;
    context.font = `500 ${size}px ${QR_INFO_FONT}`;
    while (size > base * 0.4 && context.measureText(text).width > maxTextWidth) {
      size -= 1;
      context.font = `500 ${size}px ${QR_INFO_FONT}`;
    }
    return { size, width: context.measureText(text).width };
  };
  const separator = labelMode === 'en' ? ': ' : '：';
  const rows = lines
    .map(({ label, value }) => (value ? { text: label ? `${label}${separator}${value}` : String(value) } : null))
    .filter((item) => item.text)
    .map((item) => ({ ...item, ...fitText(item.text) }));
  const blockHeight = rows.length * lineHeight;
  // 文字区（text）与二维码（qr）在画布中的位置
  let qr = { x: 0, y: 0 };
  let text = { x: 0, y: 0, w: qrWidth };
  if (!side) {
    if (position === 'top') {
      canvas.height = pad + blockHeight + qrHeight;
      text.y = pad; qr = { x: 0, y: pad + blockHeight };
    } else {
      canvas.height = qrHeight + blockHeight + pad;
      qr = { x: 0, y: 0 }; text.y = qrHeight;
    }
  } else {
    const textWidth = Math.min(maxTextWidth, Math.max(...rows.map((row) => row.width), 0)) + pad * 2;
    canvas.width = qrWidth + textWidth;
    canvas.height = Math.max(qrHeight, blockHeight + pad);
    text = { x: position === 'left' ? 0 : qrWidth, y: pad / 2, w: textWidth };
    qr = { x: position === 'left' ? textWidth : 0, y: 0 };
  }
  if (!rows.length) {
    // 没有可排的文字时退回纯二维码
    canvas.width = qrWidth; canvas.height = qrHeight;
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, qrWidth, qrHeight);
    context.drawImage(image, 0, 0);
    return canvas.toDataURL('image/png');
  }
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, qr.x, qr.y);
  context.textBaseline = 'middle';
  context.fillStyle = '#14251d';
  const textX = align === 'left' ? text.x + pad : align === 'right' ? text.x + text.w - pad : text.x + text.w / 2;
  context.textAlign = align;
  rows.forEach((row, index) => {
    context.font = `500 ${row.size}px ${QR_INFO_FONT}`;
    context.fillText(row.text, textX, text.y + lineHeight * (index + 0.5));
  });
  return canvas.toDataURL('image/png');
}

/** 「携带信息二维码」可勾选的信息项；默认全选，勾选结果记在本地，下次沿用。labels = 各项前面的字段标签（中文 / 英文）。 */
export const QR_INFO_FIELDS = [
  { key: 'internalName', label: '对内命名', labels: { zh: '对内命名', en: 'Internal name' } },
  { key: 'productName', label: '产品名称', labels: { zh: '产品名称', en: 'Product name' } },
  { key: 'model', label: '产品型号', labels: { zh: '产品型号', en: 'Model' } },
  { key: 'traceValue', label: '追溯值', labels: { zh: '追溯值', en: 'Trace no.' } },
  { key: 'url', label: '链接', labels: { zh: '', en: '' } },
];
/** 字段标签的显示方式：中文 / 英文 / 不显示（只印值）。 */
export const QR_INFO_LABEL_MODES = [
  { value: 'zh', label: '中文' },
  { value: 'en', label: '英文' },
  { value: 'none', label: '不显示' },
];
const QR_INFO_LABEL_MODE_KEY = 'bp_qr_info_label_mode';
const readInfoLabelMode = () => {
  try {
    const saved = localStorage.getItem(QR_INFO_LABEL_MODE_KEY);
    return QR_INFO_LABEL_MODES.some((item) => item.value === saved) ? saved : 'zh';
  } catch { return 'zh'; }
};
/** 追溯值前缀里的维度名（批次 / 型号 / 客户单号）按标签语言给出；标签不显示时同样省略。 */
const traceTypeLabel = (type, labelMode) => {
  if (labelMode === 'none') return '';
  const names = labelMode === 'en'
    ? { batch: 'Batch', model: 'Model', order: 'Order no.' }
    : typeMap;
  return names[type] || (labelMode === 'en' ? String(type || '') : type);
};
const QR_INFO_FIELDS_KEY = 'bp_qr_info_fields';
const readInfoFields = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(QR_INFO_FIELDS_KEY) || 'null');
    const valid = Array.isArray(saved) && saved.filter((key) => QR_INFO_FIELDS.some((item) => item.key === key));
    if (valid?.length) return QR_INFO_FIELDS.map((item) => item.key).filter((key) => valid.includes(key));
  } catch { /* 本地存储不可用时用默认值 */ }
  return QR_INFO_FIELDS.map((item) => item.key);
};
/**
 * 按勾选项生成二维码下方的文字行（没有内容的项自动跳过；链接单独一行不带标签）。
 * @param labelMode 字段标签显示方式：zh 中文 / en 英文 / none 不显示（只印值）
 */
export const qrInfoLines = (record, fields, labelMode = 'zh') => {
  const labelOf = (item) => (labelMode === 'none' ? '' : (item.labels[labelMode] ?? item.labels.zh));
  const type = traceTypeLabel(record.type, labelMode);
  return QR_INFO_FIELDS
    .filter((item) => fields.includes(item.key))
    .map((item) => {
      switch (item.key) {
        case 'internalName': return { label: labelOf(item), value: record.internalName || (labelMode === 'en' ? 'Unnamed' : '未命名') };
        case 'productName': return { label: labelOf(item), value: record.productName };
        case 'model': return { label: labelOf(item), value: record.model };
        case 'traceValue': return { label: labelOf(item), value: record.traceValue ? (type ? `${type} · ${record.traceValue}` : record.traceValue) : '' };
        case 'url': return { value: record.url };
        default: return null;
      }
    })
    .filter(Boolean);
};

/** 产品列表展开面板：管理同一产品下各客户的子产品，以及整族产品的发布二维码。 */
export default function ProductFamilyPanel({ parent, company, refreshSignal = 0, onEdit, onPreview, onChanged }) {
  const [family, setFamily] = useState({ children: [], traces: [] });
  const [loading, setLoading] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [internalName, setInternalName] = useState('');
  const [addCustomerName, setAddCustomerName] = useState('');
  // 子产品视图：null = 自动（有客户名称就按客户分组，否则平铺）；'customer' 按客户名称 / 'internal' 按对内命名 / 'flat' 平铺
  const [childView, setChildView] = useState(null);
  // 勾选子产品统一设置客户名称：selectedChildKeys 存子产品 id，跨分组展开保持选中
  const [selectedChildKeys, setSelectedChildKeys] = useState([]);
  const [customerModalOpen, setCustomerModalOpen] = useState(false);
  const [customerModalValue, setCustomerModalValue] = useState('');
  const [customerSaving, setCustomerSaving] = useState(false);
  // 展开的客户分组 key
  const [expandedCustomerKeys, setExpandedCustomerKeys] = useState([]);
  // 「关联已有产品」弹窗：勾选存量主产品转成子产品
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkLoading, setLinkLoading] = useState(false);
  const [linking, setLinking] = useState(false);
  const [linkCandidates, setLinkCandidates] = useState([]);
  const [linkKeyword, setLinkKeyword] = useState('');
  const [linkSelected, setLinkSelected] = useState([]);
  const [traceOpen, setTraceOpen] = useState(false);
  // 生成二维码弹窗打开时预选的产品（子产品展开列表的「添加二维码」入口会带上对应子产品）
  const [traceInitProductId, setTraceInitProductId] = useState(null);
  // 子产品行展开状态（点击整行展开，与主产品列表一致）
  const [expandedChildKeys, setExpandedChildKeys] = useState([]);
  // 发布二维码列表的所属产品筛选：全部 / 主产品 / 某个子产品
  const [traceProductFilter, setTraceProductFilter] = useState('all');
  // 二维码 / 子产品各自的状态筛选：正常 / 已删除（回收站），切换后重新拉取展开面板
  const [traceStatus, setTraceStatus] = useState('active');
  const [childStatus, setChildStatus] = useState('active');
  const [traceForm] = Form.useForm();
  const [traceValueOptions, setTraceValueOptions] = useState([]);
  // 逐张码明细：每行是一张二维码，各字段独立输入框；序列号可填范围文本（如 SN0001~SN0010），不自动展开
  const [traceRows, setTraceRows] = useState(() => [newTraceRow()]);
  const [ensuring, setEnsuring] = useState(false);
  // 「主动翻译」：正在提交的单个子产品 / 「翻译全部子产品」按钮提交中（翻译本身在后台队列执行）
  const [translatingId, setTranslatingId] = useState(null);
  const [translatingAll, setTranslatingAll] = useState(false);
  const [qrImages, setQrImages] = useState({});
  const [qr, setQr] = useState(null);
  // 正在「打印标签」弹窗里操作的二维码
  const [printTrace, setPrintTrace] = useState(null);
  // 「下载携带信息二维码」弹窗：勾选要附在二维码下方的信息，勾选结果本地记忆
  const [infoDownload, setInfoDownload] = useState(null);
  const [infoFields, setInfoFields] = useState(readInfoFields);
  const [infoLayout, setInfoLayout] = useState(readInfoLayout);
  // 字段标签显示方式：中文 / 英文 / 不显示，同样记在本地
  const [infoLabelMode, setInfoLabelMode] = useState(readInfoLabelMode);
  const [infoPreview, setInfoPreview] = useState({ dataUrl: '', loading: false, error: '' });

  const load = useCallback(async () => {
    setLoading(true);
    try { setFamily(await api.get(`/products/${parent.id}/family`, { params: { traceStatuses: traceStatus, childStatuses: childStatus }, silent: true })); }
    catch (error) { message.error(error?.friendlyMessage || '加载子产品信息失败'); }
    finally { setLoading(false); }
  }, [parent.id, refreshSignal, traceStatus, childStatus]);
  useEffect(() => { void load(); }, [load]);
  // 子产品在后台翻译时每 2 秒刷新一次翻译状态；只更新子产品列表，不触发表格加载动画，二维码列表不重复渲染
  const childrenTranslating = family.children.some((row) => ['pending', 'running'].includes(row.translationStatus));
  useEffect(() => {
    if (!childrenTranslating) return undefined;
    const timer = setInterval(async () => {
      try {
        const latest = await api.get(`/products/${parent.id}/family`, { params: { traceStatuses: traceStatus, childStatuses: childStatus }, silent: true });
        setFamily((current) => ({ ...current, children: latest.children }));
      } catch { /* 进度刷新失败时保留当前状态，下一次继续 */ }
    }, 2000);
    return () => clearInterval(timer);
  }, [childrenTranslating, parent.id, traceStatus, childStatus]);

  // 携带信息二维码的实时预览：打开弹窗或勾选变化时重新合成
  useEffect(() => {
    const record = infoDownload;
    if (!record) { setInfoPreview({ dataUrl: '', loading: false, error: '' }); return undefined; }
    let cancelled = false;
    setInfoPreview((current) => ({ ...current, loading: true, error: '' }));
    const build = async () => {
      try {
        const shortKey = record.shortLink ? shortRowId(record.id) : null;
        const dataUrl = qrImages[shortKey || record.id] || (await api.get(shortKey ? `/traces/${record.id}/short-qrcode` : `/traces/${record.id}/qrcode`, { silent: true })).dataUrl;
        const preview = await composeQrWithInfo(dataUrl, qrInfoLines(record, infoFields, infoLabelMode), infoLayout, { labelMode: infoLabelMode });
        if (!cancelled) setInfoPreview({ dataUrl: preview, loading: false, error: '' });
      } catch (error) {
        if (!cancelled) setInfoPreview({ dataUrl: '', loading: false, error: error?.message || '预览生成失败' });
      }
    };
    void build();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [infoDownload, infoFields, infoLayout, infoLabelMode, qrImages]);

  // 列表缩略图：一次批量生成，只请求尚未缓存的二维码，刷新不会重复渲染
  useEffect(() => {
    const pending = family.traces.filter((row) => !row.deletedAt).map((row) => row.id).filter((id) => !qrImages[id]);
    if (!pending.length) return undefined;
    let cancelled = false;
    api.post('/traces/qrcodes', { ids: pending }, { silent: true })
      .then((result) => {
        if (cancelled) return;
        const items = result.items || [];
        if (!items.length) return;
        setQrImages((current) => ({ ...current, ...Object.fromEntries(items.map((item) => [item.id, item.dataUrl])) }));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [family.traces, qrImages]);

  // 短链二维码：每张二维码各自开启，图片按二维码单独生成，并排显示在开启短链的那张普通二维码旁边
  const shortRowId = (traceId) => `short-${traceId}`;
  const shortLinkTraceIds = useMemo(() => family.traces.filter((row) => row.shortUrl && !row.deletedAt).map((row) => row.id), [family.traces]);
  useEffect(() => {
    if (!shortLinkTraceIds.length) return undefined;
    let cancelled = false;
    shortLinkTraceIds
      .filter((id) => !qrImages[shortRowId(id)])
      .forEach((id) => {
        api.get(`/traces/${id}/short-qrcode`, { params: { format: 'png' }, silent: true })
          .then((data) => {
            if (cancelled) return;
            setQrImages((current) => ({ ...current, [shortRowId(id)]: data.dataUrl }));
          })
          .catch(() => {});
      });
    return () => { cancelled = true; };
    // qrImages 只用来判断是否已缓存，不作为依赖，避免每次写入都重新请求
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shortLinkTraceIds]);

  const refresh = async () => { await load(); onChanged?.(); };

  /** 列表页直接开关某一张二维码的短链二维码：同一产品的多张二维码各自独立，保存后实时生效。 */
  const [shortLinkSaving, setShortLinkSaving] = useState({});
  const toggleShortLink = async (row, enabled) => {
    setShortLinkSaving((current) => ({ ...current, [row.id]: true }));
    try {
      await api.put(`/traces/${row.id}/short-link`, { enabled }, { silent: true });
      message.success(enabled ? `已开启${typeMap[row.type] || ''}二维码「${row.traceValue}」的短链二维码` : `已关闭${typeMap[row.type] || ''}二维码「${row.traceValue}」的短链二维码`);
      await refresh();
    } catch (error) {
      message.error(error?.friendlyMessage || '短链二维码设置失败');
    } finally {
      setShortLinkSaving((current) => { const next = { ...current }; delete next[row.id]; return next; });
    }
  };

  const addChild = async () => {
    const name = internalName.trim();
    if (!name) { message.warning('请填写子产品的对内命名'); return; }
    setAdding(true);
    try {
      const result = await api.post(`/products/${parent.id}/children`, { internalName: name, customerName: addCustomerName.trim() });
      message.success(result.message || '子产品已添加');
      setAddOpen(false); setInternalName(''); setAddCustomerName('');
      await refresh();
      onEdit?.(result.id);
    } finally { setAdding(false); }
  };

  /** 勾选子产品统一设置客户名称：留空则清空客户名称（归入未设置客户分组）。 */
  const submitCustomerName = async () => {
    if (!selectedChildKeys.length) { message.warning('请先勾选需要设置客户名称的子产品'); return; }
    setCustomerSaving(true);
    try {
      const result = await api.post(`/products/${parent.id}/children/set-customer`, {
        ids: selectedChildKeys,
        customerName: customerModalValue.trim(),
      });
      message.success(result.message || '已设置客户名称');
      setCustomerModalOpen(false);
      setCustomerModalValue('');
      setSelectedChildKeys([]);
      await refresh();
    } finally { setCustomerSaving(false); }
  };

  const publishChild = (row) => Modal.confirm({
    title: `发布子产品「${productLabel(row)}」？`,
    content: '将按该子产品当前内容更新它自己的公开档案。首次发布会自动按型号生成一张二维码；已有二维码会立即展示新内容，无需重新生成。',
    okText: '直接发布',
    onOk: async () => {
      const result = await api.post(`/products/${row.id}/publish`, {});
      message.success(result.message || '已发布');
      await refresh();
    },
  });

  /** 单个子产品主动翻译：与主产品列表行上的「主动翻译」相同，按该子产品自己的中文内容全量重翻。 */
  const translateChild = (row) => Modal.confirm({
    title: `重新翻译子产品「${productLabel(row)}」的多语言内容？`,
    content: '将按该子产品当前的中文内容在后台重新翻译其余 24 种语言并覆盖现有译文，不会跳过已翻译的语言和字段；上传的认证文件如果文件名是中文，会一并翻译成英文展示名。'
      + '已人工填写的英文会保留。'
      + (row.status === 'published' && row.reviewStatus !== 'approved'
        ? '该子产品有未发布修改，翻译完成后需重新发布，公开页才会更新。'
        : '已发布的子产品翻译完成后自动更新公开页。'),
    okText: '开始翻译',
    cancelText: '取消',
    onOk: async () => {
      setTranslatingId(row.id);
      try {
        const result = await api.post(`/products/${row.id}/translate`, {}, { silent: true });
        message.success(result.message || '已开始翻译');
        await load();
      } catch (error) {
        message.error(error?.friendlyMessage || error?.message || '翻译失败');
      } finally {
        setTranslatingId(null);
      }
    },
  });

  /** 翻译全部子产品：各自按自己的中文内容全量重翻，在后台队列里依次执行；主产品不包含在内。 */
  const translateAllChildren = () => {
    Modal.confirm({
      title: `翻译「${productLabel(parent)}」名下的全部 ${family.children.length} 个子产品？`,
      content: '每个子产品有自己的一份译文，主产品重新翻译后子产品不会跟着更新。'
        + `将按各个子产品当前的内容在后台重新翻译其余 24 种语言并覆盖现有译文（含附件的英文文件名），已人工填写的英文会保留。`
        + '子产品在队列里依次翻译，内容与其它产品相同的部分会命中翻译缓存，不重复计费。'
        + (family.children.some((row) => row.status === 'published' && row.reviewStatus !== 'approved')
          ? '有未发布修改的子产品，翻译完成后需重新发布，公开页才会更新。'
          : '已发布的子产品翻译完成后自动更新公开页。'),
      okText: '开始翻译',
      cancelText: '取消',
      onOk: async () => {
        setTranslatingAll(true);
        try {
          const result = await api.post(`/products/${parent.id}/children/translate`, {}, { silent: true });
          message.success(result.message || '已加入后台翻译队列');
          await load();
        } catch (error) {
          message.error(error?.friendlyMessage || error?.message || '翻译失败');
        } finally {
          setTranslatingAll(false);
        }
      },
    });
  };

  const removeChild = (row) => Modal.confirm({
    title: `把子产品「${productLabel(row)}」移入回收站？`,
    content: `该子产品的 ${Number(row.traceCount) || 0} 张二维码、附件与访问统计都会保留，公开档案立即关闭；可在状态筛选的「已删除」里恢复。`,
    okText: '移入回收站', okButtonProps: { danger: true },
    onOk: async () => { await api.delete(`/products/${row.id}`); message.success('子产品已移入回收站'); await refresh(); },
  });

  const restoreChild = (row) => Modal.confirm({
    title: `恢复子产品「${productLabel(row)}」？`,
    content: '恢复后原公开档案与二维码重新生效；主产品需处于正常状态。',
    okText: '恢复',
    onOk: async () => {
      try {
        const result = await api.post(`/products/${row.id}/restore`);
        message.success(result.message || '子产品已恢复');
        await refresh();
      } catch (error) { message.error(error?.friendlyMessage || '恢复失败'); }
    },
  });

  /** 关联已有产品：候选为本企业其它主产品，勾选后连同它们各自的子产品一起转成本产品的子产品。 */
  const openLink = async () => {
    setLinkKeyword(''); setLinkSelected([]); setLinkOpen(true);
    setLinkLoading(true);
    try { setLinkCandidates((await api.get(`/products/${parent.id}/children/candidates`)).items || []); }
    catch (error) { message.error(error?.friendlyMessage || '加载可关联的产品失败'); }
    finally { setLinkLoading(false); }
  };
  const linkVisible = useMemo(() => {
    const keyword = linkKeyword.trim().toLowerCase();
    if (!keyword) return linkCandidates;
    return linkCandidates.filter((row) => [row.internalName, row.productName, row.model, row.batchNo, row.customerOrderNo]
      .some((value) => String(value || '').toLowerCase().includes(keyword)));
  }, [linkCandidates, linkKeyword]);
  const linkSubmit = async () => {
    if (!linkSelected.length) { message.warning('请勾选要关联的产品'); return; }
    setLinking(true);
    try {
      const result = await api.post(`/products/${parent.id}/children/attach`, { productIds: linkSelected });
      message.success(result.message || '已关联');
      setLinkOpen(false);
      await refresh();
    } finally { setLinking(false); }
  };
  const addChildMenu = {
    items: [
      { key: 'create', icon: <PlusOutlined />, label: '新建子产品', title: '以主产品当前内容为模板复制一份新草稿' },
      { key: 'link', icon: <LinkOutlined />, label: '关联已有产品', title: '把存量的主产品转成本产品的子产品' },
    ],
    onClick: ({ key }) => (key === 'link' ? void openLink() : setAddOpen(true)),
  };

  // 草稿产品也能提前签发二维码（用于提前印制）：二维码只记录维度值，
  // 发布前扫码提示「尚未发布」，发布后链接自动指向公开快照，无需重新生成。
  const productOption = (row, role) => ({
    ...row,
    label: productLabel(row, `（${role}${row.status === 'published' ? '' : ' · 草稿'}）`),
  });
  const selectableProducts = [
    productOption({ id: parent.id, model: parent.model, batchNo: parent.batchNo, customerOrderNo: parent.customerOrderNo, internalName: parent.internalName, productName: parent.productName, status: parent.status }, '主产品'),
    ...family.children.map((row) => productOption(row, '子产品')),
  ];
  // 发布二维码的所属产品筛选：按客户名称 / 按对内命名分组，均支持搜索客户名称
  const childSelectableProducts = selectableProducts.filter((item) => Number(item.id) !== Number(parent.id));
  const traceCustomerOptions = (() => {
    const counts = new Map();
    for (const item of childSelectableProducts) {
      const name = String(item.customerName || '').trim();
      if (!name) continue;
      counts.set(name, (counts.get(name) || 0) + 1);
    }
    return [...counts.entries()]
      .sort(([a], [b]) => compareText(a, b))
      .map(([name, count]) => ({ value: `customer:${name}`, label: `${name}（${count} 个子产品）` }));
  })();
  const traceProductOptions = [
    { value: 'all', label: '全部产品' },
    { value: 'parent', label: '仅主产品' },
    ...(traceCustomerOptions.length ? [{ label: '按客户名称', options: traceCustomerOptions }] : []),
    ...(childSelectableProducts.length ? [{
      label: '按对内命名',
      options: childSelectableProducts.map((item) => ({
        value: item.id,
        label: `${item.internalName || '未命名'}${item.customerName ? `（客户：${item.customerName}）` : ''}`,
      })),
    }] : []),
  ];
  const watchedType = Form.useWatch('type', traceForm);
  const watchedProduct = Form.useWatch('productId', traceForm);

  /** 打开「生成二维码」并预选产品（子产品二维码列表的「添加二维码」入口）。 */
  const openTraceFor = (productId) => {
    setTraceInitProductId(productId || null);
    setTraceRows([newTraceRow()]);
    setTraceOpen(true);
  };
  useEffect(() => {
    const item = selectableProducts.find((row) => row.id === watchedProduct);
    if (!item || !watchedType) { setTraceValueOptions([]); return undefined; }
    let cancelled = false;
    // 候选值来自产品默认值 + 该产品该维度已生成的二维码，作为主追溯值输入框的候选项
    const loadValues = async () => {
      let values = [];
      try {
        const result = await api.get('/traces/values', { params: { productId: item.id, type: watchedType }, silent: true });
        values = result.values || [];
      } catch {
        const fallback = watchedType === 'model' ? item.model : watchedType === 'batch' ? item.batchNo : watchedType === 'serial' ? item.serialNo : item.customerOrderNo;
        values = fallback ? [fallback] : [];
      }
      if (cancelled) return;
      setTraceValueOptions(values);
      // 用默认值预填第一行的主追溯值（已有手动输入不覆盖）
      const primary = TRACE_DIMENSION_FIELD[watchedType];
      if (primary && values[0]) {
        setTraceRows((rows) => rows.map((row, index) => (index === 0 && !row[primary] ? { ...row, [primary]: values[0] } : row)));
      }
    };
    void loadValues();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watchedType, watchedProduct, family.children]);

  const changeTraceRow = (key, field, value) => {
    setTraceRows((rows) => rows.map((row) => (row.key === key ? { ...row, [field]: value } : row)));
  };

  const generateTrace = async () => {
    const values = await traceForm.validateFields();
    const primary = TRACE_DIMENSION_FIELD[values.type];
    // 每行一张码：主追溯值列写入 trace_value，其余列作为随码字段（meta），公开页覆盖产品档案对应字段
    const lines = traceRows.map((row) => ({
      traceValue: primary ? String(row[primary] || '').trim() : '',
      batchNo: String(row.batchNo || '').trim(),
      manufacturingDate: String(row.manufacturingDate || '').trim(),
      serialNo: String(row.serialNo || '').trim(),
      customerOrderNo: String(row.customerOrderNo || '').trim(),
    }));
    // 型号维度固定取产品型号，只需一行随码字段
    const submitLines = values.type === 'model' ? lines.slice(0, 1) : lines.filter((line) => line.traceValue);
    if (!submitLines.length) {
      message.warning(primary ? `请至少填写一行「${TRACE_FIELDS[primary].label}」` : '请填写随码字段');
      return;
    }
    const result = await api.post('/traces/batch', { entries: [{ productId: values.productId, type: values.type, lines: submitLines }] });
    message.success(result.message || '二维码已生成');
    setTraceOpen(false);
    traceForm.resetFields();
    setTraceRows([newTraceRow()]);
    await refresh();
  };

  const ensureDefaultTraces = async () => {
    const productIds = selectableProducts.map((item) => item.id);
    if (!productIds.length) { message.warning('请先选择产品'); return; }
    setEnsuring(true);
    try {
      const result = await api.post('/traces/ensure', { productIds });
      message.success(result.message || '已补齐');
      await refresh();
    } finally { setEnsuring(false); }
  };

  /** 查看二维码：shortLink 传入时查看的是这张二维码的短链二维码。 */
  const openQr = async (record, shortLink = null) => {
    const imageKey = shortLink ? shortRowId(record.id) : record.id;
    if (qrImages[imageKey]) { setQr({ dataUrl: qrImages[imageKey], url: shortLink?.url || record.url, record, shortLink: Boolean(shortLink) }); return; }
    const data = shortLink
      ? await api.get(`/traces/${record.id}/short-qrcode`, { params: { format: 'png' } })
      : await api.get(`/traces/${record.id}/qrcode`);
    setQr({ dataUrl: data.dataUrl, url: shortLink?.url || data.url, record, shortLink: Boolean(shortLink) });
    setQrImages((current) => ({ ...current, [imageKey]: data.dataUrl }));
  };
  const copy = async (text) => { await navigator.clipboard.writeText(text); message.success('链接已复制'); };
  const saveImage = (dataUrl, name) => {
    const anchor = document.createElement('a');
    anchor.href = dataUrl;
    anchor.download = name;
    anchor.click();
  };
  const saveTextFile = (content, name, mime) => {
    const url = URL.createObjectURL(new Blob([content], { type: mime }));
    saveImage(url, name);
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };
  /** 列表里直接修改追溯值：二维码图片和链接不变，公开页显示的批次 / 单号 / 型号随之变化。 */
  const saveTraceValue = async (record, value) => {
    const traceValue = String(value ?? '').trim();
    if (traceValue === String(record.traceValue ?? '')) return;
    try {
      await api.put(`/traces/${record.id}/value`, { traceValue }, { silent: true });
      message.success('追溯值已更新，二维码图片和链接不变');
      await refresh();
    } catch (error) {
      message.error(error?.friendlyMessage || '追溯值修改失败');
    }
  };
  /** 下载纯二维码（服务端原图）。携带信息的二维码走弹窗勾选后再下载。 */
  const downloadPlainQr = async (record) => {
    try {
      const dataUrl = qrImages[record.id] || (await api.get(`/traces/${record.id}/qrcode`)).dataUrl;
      saveImage(dataUrl, `${productLabel(record)}-${record.traceValue || '二维码'}-二维码.png`);
    } catch (error) { message.error(error?.message || '下载失败'); }
  };
  /** 纯二维码矢量：SVG 通用矢量，DXF 供镭雕机导入；文件名与 PNG 保持一致便于配套使用。 */
  const downloadVectorQr = async (record, format) => {
    try {
      const { content } = await api.get(`/traces/${record.id}/qrcode/vector`, { params: { format }, silent: true });
      const base = `${productLabel(record)}-${record.traceValue || '二维码'}-二维码`;
      saveTextFile(content, `${base}.${format}`, format === 'svg' ? 'image/svg+xml' : 'application/dxf');
      message.success(`${format.toUpperCase()} 矢量二维码已下载`);
    } catch (error) { message.error(error?.friendlyMessage || error?.message || '下载失败'); }
  };
  /** 短链二维码：图片与矢量文件都按二维码生成，文件名带「短链接」以便与普通二维码区分。 */
  const downloadShortQr = async (record, format) => {
    try {
      const data = await api.get(`/traces/${record.id}/short-qrcode`, { params: { format }, silent: true });
      const base = `${productLabel(record)}-${record.traceValue || '二维码'}-短链接-二维码`;
      if (format === 'png') saveImage(data.dataUrl, `${base}.png`);
      else saveTextFile(data.content, `${base}.${format}`, format === 'svg' ? 'image/svg+xml' : 'application/dxf');
      message.success(format === 'png' ? '短链二维码已下载' : `${format.toUpperCase()} 短链二维码已下载`);
    } catch (error) { message.error(error?.friendlyMessage || error?.message || '下载失败'); }
  };
  /** 「下载二维码」下拉：纯码可选 PNG/SVG/DXF；携带信息二维码仍为 PNG 弹窗。查看短链二维码时传 shortLink。 */
  const downloadMenu = (record, shortLink = null) => ({
    items: [
      { key: 'plain', icon: <QrcodeOutlined />, label: '下载纯二维码 PNG' },
      { key: 'svg', icon: <QrcodeOutlined />, label: '下载纯二维码 SVG（矢量）' },
      { key: 'dxf', icon: <QrcodeOutlined />, label: '下载纯二维码 DXF（矢量/镭雕）' },
      { type: 'divider' },
      { key: 'info', icon: <FileTextOutlined />, label: '下载携带信息二维码 PNG' },
    ],
    onClick: ({ key }) => {
      if (key === 'info') setInfoDownload(shortLink ? { ...record, url: shortLink.url, shortLink: true } : record);
      else if (shortLink) void downloadShortQr(record, key);
      else if (key === 'svg' || key === 'dxf') void downloadVectorQr(record, key);
      else void downloadPlainQr(record);
    },
  });
  const downloadDropdown = (record, props = {}, shortLink = null) => (
    <Dropdown menu={downloadMenu(record, shortLink)} trigger={['click']}>
      <Button size="small" icon={<DownloadOutlined />} {...props}>下载二维码<DownOutlined /></Button>
    </Dropdown>
  );
  const toggleInfoField = (keys) => {
    const next = QR_INFO_FIELDS.map((item) => item.key).filter((key) => keys.includes(key));
    setInfoFields(next);
    try { localStorage.setItem(QR_INFO_FIELDS_KEY, JSON.stringify(next)); } catch { /* 忽略存储失败 */ }
  };
  const changeInfoLayout = (patch) => {
    const next = { ...infoLayout, ...patch };
    setInfoLayout(next);
    try { localStorage.setItem(QR_INFO_LAYOUT_KEY, JSON.stringify(next)); } catch { /* 忽略存储失败 */ }
  };
  const changeInfoLabelMode = ({ target }) => {
    setInfoLabelMode(target.value);
    try { localStorage.setItem(QR_INFO_LABEL_MODE_KEY, target.value); } catch { /* 忽略存储失败 */ }
  };
  const removeTrace = (record) => Modal.confirm({
    title: '把这张二维码移入回收站？',
    content: '原公开链接立即失效；二维码、标签关联和访问统计都会保留，可在列表上方的状态筛选里切到「已删除」查看并恢复。',
    okText: '移入回收站', okButtonProps: { danger: true },
    onOk: async () => { await api.delete(`/traces/${record.id}`); message.success('二维码已移入回收站'); await refresh(); },
  });

  const restoreTrace = (record) => Modal.confirm({
    title: `恢复二维码「${record.traceValue}」？`,
    content: '恢复后原公开链接重新生效。若该产品同一维度已有正常二维码，需先删除现有的二维码再恢复。',
    okText: '恢复',
    onOk: async () => {
      try {
        const result = await api.post(`/traces/${record.id}/restore`);
        message.success(result.message || '二维码已恢复');
        await refresh();
      } catch (error) { message.error(error?.friendlyMessage || '恢复失败'); }
    },
  });

  const childColumns = [
    { title: '内部信息', key: 'internalName', width: 210, render: (_, row) => <div className="product-cell">
      <b>{row.internalName || '未命名'}</b>
      <span>{[row.productName, row.customerName ? <Tag key="customer" color="blue" style={{ marginLeft: 4 }}>{row.customerName}</Tag> : null].filter(Boolean)}</span>
    </div> },
    { title: '批次号 / 制造日期', key: 'batchManufacture', width: 170, render: (_, row) => {
      const parts = [row.batchNo && `批次：${row.batchNo}`, row.manufacturingDate && `制造：${row.manufacturingDate}`].filter(Boolean);
      return parts.length ? <div className="product-cell">{parts.map((text, index) => <span key={index}>{text}</span>)}</div> : <span className="muted">—</span>;
    } },
    { title: '序列号 / 订单号', key: 'serialOrder', width: 170, render: (_, row) => {
      const parts = [row.serialNo && `序列号：${row.serialNo}`, row.customerOrderNo && `订单：${row.customerOrderNo}`].filter(Boolean);
      return parts.length ? <div className="product-cell">{parts.map((text, index) => <span key={index}>{text}</span>)}</div> : <span className="muted">—</span>;
    } },
    { title: '型号', dataIndex: 'model', width: 160 },
    { title: '状态', key: 'status', width: 170, render: (_, row) => <Space direction="vertical" size={4}>
      <Tag color={(statusMap[row.status] || statusMap.draft)[0]}>{(statusMap[row.status] || statusMap.draft)[1]}</Tag>
      {row.deletedAt && <Tag color="default">已删除</Tag>}
      {row.status === 'pending' && row.hasPublishedVersion && <Tag color="success">公开版本仍在线</Tag>}
      {row.status === 'published' && row.reviewStatus !== 'approved' && <Tag color="orange">有未发布修改</Tag>}
    </Space> },
    // 子产品有自己的一份译文：状态与「主动翻译」和主产品列表同一组件、同一口径
    { title: '语言翻译', key: 'translationStatus', width: 175, render: (_, row) => <TranslationProgress row={row} canTranslate={can(company, 'edit')} translating={translatingId === row.id} onTranslate={translateChild} /> },
    { title: '二维码', dataIndex: 'traceCount', width: 90, render: (value) => `${value || 0} 张` },
    { title: '新增日期', dataIndex: 'createdAt', width: 160, sorter: (a, b) => compareText(a.createdAt, b.createdAt), render: time },
    { title: '更新日期', dataIndex: 'updatedAt', width: 160, sorter: (a, b) => compareText(a.updatedAt, b.updatedAt), render: time },
    { title: '操作', key: 'actions', width: 250, fixed: 'right', render: (_, row) => <Space size={0}>
      {row.deletedAt ? (can(company, 'delete') && <IconTooltip title="恢复子产品"><Button type="text" size="small" icon={<UndoOutlined />} onClick={() => restoreChild(row)} /></IconTooltip>) : <>
        {can(company, 'edit') && <IconTooltip title="编辑内容"><Button type="text" size="small" icon={<EditOutlined />} onClick={() => onEdit?.(row.id)} /></IconTooltip>}
        <IconTooltip title="预览公开效果"><Button type="text" size="small" icon={<EyeOutlined />} onClick={() => onPreview?.(row)} /></IconTooltip>
        {can(company, 'publish') && <IconTooltip title="直接发布"><Button type="text" size="small" icon={<SendOutlined />} onClick={() => publishChild(row)} /></IconTooltip>}
        {can(company, 'delete') && <IconTooltip title="移入回收站"><Button type="text" size="small" danger icon={<DeleteOutlined />} onClick={() => removeChild(row)} /></IconTooltip>}
      </>}
    </Space> },
  ];

  // 整族二维码一次返回且不分页，排序与筛选全部在前端完成
  const productFilters = useMemo(() => {
    const seen = new Map();
    for (const row of family.traces) {
      if (!seen.has(row.productId)) seen.set(row.productId, { text: traceProductLabel(row), value: row.productId });
    }
    return [...seen.values()];
  }, [family.traces]);
  const typeFilters = useMemo(() => ['model', 'batch', 'order']
    .filter((type) => family.traces.some((row) => row.type === type))
    .map((type) => ({ text: typeMap[type], value: type })), [family.traces]);
  const traceValueFilters = useMemo(() => [...new Set(family.traces
    .map((row) => String(row.traceValue || '').trim()).filter(Boolean))]
    .sort(compareText)
    .map((value) => ({ text: value, value })), [family.traces]);

  const traceCustomerFilter = typeof traceProductFilter === 'string' && traceProductFilter.startsWith('customer:')
    ? traceProductFilter.slice('customer:'.length)
    : null;
  // 发布二维码列表按所属产品筛选后的数据（全部 / 仅主产品 / 某个客户 / 某个子产品）
  const visibleTraces = useMemo(() => family.traces.filter((row) => {
    if (traceProductFilter === 'all') return true;
    if (traceProductFilter === 'parent') return Number(row.productId) === Number(parent.id);
    if (traceCustomerFilter !== null) return String(row.customerName || '').trim() === traceCustomerFilter;
    return Number(row.productId) === Number(traceProductFilter);
  }), [family.traces, traceProductFilter, traceCustomerFilter, parent.id]);

  const traceColumns = [
    { title: '二维码', key: 'qrcode', width: 230, render: (_, row) => {
      // 开启了短链接的二维码：旁边并排显示它的短链二维码，各自带链接；回收站里不显示短链二维码
      const shortLink = row.deletedAt || !row.shortUrl ? null : { url: row.shortUrl };
      const shortKey = shortLink && shortRowId(row.id);
      const thumbStyle = { objectFit: 'contain', background: '#fff', border: '1px solid #e3ebe6', borderRadius: 6, padding: 4 };
      return <div className="qr-cell">
        {can(company, 'publish') && !row.deletedAt && <div className="qr-short-link-toggle">
          <span>开启短链</span>
          <Tooltip title="按二维码开启：开启后这张二维码在原有链接之外多一个短链接 /t/企业ID/产品ID/二维码ID 和一张短链二维码，扫码打开的是这张二维码对应的公开页；同一产品的其它二维码不受影响，保存后实时生效">
            <Switch size="small" aria-label={`开启短链：${traceProductLabel(row)} ${typeMap[row.type]} ${row.traceValue}`} checked={Boolean(shortLink)} loading={Boolean(shortLinkSaving[row.id])} onChange={(checked) => void toggleShortLink(row, checked)} />
          </Tooltip>
        </div>}
        <div className={shortLink ? 'qr-pair' : undefined}>
          <div className="qr-pair-item">
            {row.deletedAt
              ? <div className="qr-thumb-deleted">已移入回收站<br />链接已失效</div>
              : qrImages[row.id]
                ? <Image width={104} height={104} src={qrImages[row.id]} alt="追溯二维码" preview={{ mask: '查看' }} style={thumbStyle} />
                : <div className="qr-thumb-loading">生成中…</div>}
            {shortLink && <span className="qr-pair-caption">普通二维码</span>}
          </div>
          {shortLink && <div className="qr-pair-item">
            {qrImages[shortKey]
              ? <Image width={104} height={104} src={qrImages[shortKey]} alt="短链二维码" preview={{ mask: '查看' }} style={thumbStyle} />
              : <div className="qr-thumb-loading">生成中…</div>}
            <span className="qr-pair-caption">短链二维码</span>
          </div>}
        </div>
        {/* 二维码下方的公开页链接：点击新窗口打开，悬停显示完整地址，旁边一键复制；回收站里只展示失效提示 */}
        <div className="qr-cell-link">
          {row.deletedAt ? <span title={row.url}>{compactUrl(row.url)}（已失效）</span> : <>
            <a href={row.url} target="_blank" rel="noreferrer" title={row.url}>{compactUrl(row.url)}</a>
            <Tooltip title="复制链接"><Button type="text" size="small" icon={<CopyOutlined />} aria-label="复制链接" onClick={() => copy(row.url)} /></Tooltip>
          </>}
        </div>
        {/* 短链接的域名和主域名不同，必须把域名一起显示出来 */}
        {shortLink && <div className="qr-cell-link">
          <a href={shortLink.url} target="_blank" rel="noreferrer" title={shortLink.url}>{shortLink.url.replace(/^https?:\/\//, '')}</a>
          <Tooltip title="复制短链接"><Button type="text" size="small" icon={<CopyOutlined />} aria-label="复制短链接" onClick={() => copy(shortLink.url)} /></Tooltip>
        </div>}
      </div>;
    } },
    { title: '所属产品 / 对内命名', key: 'product', width: 280,
      sorter: (a, b) => compareText(traceProductLabel(a), traceProductLabel(b)),
      filters: productFilters, onFilter: (value, row) => row.productId === value, filterSearch: true,
      render: (_, row) => <div className="product-cell">
        <b>{row.internalName || '未命名'}</b>
        <span>{[row.isParent ? '主产品' : '子产品', row.productName, row.model].filter(Boolean).join(' · ') || '—'}
          {row.customerName && <Tag color="blue" style={{ marginLeft: 4 }}>{row.customerName}</Tag>}
        </span>
      </div> },
    { title: '批次号 / 制造日期', key: 'batchManufacture', width: 170, render: (_, row) => {
      const parts = [traceInfoValue(row, 'batchNo') && `批次：${traceInfoValue(row, 'batchNo')}`, traceInfoValue(row, 'manufacturingDate') && `制造：${traceInfoValue(row, 'manufacturingDate')}`].filter(Boolean);
      return parts.length ? <div className="product-cell">{parts.map((text, index) => <span key={index}>{text}</span>)}</div> : <span className="muted">—</span>;
    } },
    { title: '序列号 / 订单号', key: 'serialOrder', width: 170, render: (_, row) => {
      const parts = [traceInfoValue(row, 'serialNo') && `序列号：${traceInfoValue(row, 'serialNo')}`, traceInfoValue(row, 'customerOrderNo') && `订单：${traceInfoValue(row, 'customerOrderNo')}`].filter(Boolean);
      return parts.length ? <div className="product-cell">{parts.map((text, index) => <span key={index}>{text}</span>)}</div> : <span className="muted">—</span>;
    } },
    { title: '生成维度', dataIndex: 'type', width: 100,
      sorter: (a, b) => compareText(typeMap[a.type] || a.type, typeMap[b.type] || b.type),
      filters: typeFilters, onFilter: (value, row) => row.type === value,
      render: (value) => typeMap[value] || value },
    { title: '追溯值', key: 'traceValue', width: 180,
      sorter: (a, b) => compareText(a.traceValue, b.traceValue),
      filters: traceValueFilters, onFilter: (value, row) => row.traceValue === value, filterSearch: true,
      render: (_, row) => <div className="product-cell">
        {!row.deletedAt && can(company, 'publish')
          ? <Typography.Text className="trace-value" editable={{ tooltip: row.type === 'model' ? '点击修改型号追溯值，二维码图片和链接不变' : '点击修改；留空可清除该维度值，二维码图片和链接不变', icon: <EditOutlined />, onChange: (value) => saveTraceValue(row, value), triggerType: ['icon'] }}>{row.traceValue || <span className="muted">未填写（点击补充）</span>}</Typography.Text>
          : <span>{row.traceValue || <span className="muted">未填写</span>}</span>}
        {/* 随码字段（批次号、生产日期等）已在「批次号 / 制造日期」「序列号 / 订单号」列展示；这里只补展示其它额外随码字段 */}
        {row.meta && Object.entries(row.meta).filter(([key, value]) => value && !TRACE_INFO_KEYS.has(key)).length > 0 && (
          <span className="muted" style={{ fontSize: 12 }}>
            {Object.entries(row.meta).filter(([key, value]) => value && !TRACE_INFO_KEYS.has(key)).map(([key, value]) => `${TRACE_META_LABELS[key] || key}: ${value}`).join(' · ')}
          </span>
        )}
        {row.deletedAt && <Tag color="default">已删除</Tag>}
      </div> },
    { title: '扫码次数（今日 / 累计）', key: 'views', width: 170,
      sorter: (a, b) => Number(a.totalViews || 0) - Number(b.totalViews || 0),
      render: (_, row) => <span className="view-count" title={row.shortUrl ? '今日 / 累计扫码次数（短链二维码的扫码也记在这里）' : '今日 / 累计扫码次数'}><b>{row.todayViews || 0}</b> / {row.totalViews || 0}</span> },
    { title: '创建时间', dataIndex: 'createdAt', width: 145, render: time },
    { title: '操作', key: 'actions', width: 230, fixed: 'right', render: (_, row) => <Space size={0}>
      {row.deletedAt ? (can(company, 'delete') && <IconTooltip title="恢复二维码"><Button type="text" size="small" icon={<UndoOutlined />} onClick={() => restoreTrace(row)} /></IconTooltip>) : <>
        <IconTooltip title="打印标签（选择版式后打印或导出 PDF）"><Button type="text" size="small" icon={<PrinterOutlined />} aria-label="打印标签" onClick={() => setPrintTrace(row)} /></IconTooltip>
        <IconTooltip title="复制链接"><Button type="text" size="small" icon={<CopyOutlined />} onClick={() => copy(row.url)} /></IconTooltip>
        <IconTooltip title="查看二维码（下载 / 打开都在弹窗里）"><Button type="text" size="small" icon={<QrcodeOutlined />} onClick={() => openQr(row)} /></IconTooltip>
        {row.shortUrl && <>
          <IconTooltip title="复制短链接"><Button type="text" size="small" icon={<LinkOutlined />} aria-label="复制短链接" onClick={() => copy(row.shortUrl)} /></IconTooltip>
          <IconTooltip title="查看短链二维码（下载 / 打开都在弹窗里）"><Button type="text" size="small" icon={<QrcodeOutlined />} aria-label="查看短链二维码" onClick={() => openQr(row, { url: row.shortUrl })} /></IconTooltip>
        </>}
        {can(company, 'delete') && <IconTooltip title="移入回收站"><Button type="text" size="small" danger icon={<DeleteOutlined />} onClick={() => removeTrace(row)} /></IconTooltip>}
      </>}
    </Space> },
  ];

  const hasCustomerNames = family.children.some((row) => String(row.customerName || '').trim());
  // 有客户名称时默认按客户收起；也可手动切换按对内命名分组或平铺列表
  const resolvedChildView = childView || (hasCustomerNames ? 'customer' : 'flat');
  const groupChildrenView = childStatus === 'active' && resolvedChildView !== 'flat';
  // 子产品分组：按客户名称或对内命名，未填写的归入未设置组，组内超过 10 条才分页
  const childGroups = useMemo(() => {
    const field = resolvedChildView === 'internal' ? 'internalName' : 'customerName';
    const emptyLabel = field === 'internalName' ? '未填写对内命名' : '未设置客户';
    const map = new Map();
    for (const row of family.children) {
      const name = String(row[field] || '').trim();
      const key = name || '__none__';
      if (!map.has(key)) map.set(key, { key, name: name || emptyLabel, rows: [] });
      map.get(key).rows.push(row);
    }
    return [...map.values()].sort((a, b) => {
      if (a.key === '__none__') return 1;
      if (b.key === '__none__') return -1;
      return compareText(a.name, b.name);
    });
  }, [family.children, resolvedChildView]);
  const canManageChildren = childStatus === 'active' && can(company, 'edit');
  // 列表刷新后剔除已不存在的勾选项
  useEffect(() => {
    setSelectedChildKeys((keys) => {
      const next = keys.filter((id) => family.children.some((row) => row.id === id));
      return next.length === keys.length ? keys : next;
    });
  }, [family.children]);

  const renderChildTable = (rows, { paginated = false, scoped = false } = {}) => (
    <Table
      rowKey="id" loading={loading} columns={childColumns} dataSource={rows}
      pagination={paginated && rows.length > 10 ? { pageSize: 10, size: 'small', showSizeChanger: false } : false}
      rowSelection={canManageChildren ? {
        selectedRowKeys: selectedChildKeys,
        onChange: (keys) => {
          if (!scoped) { setSelectedChildKeys(keys); return; }
          // 分组内分页表格：只替换本组子产品的勾选，保留其它分组已勾选的
          const ids = new Set(rows.map((row) => row.id));
          setSelectedChildKeys((previous) => [...previous.filter((id) => !ids.has(id)), ...keys]);
        },
        preserveSelectedRowKeys: true,
      } : undefined}
      scroll={{ x: 1720 }}
      locale={{ emptyText: childStatus === 'deleted' ? '子产品回收站里没有产品' : '暂无子产品，点击「添加子产品」为不同客户创建独立的公开内容' }}
      onRow={(row) => ({
        onClick: (event) => {
          // 点击整行展开该子产品的二维码列表（与主产品列表一致）；行内按钮、链接、复选框等交互元素不触发展开
          if (event.target?.closest?.('button, a, input, textarea, select, [role="button"], .ant-select, .ant-dropdown, .ant-checkbox-wrapper, .ant-table-row-expand-icon')) return;
          if (Number(row.traceCount) <= 0) return;
          setExpandedChildKeys((keys) => (keys.includes(row.id) ? keys.filter((key) => key !== row.id) : [...keys, row.id]));
        },
        style: { cursor: Number(row.traceCount) > 0 ? 'pointer' : undefined },
      })}
      expandable={{
        // 子产品行展开查看它自己的二维码列表：沿用整族二维码列表的列与操作，数据按子产品过滤
        expandedRowKeys: expandedChildKeys,
        onExpandedRowsChange: setExpandedChildKeys,
        rowExpandable: (row) => Number(row.traceCount) > 0,
        expandedRowRender: (row) => (
          <div className="family-child-traces">
            <div className="family-panel-toolbar" style={{ marginBottom: 8 }}>
              <span className="muted">「{row.internalName || '子产品'}」的二维码</span>
              {can(company, 'publish') && !row.deletedAt && (
                <IconTooltip title="添加二维码"><Button size="small" type="primary" icon={<PlusOutlined />} aria-label="添加二维码" onClick={() => openTraceFor(row.id)} /></IconTooltip>
              )}
            </div>
            <Table
              rowKey="id" size="small" columns={traceColumns} pagination={false} scroll={{ x: 1700 }}
              dataSource={family.traces.filter((trace) => Number(trace.productId) === Number(row.id))}
              locale={{ emptyText: '该子产品还没有二维码，可在「发布二维码」里按批次号 / 客户单号生成' }}
            />
          </div>
        ),
      }}
    />
  );

  const tabsItems = [
        {
          key: 'traces', label: `${traceStatus === 'deleted' ? '二维码回收站' : '发布二维码'}（${visibleTraces.length}）`, children: <>
          <div className="family-panel-toolbar">
            <span className="muted">二维码可按型号/批次号/客户单号/序列号发布；删除后进入回收站、链接立即失效，可在状态筛选的「已删除」里查看并恢复。</span>
            <Space>
              {/* 主产品与子产品的二维码默认混在一起：这里按所属产品筛选，子产品也可以在「子产品」页签里展开查看 */}
              <Select size="small" value={traceProductFilter} style={{ width: 240 }} aria-label="二维码所属产品筛选" showSearch optionFilterProp="label"
                onChange={setTraceProductFilter} options={traceProductOptions} />
              <Select size="small" value={traceStatus} style={{ width: 160 }} aria-label="二维码状态筛选"
                options={[{ value: 'active', label: '正常二维码' }, { value: 'deleted', label: '已删除（回收站）' }]}
                onChange={(value) => { setTraceStatus(value); setQr(null); setInfoDownload(null); setPrintTrace(null); }} />
              <IconTooltip title="刷新"><Button size="small" icon={<ReloadOutlined />} aria-label="刷新" onClick={() => void load()} /></IconTooltip>
              {traceStatus === 'active' && <>
                {can(company, 'publish') && <IconTooltip title="一键补齐（按产品型号 / 批次号 / 客户单号批量生成缺失的二维码）">
                  <Button size="small" icon={<ThunderboltOutlined />} aria-label="一键补齐" loading={ensuring} disabled={!selectableProducts.length} onClick={() => void ensureDefaultTraces()} />
                </IconTooltip>}
                {can(company, 'publish') && <IconTooltip title="生成二维码">
                  <Button size="small" type="primary" icon={<PlusOutlined />} aria-label="生成二维码" disabled={!selectableProducts.length} onClick={() => openTraceFor(null)} />
                </IconTooltip>}
              </>}
            </Space>
          </div>
          {traceStatus === 'active' && selectableProducts.some((item) => item.status !== 'published') && <p className="muted">草稿产品可提前生成二维码；发布前扫码会提示「尚未发布」，发布后所有二维码自动指向最新公开档案，无需重新生成。</p>}
          <Table rowKey="id" loading={loading} columns={traceColumns} dataSource={visibleTraces} pagination={false} scroll={{ x: 1700 }} locale={{ emptyText: traceStatus === 'deleted' ? '回收站里没有二维码' : (traceProductFilter === 'all' ? '暂无二维码，可点击「一键补齐」按产品型号 / 批次号 / 客户单号批量生成' : (traceCustomerFilter !== null ? `客户「${traceCustomerFilter}」下还没有二维码，可点右上角「生成二维码」` : '该产品还没有二维码，可点右上角「生成二维码」')) }} />
        </>,
        },
        {
          key: 'children', label: `${childStatus === 'deleted' ? '子产品回收站' : '子产品'}（${family.children.length}）`, children: <>
          <div className="family-panel-toolbar">
            <span className="muted">每个子产品是独立的产品档案，可单独编辑、发布并生成自己的二维码；删除后进入回收站，可在状态筛选里查看并恢复。可按客户名称或对内命名把多个子产品收起成一组，点击展开查看。</span>
            <Space wrap>
              <Select size="small" value={childStatus} style={{ width: 150 }} aria-label="子产品状态筛选"
                options={[{ value: 'active', label: '正常子产品' }, { value: 'deleted', label: '已删除（回收站）' }]}
                onChange={(value) => { setChildStatus(value); setSelectedChildKeys([]); setExpandedCustomerKeys([]); }} />
              <IconTooltip title="刷新"><Button size="small" icon={<ReloadOutlined />} aria-label="刷新" onClick={() => void load()} /></IconTooltip>
              {childStatus === 'active' && family.children.length > 0 && (
                <Radio.Group size="small" value={resolvedChildView} optionType="button" buttonStyle="solid" aria-label="子产品分组方式"
                  onChange={(event) => { setChildView(event.target.value); setExpandedCustomerKeys([]); }}>
                  <Tooltip title="按客户分组"><Radio.Button value="customer"><TeamOutlined /></Radio.Button></Tooltip>
                  <Tooltip title="按对内命名分组"><Radio.Button value="internal"><ProfileOutlined /></Radio.Button></Tooltip>
                  <Tooltip title="平铺列表"><Radio.Button value="flat"><UnorderedListOutlined /></Radio.Button></Tooltip>
                </Radio.Group>
              )}
              {canManageChildren && (
                <IconTooltip title={selectedChildKeys.length ? `设置客户名称（已勾选 ${selectedChildKeys.length} 个）` : '设置客户名称（先勾选子产品）'}>
                  <Button size="small" icon={<TagsOutlined />} aria-label="设置客户名称" disabled={!selectedChildKeys.length} onClick={() => { setCustomerModalValue(''); setCustomerModalOpen(true); }} />
                </IconTooltip>
              )}
              {childStatus === 'active' && can(company, 'edit') && <IconTooltip title="翻译全部子产品（子产品各自有一份译文，主产品重新翻译后不会跟着更新；这里把名下全部子产品加入后台翻译队列，不含主产品）">
                <Button size="small" icon={<TranslationOutlined />} aria-label="翻译全部子产品" loading={translatingAll} disabled={!family.children.length} onClick={translateAllChildren} />
              </IconTooltip>}
              {childStatus === 'active' && can(company, 'edit') && (
                <IconTooltip title="添加子产品">
                  <Dropdown menu={addChildMenu} trigger={['click']}>
                    <Button size="small" type="primary" icon={<PlusOutlined />} aria-label="添加子产品" />
                  </Dropdown>
                </IconTooltip>
              )}
            </Space>
          </div>
          {family.children.length === 0 ? renderChildTable([]) : groupChildrenView ? (
            <div className="family-customer-groups">
              {childGroups.map((group) => {
                const expanded = expandedCustomerKeys.includes(group.key);
                const published = group.rows.filter((row) => row.status === 'published').length;
                const traceTotal = group.rows.reduce((sum, row) => sum + Number(row.traceCount || 0), 0);
                return (
                  <div className="family-customer-group" key={group.key}>
                    <button type="button" className="family-customer-head" aria-expanded={expanded}
                      onClick={() => setExpandedCustomerKeys((keys) => (keys.includes(group.key) ? keys.filter((key) => key !== group.key) : [...keys, group.key]))}>
                      <span className={`family-customer-caret${expanded ? ' expanded' : ''}`}><DownOutlined /></span>
                      <b className={group.key === '__none__' ? 'muted' : undefined}>{group.name}</b>
                      <span className="family-customer-meta">{group.rows.length} 个子产品 · 已发布 {published} · 二维码 {traceTotal} 张</span>
                      <span className="family-customer-action">{expanded ? '收起' : '展开'}</span>
                    </button>
                    {expanded && <div className="family-customer-body">{renderChildTable(group.rows, { paginated: true, scoped: true })}</div>}
                  </div>
                );
              })}
            </div>
          ) : renderChildTable(family.children)}
        </>,
        },
  ];
  // 当前页签记到会话存储里：面板重绘后停留在原来的页签
  const [activeTab, setActiveTab] = useStickyTab('traces', tabsItems);

  return (
    <div className="product-family-panel">
      <Tabs activeKey={activeTab} onChange={setActiveTab} items={tabsItems} />

      <Modal title="添加子产品" open={addOpen} onCancel={() => setAddOpen(false)} onOk={() => void addChild()} okText="创建并编辑" confirmLoading={adding} destroyOnHidden>
        <p className="modal-intro">将以主产品「{parent.productName}」的当前内容与附件为模板创建一份独立草稿，修改后单独发布即可对应不同客户的公开页。创建后会自动打开编辑窗口。</p>
        <Input autoFocus maxLength={190} placeholder="例如：客户 A · 欧盟版" value={internalName} onChange={(event) => setInternalName(event.target.value)} onPressEnter={() => void addChild()} />
        <Input style={{ marginTop: 8 }} maxLength={190} placeholder="客户名称" value={addCustomerName} onChange={(event) => setAddCustomerName(event.target.value)} onPressEnter={() => void addChild()} />
        <p className="muted" style={{ marginTop: 8 }}>对内命名与客户名称仅用于后台区分，不会出现在公开页或二维码内容中。同一客户填写相同客户名称后可在「按客户分组」收起，也可按「对内命名分组」查看。</p>
      </Modal>

      <Modal title="设置客户名称" open={customerModalOpen} onCancel={() => setCustomerModalOpen(false)} onOk={() => void submitCustomerName()} okText="保存" confirmLoading={customerSaving} destroyOnHidden>
        <p className="modal-intro">将为勾选的 {selectedChildKeys.length} 个子产品统一设置客户名称。同一客户的不同批次子产品填写相同客户名称后，可在「按客户分组」里收起、点击展开查看；留空保存则清空客户名称。</p>
        <Input autoFocus maxLength={190} placeholder="例如：晟泰照明（留空表示清空客户名称）" value={customerModalValue} onChange={(event) => setCustomerModalValue(event.target.value)} onPressEnter={() => void submitCustomerName()} />
        <p className="muted" style={{ marginTop: 8 }}>客户名称仅用于后台按客户分组，不会出现在公开页或二维码内容中。</p>
      </Modal>

      <Modal
        title={`关联已有产品为「${productLabel(parent)}」的子产品`}
        open={linkOpen}
        onCancel={() => setLinkOpen(false)}
        onOk={() => void linkSubmit()}
        okText={linkSelected.length ? `关联 ${linkSelected.length} 个产品` : '关联'}
        okButtonProps={{ disabled: !linkSelected.length, loading: linking }}
        cancelText="取消"
        width={760}
        destroyOnHidden
      >
        <p className="modal-intro">列表里是本企业其它的主产品。勾选后会把它们转成本产品的子产品，它们名下的子产品也会一并转过来；产品内容、已发布版本、二维码和链接都不变，只是从主列表移到本产品的展开面板里管理。</p>
        <Input.Search allowClear placeholder="按对内命名 / 产品名称 / 型号 / 批次号 / 客户单号筛选" value={linkKeyword} onChange={(event) => setLinkKeyword(event.target.value)} style={{ marginBottom: 12 }} />
        <Table
          rowKey="id"
          size="small"
          loading={linkLoading}
          dataSource={linkVisible}
          pagination={false}
          scroll={{ y: 320 }}
          rowSelection={{ selectedRowKeys: linkSelected, onChange: (keys) => setLinkSelected(keys), preserveSelectedRowKeys: true }}
          columns={[
            { title: '产品', key: 'product', render: (_, row) => <div className="product-cell"><b>{row.internalName || '主产品'}</b><span>{row.productName}</span></div> },
            { title: '型号', dataIndex: 'model', width: 150, render: (value) => value || '—' },
            { title: '状态', dataIndex: 'status', width: 90, render: (value) => <Tag color={(statusMap[value] || statusMap.draft)[0]}>{(statusMap[value] || statusMap.draft)[1]}</Tag> },
            { title: '名下子产品', dataIndex: 'childCount', width: 100, render: (value) => (value ? `${value} 个（一并转入）` : '—') },
            { title: '二维码', dataIndex: 'traceCount', width: 90, render: (value) => `${value || 0} 张` },
          ]}
          locale={{ emptyText: linkLoading ? '加载中…' : (linkKeyword ? '没有匹配的产品' : '没有可关联的主产品') }}
        />
      </Modal>

      <Modal title="生成追溯二维码" open={traceOpen} onCancel={() => { setTraceOpen(false); setTraceInitProductId(null); }} onOk={() => void generateTrace()} okText="生成二维码" width={760} destroyOnHidden>
        <p className="modal-intro">按行填写，每行生成一张二维码，批次号 / 生产日期 / 序列号 / 客户单号各自分开填写，可只填一行也可添加多行（每张码各字段独立）。第一列是生成维度对应的追溯值，其余为这张码附带的字段，扫码后公开页显示这张码自己的值；序列号可填一段范围（如 SN0001~SN0010），不会展开成多张码。已存在的追溯值自动跳过。二维码链接指向该产品最近一次发布的公开档案，产品内容更新后重新发布，所有二维码自动同步新内容。草稿产品也可提前生成，发布前扫码会提示「尚未发布」，发布后自动生效。</p>
        <Form form={traceForm} layout="vertical" initialValues={{ type: 'model', productId: traceInitProductId ?? selectableProducts[0]?.id }}>
          <Form.Item name="productId" label="选择产品" rules={[{ required: true, message: '请选择产品' }]}>
            <SelectMenu searchable options={selectableProducts.map((item) => ({ value: item.id, label: item.label }))} />
          </Form.Item>
          <Form.Item name="type" label="生成维度" rules={[{ required: true }]}>
            <SelectMenu options={Object.entries(typeMap).map(([value, label]) => ({ value, label: `按${label}生成` }))} />
          </Form.Item>
        </Form>
        <datalist id="trace-value-candidates">{traceValueOptions.map((value) => <option key={value} value={value} />)}</datalist>
        <div className="family-panel-toolbar" style={{ marginBottom: 8 }}>
          <span className="muted">每行一张码，字段分开填写</span>
          {watchedType !== 'model' && <Button size="small" icon={<PlusOutlined />} onClick={() => setTraceRows((rows) => [...rows, newTraceRow()])}>添加一行</Button>}
        </div>
        <Table
          rowKey="key"
          size="small"
          pagination={false}
          dataSource={traceRows}
          scroll={{ x: 720 }}
          columns={[
            ...(TRACE_COLUMNS_BY_TYPE[watchedType || 'model'] || []).map((field, index) => ({
              title: <>{TRACE_FIELDS[field].label}{index === 0 && watchedType !== 'model' && <span style={{ color: '#ff4d4f', marginLeft: 2 }}>*</span>}</>,
              key: field,
              width: index === 0 ? 210 : 180,
              render: (_, row) => <Input
                size="small"
                value={row[field]}
                list={index === 0 && watchedType !== 'model' ? 'trace-value-candidates' : undefined}
                placeholder={index === 0 && traceValueOptions.length ? `如 ${traceValueOptions[0]}，也可填新值` : TRACE_FIELDS[field].placeholder}
                onChange={(event) => changeTraceRow(row.key, field, event.target.value)}
              />,
            })),
            { title: '操作', key: 'actions', width: 70, render: (_, row) => (
              <Button type="text" size="small" danger icon={<DeleteOutlined />} disabled={traceRows.length <= 1} onClick={() => setTraceRows((rows) => rows.filter((item) => item.key !== row.key))} />
            ) },
          ]}
          locale={{ emptyText: '点击「添加一行」填写二维码信息' }}
        />
      </Modal>

      <Modal title={qr ? `${productLabel(qr.record)} · ${qr.shortLink ? '短链二维码' : '追溯二维码'}` : ''} open={Boolean(qr)} onCancel={() => setQr(null)} centered width={520} footer={qr ? [
        <Button key="copy" icon={<CopyOutlined />} onClick={() => copy(qr.url)}>复制链接</Button>,
        <Button key="open" href={qr.url} target="_blank" rel="noreferrer">打开二维码</Button>,
        React.cloneElement(downloadDropdown(qr.record, { type: 'primary' }, qr.shortLink ? qr : null), { key: 'download' }),
      ] : null}>
        {qr && <div className="qr-preview"><img src={qr.dataUrl} alt="追溯二维码" /><p>微信或相机扫码查看电池法规档案</p><a href={qr.url} target="_blank" rel="noreferrer">{qr.url}</a></div>}
      </Modal>
      <Modal
        title="下载携带信息的二维码"
        open={Boolean(infoDownload)}
        onCancel={() => setInfoDownload(null)}
        okText="下载 PNG"
        cancelText="取消"
        okButtonProps={{ disabled: !infoFields.length || !infoPreview.dataUrl, loading: infoPreview.loading }}
        onOk={() => {
          if (!infoPreview.dataUrl) return;
          saveImage(infoPreview.dataUrl, `${productLabel(infoDownload)}-${infoDownload.traceValue || '二维码'}-含信息.png`);
          setInfoDownload(null);
        }}
        width={560}
        destroyOnHidden
      >
        <p className="modal-intro">勾选需要携带的信息，并选择它相对二维码的位置和文字对齐方式；字段标签可以显示中文、英文或不显示（只印值）。设置会记住，下次沿用。链接本身已编码在二维码里，勾选只是把它印出来方便人工核对。</p>
        <Checkbox.Group className="qr-info-fields" value={infoFields} onChange={toggleInfoField} options={QR_INFO_FIELDS.map((item) => ({ value: item.key, label: item.label }))} />
        <div className="qr-info-layout">
          <span className="qr-info-layout-label">信息位置</span>
          <Radio.Group optionType="button" buttonStyle="solid" size="small" value={infoLayout.position} options={QR_INFO_POSITIONS} onChange={(event) => changeInfoLayout({ position: event.target.value })} />
          <span className="qr-info-layout-label">文字对齐</span>
          <Radio.Group optionType="button" buttonStyle="solid" size="small" value={infoLayout.align} options={QR_INFO_ALIGNS} onChange={(event) => changeInfoLayout({ align: event.target.value })} />
          <span className="qr-info-layout-label">字段标签</span>
          <Radio.Group optionType="button" buttonStyle="solid" size="small" value={infoLabelMode} options={QR_INFO_LABEL_MODES} onChange={changeInfoLabelMode} />
        </div>
        {infoDownload && !qrInfoLines(infoDownload, infoFields, infoLabelMode).length && <p className="form-hint">勾选的项在这张二维码上都没有内容，下载出来只有二维码。</p>}
        <div className="qr-info-preview">
          <Spin spinning={infoPreview.loading}>
            {infoPreview.dataUrl
              ? <img src={infoPreview.dataUrl} alt="携带信息的二维码预览" />
              : <span className="muted">{infoPreview.error || (infoFields.length ? '正在生成预览…' : '请至少勾选一项信息')}</span>}
          </Spin>
        </div>
      </Modal>
      {printTrace && <LabelPrintModal key={printTrace.id} traceId={printTrace.id} onClose={() => setPrintTrace(null)} />}
    </div>
  );
}
