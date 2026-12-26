import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, Dropdown, Input, Modal, Select, Spin, Tag, Tooltip, message } from 'antd';
import {
  CopyOutlined, DeleteOutlined, EditOutlined, FilePdfOutlined, MoreOutlined, PlusOutlined, PrinterOutlined, SearchOutlined, TagOutlined, UndoOutlined,
} from '@ant-design/icons';
import api from '../api';
import { can, useApp } from '../store';
import { LIMITS, createElementId, traceTypeLabel } from '../../../shared/labelModel.js';
import { LABEL_LANGUAGE_OPTIONS, exportTemplate, loadTemplateDetail, productOptionLabel, renderTemplateImages } from '../label/labelRender.js';
import '../label/labelManager.css';

const formatTime = (value) => String(value || '').replace('T', ' ').slice(0, 16);
const designerUrl = (query) => `/labels/designer${query ? `?${query}` : ''}`;

/** 标签缩略图：按排版自己的关联产品（或指定产品）和企业资料渲染，只求屏幕清晰。product 带有 language 对应的译文。 */
function LabelThumb({ template, product, company, language, onEdit }) {
  const [src, setSrc] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setSrc('');
    setFailed(false);
    (async () => {
      try {
        const detail = await loadTemplateDetail(template.id);
        // 长边约 360px；图片放大后模糊时可适当调高上限
        const dpi = Math.min(220, Math.max(48, Math.round(360 / (Math.max(template.widthMm, template.heightMm) / 25.4))));
        const [image] = await renderTemplateImages(detail, { product, company, dpi, language });
        if (!cancelled) setSrc(image);
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => { cancelled = true; };
  }, [template.id, template.updatedAt, template.widthMm, template.heightMm, product?.id, company, language]);
  return (
    <button type="button" className="lm-thumb" title="点击进入排版页编辑" aria-label={`编辑标签「${template.name}」`} onClick={onEdit}>
      {src ? <img src={src} alt={`标签「${template.name}」预览`} />
        : failed ? <span className="lm-thumb-text">预览加载失败，点击重新打开</span> : <Spin />}
    </button>
  );
}

/**
 * 标签管理里的「打印 / 导出 PDF」：版式固定为这张卡片上的标签，选产品（含子产品）、该产品的某一张二维码和语言，
 * 预览后打印或导出。只用于打印，不在标签、产品或二维码上保存任何关联。
 * @param template 卡片上的标签（列表行，含 usedBy）
 * @param products 可选的产品与子产品：带有 language 对应的译文
 * @param company  企业的公开资料：企业信息、联系方式类占位符的取值来源
 * @param language 标签的语言（与页面工具栏的语言是同一个）
 */
function QuickPrintModal({ template, products, company, language, onLanguageChange, onClose }) {
  // 默认选第一个在信息总览里使用这个版式的产品；没有被使用时先不选产品，按示例内容预览
  const [productId, setProductId] = useState(template.usedBy[0]?.id);
  // 选中的二维码：不选时「产品追溯链接」按维度自动取该产品已签发的二维码
  const [traceId, setTraceId] = useState(undefined);
  // 所选产品已签发的二维码：{ productId, list }，productId 记录这份列表属于哪个产品
  const [traceList, setTraceList] = useState({ productId: null, list: [] });
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState({ loading: false, src: '', size: null });
  // 最近一次预览用的标签数据来源 { product, company, traces }，打印 / 导出与预览保持一致；traces 为 null 表示追溯链接按维度自动取
  const sourceRef = useRef({ product: null, company, traces: null });
  // 排版的完整内容：弹窗打开期间只取一次
  const detailRef = useRef(null);
  const product = products.find((item) => item.id === productId) || null;
  const tracesLoaded = traceList.productId === productId;
  const traces = tracesLoaded ? traceList.list : [];

  // 换产品：取它已签发的二维码，供选择
  useEffect(() => {
    if (!productId) { setTraceList({ productId: null, list: [] }); return undefined; }
    let cancelled = false;
    api.get(`/labels/products/${productId}/traces`, { silent: true })
      .then((list) => { if (!cancelled) setTraceList({ productId, list: Array.isArray(list) ? list : [] }); })
      .catch(() => { if (!cancelled) setTraceList({ productId, list: [] }); });
    return () => { cancelled = true; };
  }, [productId]);

  // 选中的产品 / 二维码 / 语言变化：取标签数据来源并重新预览（一步完成，预览始终与打印的内容一致）。
  // 选了二维码时按这张二维码取：批次号 / 客户单号用二维码自己的维度值，「产品追溯链接」固定编码它的链接。
  // 重新生成期间先保留上一张图片
  useEffect(() => {
    let cancelled = false;
    setPreview((current) => ({ ...current, loading: true }));
    (async () => {
      try {
        const locked = traceId ? await api.get(`/labels/traces/${traceId}`, { params: { language }, silent: true }) : null;
        const source = { product: locked?.product ?? product, company: locked?.company ?? company, traces: locked ? [locked.trace] : null };
        detailRef.current ||= await loadTemplateDetail(template.id);
        const [image] = await renderTemplateImages(detailRef.current, { ...source, dpi: 200, language });
        if (!cancelled) {
          sourceRef.current = source;
          setPreview({ loading: false, src: image, size: detailRef.current });
        }
      } catch {
        if (!cancelled) setPreview((current) => ({ ...current, loading: false, src: '' }));
      }
    })();
    return () => { cancelled = true; };
  }, [template.id, product, traceId, language, company]);

  const run = async (mode) => {
    setBusy(true);
    try {
      await exportTemplate(detailRef.current || await loadTemplateDetail(template.id), { ...sourceRef.current, mode, language });
      if (mode === 'pdf') message.success(`已导出「${template.name}」`);
    } catch (error) {
      message.error(error?.friendlyMessage || error?.message || '生成标签失败，请重试');
    } finally { setBusy(false); }
  };

  return (
    <Modal
      title={<>打印标签 · {template.name}（{template.widthMm} × {template.heightMm} mm）</>}
      open onCancel={onClose} width={640}
      footer={[
        <Button key="cancel" onClick={onClose}>关闭</Button>,
        <Button key="print" icon={<PrinterOutlined />} disabled={preview.loading || !preview.src} loading={busy} onClick={() => run('print')}>打印</Button>,
        <Button key="pdf" type="primary" icon={<FilePdfOutlined />} disabled={preview.loading || !preview.src} loading={busy} onClick={() => run('pdf')}>导出 PDF</Button>,
      ]}
    >
      <Select
        className="label-ref" aria-label="产品" showSearch optionFilterProp="label" allowClear placeholder="选择产品或子产品（不选则按示例内容）"
        value={productId ?? undefined} loading={!products.length}
        options={products.map((item) => ({ value: item.id, label: `${productOptionLabel(item)}${item.parentProductId ? '（子产品）' : ''}` }))}
        onChange={(value) => { setProductId(value ?? null); setTraceId(undefined); }}
        notFoundContent={<span className="muted">还没有产品，请先到「产品信息」里新建</span>}
      />
      <div className="label-ref-row">
        <Select
          className="label-ref-grow" aria-label="二维码" disabled={!productId} loading={Boolean(productId) && !tracesLoaded}
          value={traceId ?? 'auto'} onChange={(value) => setTraceId(value === 'auto' ? undefined : value)}
          options={[
            { value: 'auto', label: '二维码：自动（按型号 / 批次 / 客户单号取这个产品已签发的二维码）' },
            ...traces.map((trace) => ({ value: trace.id, label: `二维码：${traceTypeLabel(trace.type)} ${trace.traceValue}` })),
          ]}
          notFoundContent={<span className="muted">这个产品还没有签发二维码</span>}
        />
        <Select
          className="label-ref-language" aria-label="标签语言" showSearch optionFilterProp="label" value={language}
          options={LABEL_LANGUAGE_OPTIONS} onChange={onLanguageChange}
        />
      </div>
      <p className="form-hint">
        {traceId
          ? '标签按所选二维码生成：型号、名称、企业信息取它所属的产品与企业资料，批次号 / 客户单号按这张二维码自己的维度值填充，标签上的「产品追溯链接」编码这张二维码的链接。'
          : product
            ? '标签按所选产品的信息生成，批次号 / 客户单号取产品档案里的值；要指定某一张二维码（例如某个批次），请在上方选择。'
            : '还没有选择产品，预览里是示例内容；请选择要打印的产品。'}
        {' '}要按流水号批量导出，请到排版页。
      </p>
      <Spin spinning={preview.loading}>
        <div className="label-ref-preview">
          {preview.src
            ? <img src={preview.src} alt="标签预览" style={{ width: `${preview.size?.widthMm || template.widthMm}mm` }} />
            : !preview.loading && <span className="muted">预览生成失败，请重试</span>}
        </div>
      </Spin>
    </Modal>
  );
}

/** 标签管理：企业已保存的全部标签版式，可编辑、复制、改名、删除，选产品或二维码后打印 / 导出 PDF。 */
export default function LabelManager() {
  const { company } = useApp();
  const navigate = useNavigate();
  const editable = can(company, 'edit');
  const [items, setItems] = useState([]);
  const [products, setProducts] = useState([]);
  // 企业的公开资料：标签里企业信息、联系方式类占位符的取值来源
  const [labelCompany, setLabelCompany] = useState(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('active');
  // 标签的语言：缩略图与直接打印 / 导出都按它填充产品信息、企业名称与地址
  const [language, setLanguage] = useState('zh');
  // 正在打印 / 导出的标签：打开选择产品与二维码的弹窗
  const [printItem, setPrintItem] = useState(null);
  // 正在复制中的标签
  const [copyingId, setCopyingId] = useState(null);
  const [rename, setRename] = useState(null);
  const [renameValue, setRenameValue] = useState('');

  const load = useCallback(async () => {
    if (!company?.id) return;
    setLoading(true);
    try {
      const [data, productList, company] = await Promise.all([
        api.get('/labels', { params: { statuses: status }, silent: true }),
        api.get('/labels/products', { params: { language }, silent: true }).catch(() => []),
        api.get('/labels/company', { silent: true }).catch(() => null),
      ]);
      setItems(data.items || []);
      setProducts(productList || []);
      setLabelCompany(company || null);
    } catch { /* 请求失败已由接口封装提示 */ } finally { setLoading(false); }
  }, [company?.id, status, language]);
  useEffect(() => { load(); }, [load]);

  const productById = useMemo(() => Object.fromEntries(products.map((item) => [item.id, item])), [products]);
  // 缩略图用哪个产品的信息：第一个在信息总览里使用这个版式的产品，没有被使用就用示例内容
  const thumbSource = (item) => productById[item.usedBy[0]?.id] || null;
  // 一个产品的展示名：型号 · 产品名（子产品用对内命名区分）
  const usedTag = (ref) => `${ref.model} · ${ref.name}`;

  const keyword = search.trim().toLowerCase();
  const visible = keyword ? items.filter((item) => [
    item.name, ...item.usedBy.flatMap((ref) => [ref.model, ref.name]),
  ].some((value) => String(value || '').toLowerCase().includes(keyword))) : items;

  const copy = async (item) => {
    setCopyingId(item.id);
    try {
      const detail = await loadTemplateDetail(item.id);
      await api.post('/labels', {
        name: `${item.name.slice(0, 116)} 副本`,
        widthMm: detail.widthMm,
        heightMm: detail.heightMm,
        elements: detail.elements.map((element) => ({ ...element, id: createElementId() })),
      });
      message.success(`已复制为「${item.name} 副本」`);
      await load();
    } catch { /* 请求失败已由接口封装提示 */ } finally { setCopyingId(null); }
  };

  const openRename = (item) => { setRenameValue(item.name); setRename(item); };
  const submitRename = async () => {
    const name = renameValue.trim();
    if (!name) { message.warning('请输入标签名称'); return; }
    try {
      await api.put(`/labels/${rename.id}`, { name });
      message.success('已改名');
      setRename(null);
      await load();
    } catch { /* 请求失败已由接口封装提示 */ }
  };

  const remove = (item) => Modal.confirm({
    title: `把标签「${item.name}」移入回收站？`,
    content: item.usedCount
      ? `有 ${item.usedCount} 个产品在信息总览里使用这个版式（${item.usedBy.slice(0, 3).map(usedTag).join('、')}${item.usedCount > 3 ? ' 等' : ''}），移入回收站后这些产品的信息总览暂时不显示标签，可在「已删除」筛选中恢复。`
      : '可在「已删除」筛选中恢复，不会永久丢失。',
    okText: '移入回收站', okButtonProps: { danger: true }, cancelText: '取消',
    onOk: async () => {
      try {
        await api.delete(`/labels/${item.id}`);
        message.success('标签已移入回收站');
        await load();
      } catch { /* 请求失败已由接口封装提示 */ }
    },
  });

  const restore = async (item) => {
    try {
      const result = await api.post(`/labels/${item.id}/restore`);
      message.success(result.message || '标签已恢复');
      await load();
    } catch (error) { message.error(error?.friendlyMessage || '恢复失败'); }
  };

  const moreItems = (item) => (item.deletedAt
    ? [can(company, 'delete') && { key: 'restore', icon: <UndoOutlined />, label: '恢复' }]
    : [
      can(company, 'edit') && { key: 'copy', icon: <CopyOutlined />, label: '复制' },
      can(company, 'edit') && { key: 'rename', icon: <EditOutlined />, label: '改名' },
      can(company, 'delete') && { key: 'delete', icon: <DeleteOutlined />, label: '移入回收站', danger: true },
    ]).filter(Boolean);
  const onMore = (item) => ({ key }) => {
    if (key === 'copy') copy(item);
    else if (key === 'rename') openRename(item);
    else if (key === 'delete') remove(item);
    else if (key === 'restore') restore(item);
  };

  return (
    <div className="page-container">
      <div className="page-heading">
        <div>
          <span className="eyebrow">LABEL LIBRARY</span>
          <h1>标签管理</h1>
          <p>统一管理已保存的标签版式：进入排版页编辑，或选择产品 / 二维码后直接打印、导出 PDF。产品在编辑页的「识别与制造」里选择要在公开档案「信息总览」展示的版式；二维码列表的「打印标签」可以选一个版式按产品信息打印。</p>
        </div>
        {status === 'active' && editable && <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate(designerUrl('new=1'))}>新建标签</Button>}
      </div>
      <div className="lm-toolbar">
        <Input
          allowClear prefix={<SearchOutlined />} style={{ maxWidth: 360 }} aria-label="搜索标签"
          placeholder="搜索标签名称或使用它的产品型号" value={search} onChange={(event) => setSearch(event.target.value)}
        />
        <Select size="small" value={status} style={{ width: 150 }} aria-label="标签状态筛选"
          options={[{ value: 'active', label: '正常标签' }, { value: 'deleted', label: '已删除（回收站）' }]}
          onChange={setStatus} />
        <Tooltip title="缩略图与打印 / 导出时，产品名称、类别、原材料和企业名称、地址等按所选语言填入标签；标签只有中文和英文，没有英文译文的内容显示中文。">
          <Select size="small" value={language} style={{ width: 150 }} aria-label="标签语言" showSearch optionFilterProp="label"
            options={LABEL_LANGUAGE_OPTIONS} onChange={setLanguage} />
        </Tooltip>
        <span className="lm-count">{status === 'deleted' ? '回收站' : '已保存'} {items.length} / {LIMITS.maxTemplates} 个{keyword ? `，匹配 ${visible.length} 个` : ''}</span>
      </div>
      <Spin spinning={loading}>
        <div className="template-grid">
          {visible.map((item) => (
            <Card key={item.id} className="template-card lm-card">
              {item.deletedAt
                ? <div className="lm-thumb lm-thumb-deleted"><span className="lm-thumb-text">已移入回收站<br />恢复后可编辑和打印</span></div>
                : <LabelThumb template={item} product={thumbSource(item)} company={labelCompany} language={language} onEdit={() => navigate(designerUrl(`template=${item.id}`))} />}
              <h3 title={item.name}><span>{item.name}</span>{item.deletedAt && <Tag color="default">已删除</Tag>}</h3>
              <div className="lm-meta">{item.widthMm} × {item.heightMm} mm · {item.elementCount} 个元素 · 更新于 {formatTime(item.updatedAt)}</div>
              <div className="lm-refs">
                <span className="lm-refs-label">使用产品</span>
                {item.usedCount === 0 && <span className="muted">暂未使用</span>}
                {item.usedBy.slice(0, 3).map((ref) => (
                  <Tooltip key={ref.id} title={ref.isChild ? `${ref.model} · ${ref.name}（子产品）` : ref.model}>
                    <Tag color="green">{usedTag(ref)}</Tag>
                  </Tooltip>
                ))}
                {item.usedCount > 3 && <Tooltip title={item.usedBy.slice(3).map(usedTag).join('、')}><Tag>+{item.usedCount - 3}</Tag></Tooltip>}
              </div>
              <div className="lm-actions">
                {!item.deletedAt && <>
                  {editable && <Button icon={<EditOutlined />} onClick={() => navigate(designerUrl(`template=${item.id}`))}>编辑</Button>}
                  <Tooltip title="选择产品或某一张二维码后打印一张标签">
                    <Button aria-label="打印" icon={<PrinterOutlined />} onClick={() => setPrintItem(item)} />
                  </Tooltip>
                  <Tooltip title="选择产品或某一张二维码后导出 PDF">
                    <Button aria-label="导出 PDF" icon={<FilePdfOutlined />} onClick={() => setPrintItem(item)} />
                  </Tooltip>
                </>}
                {moreItems(item).length > 0 && (
                  <Dropdown menu={{ items: moreItems(item), onClick: onMore(item) }} trigger={['click']}>
                    <Button className="lm-more" icon={<MoreOutlined />} aria-label="更多操作" />
                  </Dropdown>
                )}
              </div>
            </Card>
          ))}
        </div>
        {!loading && !visible.length && (
          <div className="empty-block">
            <TagOutlined />
            <h3>{keyword ? '没有匹配的标签' : status === 'deleted' ? '回收站里没有标签' : '还没有标签'}</h3>
            <p>{keyword ? '换个关键词试试，支持标签名称和使用它的产品型号。' : status === 'deleted' ? '移入回收站的标签会显示在这里，恢复后选用它的产品在信息总览里重新显示标签。' : '新建一个标签，在排版页拖拽编排文字、二维码与法规图标，保存后会显示在这里；再到产品编辑页选择它作为「信息总览」的标签，或在二维码列表里「打印标签」。'}</p>
            {!keyword && status === 'active' && editable && <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate(designerUrl('new=1'))}>新建标签</Button>}
          </div>
        )}
      </Spin>
      <Modal
        title="标签改名" open={Boolean(rename)} okText="保存" cancelText="取消" onOk={submitRename} onCancel={() => setRename(null)}
      >
        <Input
          aria-label="标签名称" maxLength={120} autoFocus value={renameValue}
          onChange={(event) => setRenameValue(event.target.value)} onPressEnter={submitRename}
        />
      </Modal>
      {printItem && (
        <QuickPrintModal
          template={printItem} products={products} company={labelCompany} language={language}
          onLanguageChange={setLanguage} onClose={() => setPrintItem(null)}
        />
      )}
    </div>
  );
}
