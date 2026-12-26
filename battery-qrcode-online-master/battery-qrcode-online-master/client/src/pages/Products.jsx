import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, Checkbox, Dropdown, Form, Input, Modal, Progress, Select, Space, Table, Tag, Tooltip, Upload, message } from 'antd';
import IconTooltip from '../components/IconTooltip';
import SelectMenu from '../components/SelectMenu';
import { CopyOutlined, DeleteOutlined, DownloadOutlined, EditOutlined, EyeOutlined, FileExcelOutlined, FormOutlined, HistoryOutlined, MoreOutlined, PlusOutlined, RollbackOutlined, SafetyCertificateOutlined, SearchOutlined, SendOutlined, StopOutlined, TranslationOutlined, UndoOutlined } from '@ant-design/icons';
import { Link, useSearchParams } from 'react-router-dom';
import api, { downloadFile } from '../api';
import { can, useApp } from '../store';
import ProductForm from '../components/ProductForm';
import ProductPreviewModal from '../components/ProductPreviewModal';
import VerificationDrawer from '../components/VerificationDrawer';
import ProductFamilyPanel from '../components/ProductFamilyPanel';
import BatchProductEditModal from '../components/BatchProductEditModal';
import TranslationProgress from '../components/TranslationProgress';

const statusMap = { draft: ['default', '草稿'], pending: ['processing', '待发布'], published: ['success', '已发布'] };
// 多选状态：edited = 已发布后又编辑、存在未发布修改；deleted = 回收站，默认不勾选
const statusOptions = [
  { value: 'draft', label: '草稿' },
  { value: 'pending', label: '待发布' },
  { value: 'edited', label: '已编辑（有未发布修改）' },
  { value: 'published', label: '已发布' },
  { value: 'deleted', label: '已删除' },
];

export default function Products() {
  const { company, companies, setCompany, user } = useApp();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState({ items: [], total: 0 });
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState({ page: 1, pageSize: 10, statuses: '', keyword: '' });
  const [editor, setEditor] = useState({ open: false, id: null });
  const [importing, setImporting] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importTemplateId, setImportTemplateId] = useState(null);
  const [templateOptions, setTemplateOptions] = useState([]);
  const [templateLoading, setTemplateLoading] = useState(false);
  const [previewData, setPreviewData] = useState(null);
  const [previewLoadingId, setPreviewLoadingId] = useState(null);
  const [previewNavLoading, setPreviewNavLoading] = useState(0);
  const [publishing, setPublishing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [publishResult, setPublishResult] = useState(null);
  const [selectedRowKeys, setSelectedRowKeys] = useState([]);
  const [expandedRowKeys, setExpandedRowKeys] = useState([]);
  const [copyTarget, setCopyTarget] = useState(null);
  const [verifyTarget, setVerifyTarget] = useState(null);
  const [copying, setCopying] = useState(false);
  const [copyForm] = Form.useForm();
  const [repair, setRepair] = useState({ open: false, running: false, progress: { done: 0, total: 0 }, language: '', queuePosition: 0, result: null, error: '' });
  const [translatingId, setTranslatingId] = useState(null);
  const [batchEditOpen, setBatchEditOpen] = useState(false);
  const [familyRefreshSignal, setFamilyRefreshSignal] = useState(0);
  const familyRefreshTimer = useRef(null);
  const repairDisposed = useRef(false);
  // 发布会在服务端生成型号二维码，稍等后台落定后通知已展开的面板重新拉取二维码列表
  const scheduleFamilyRefresh = useCallback(() => {
    if (familyRefreshTimer.current) clearTimeout(familyRefreshTimer.current);
    familyRefreshTimer.current = setTimeout(() => {
      familyRefreshTimer.current = null;
      setFamilyRefreshSignal((value) => value + 1);
    }, 1500);
  }, []);
  useEffect(() => () => { if (familyRefreshTimer.current) clearTimeout(familyRefreshTimer.current); }, []);
  const isAdmin = ['owner', 'admin'].includes(company?.role);
  // /auth/me 直接展开 SQL 行，套餐码是 snake_case；兼容 camelCase 以免后续序列化调整
  const isSvip = company?.plan_code === 'lifetime_free' || company?.planCode === 'lifetime_free';
  const canPublish = can(company, 'publish');
  const canBatchSelect = isAdmin || canPublish;
  useEffect(() => {
    repairDisposed.current = false;
    return () => { repairDisposed.current = true; };
  }, []);
  useEffect(() => { setSelectedRowKeys([]); setImportTemplateId(null); }, [company?.id]);

  const load = useCallback(async () => {
    if (!company?.id) return;
    setLoading(true);
    try { setData(await api.get('/products', { params: query })); }
    finally { setLoading(false); }
  }, [company?.id, query]);
  useEffect(() => { load(); }, [load]);
  const refreshProgress = useCallback(async () => {
    if (!company?.id) return;
    try { setData(await api.get('/products', { params: query })); } catch { /* 进度刷新失败时保留当前状态，下一次继续 */ }
  }, [company?.id, query]);
  useEffect(() => {
    if (!data.items.some((row) => ['pending', 'running'].includes(row.translationStatus))) return undefined;
    const timer = setInterval(() => { void refreshProgress(); }, 2000);
    return () => clearInterval(timer);
  }, [data.items, refreshProgress]);
  useEffect(() => {
    const edit = params.get('edit');
    if (edit) {
      // 支持从报告预警跳转：直接定位到指定页签并高亮目标附件
      const highlight = Number(params.get('highlight'));
      setEditor({
        open: true,
        id: Number(edit),
        tab: params.get('tab') || undefined,
        highlight: Number.isSafeInteger(highlight) && highlight > 0 ? highlight : undefined,
      });
      setParams({}, { replace: true });
    }
  }, [params, setParams]);

  const preview = async (record) => {
    setPreviewLoadingId(record.id);
    try {
      setPreviewData(await api.get(`/products/preview?productId=${record.id}`));
    } finally { setPreviewLoadingId(null); }
  };
  const previewIndex = data.items.findIndex((item) => item.id === previewData?.product?.id);
  const totalPages = Math.max(1, Math.ceil(data.total / query.pageSize));
  const hasPreviousPreview = previewIndex > 0 || (previewIndex === 0 && query.page > 1);
  const hasNextPreview = (previewIndex >= 0 && previewIndex < data.items.length - 1) || (previewIndex >= 0 && query.page < totalPages);
  const navigatePreview = async (direction) => {
    if (!previewData || previewNavLoading) return;
    const targetPage = query.page + direction;
    setPreviewNavLoading(direction);
    try {
      if (previewIndex >= 0) {
        const target = data.items[previewIndex + direction];
        if (target) { await preview(target); return; }
      }
      if (targetPage < 1 || targetPage > totalPages) return;
      const pageData = await api.get('/products', { params: { ...query, page: targetPage } });
      const target = direction < 0 ? pageData.items[pageData.items.length - 1] : pageData.items[0];
      if (!target) return;
      setData(pageData);
      setQuery((current) => ({ ...current, page: targetPage }));
      await preview(target);
    } finally { setPreviewNavLoading(0); }
  };

  const action = async (record, type, options = {}) => {
    const productId = Number(record?.id);
    if (!Number.isSafeInteger(productId) || productId <= 0) {
      message.error('产品编号无效，请刷新列表后重试');
      return;
    }
    const result = await api.post(`/products/${productId}/${type}`, options);
    message.success(result.message || '操作成功'); load();
    if (type === 'publish') scheduleFamilyRefresh();
  };
  const publish = (record) => {
    let description = '';
    let createModelQrcode = true;
    Modal.confirm({
      title: `直接发布产品 ${record.model}？`,
      content: <div className="version-rollback-form">
        <p className="muted">当前产品信息将立即发布并更新公开档案，仅保留最近 3 个发布版本。已有二维码会自动展示新内容，无需重新生成。</p>
        <Input.TextArea rows={2} maxLength={500} showCount placeholder="版本描述（选填），例如：更新 UN38.3 报告" onChange={(event) => { description = event.target.value; }} />
        <Checkbox defaultChecked style={{ marginTop: 8 }} onChange={(event) => { createModelQrcode = event.target.checked; }}>首次发布时自动按型号生成一张二维码</Checkbox>
        {!Number(record.traceCount) && <p className="muted" style={{ marginTop: 4 }}>该产品还没有二维码，发布后将自动生成型号二维码；批次 / 订单二维码可在展开面板批量添加。</p>}
      </div>,
      okText: '直接发布',
      onOk: () => action(record, 'publish', { description, createModelQrcode }),
    });
  };
  const remove = (record) => Modal.confirm({
    title: `删除产品 ${record.model}？`,
    content: `关联附件、二维码及访问统计会保留在回收站${Number(record.childCount) ? `，下属 ${record.childCount} 个子产品也会一并移入` : ''}，公开追溯页将立即关闭。`,
    okText: '继续', okButtonProps: { danger: true },
    onOk: () => Modal.confirm({
      title: '最后确认：移入回收站',
      content: `将删除「${record.productName}」（${record.model}）的对外访问，其 ${Number(record.childCount) || 0} 个子产品、${Number(record.traceCount) || 0} 张二维码与访问统计会保留。可在状态筛选中勾选「已删除」后恢复。`,
      okText: '确认删除', okButtonProps: { danger: true },
      onOk: async () => { await api.delete(`/products/${record.id}`); message.success('已移入回收站'); load(); },
    }),
  });
  const restore = (record) => Modal.confirm({
    title: `恢复产品 ${record.model}？`,
    content: '恢复后产品及其子产品、附件、二维码与访问统计会一并回到删除前的状态；若此前已发布，公开追溯页也会重新开放。',
    okText: '确认恢复',
    onOk: async () => {
      const result = await api.post(`/products/${record.id}/restore`);
      message.success(result.message || '产品已恢复');
      load();
    },
  });
  const openImport = async () => {
    setImportOpen(true);
    setTemplateLoading(true);
    try {
      const options = await api.get('/templates/options');
      setTemplateOptions(options);
      setImportTemplateId((current) => (options.some((item) => item.id === current) ? current : (options[0]?.id ?? null)));
    } catch (error) {
      setTemplateOptions([]);
      message.error(error?.friendlyMessage || error?.message || '产品模板加载失败');
    } finally { setTemplateLoading(false); }
  };
  const importExcel = async ({ file, onSuccess, onError }) => {
    if (!importTemplateId) { onError(new Error('请先选择产品模板')); message.warning('请先选择产品模板'); return; }
    const body = new FormData();
    body.append('file', file);
    body.append('templateId', String(importTemplateId));
    setImporting(true);
    try {
      const data = await api.post('/products/import', body, { timeout: 120000 });
      message.success(data.message); onSuccess(data); load(); setImportOpen(false);
    } catch (error) {
      onError(error);
      if (error.details?.length) Modal.error({ title: 'Excel 校验失败', content: <ul className="error-list">{error.details.map((item) => <li key={item}>{item}</li>)}</ul> });
    } finally { setImporting(false); }
  };

  const unpublish = (record) => Modal.confirm({
    title: '下架公开版本？',
    content: '公开追溯页将立即关闭，当前产品信息保留为草稿，可修改后重新发布。',
    okText: '确认下架', okButtonProps: { danger: true }, onOk: () => action(record, 'unpublish'),
  });
  // 回退公开版本：仅切换对外展示的公开档案快照，产品内容不变
  const rollbackPublic = async (record) => {
    const data = await api.get(`/products/${record.id}/versions`);
    const versions = data.items.filter((item) => item.versionNo < data.currentVersionNo);
    if (!versions.length) { message.info('没有可回退的公开版本'); return; }
    let versionNo = versions[0].versionNo;
    Modal.confirm({
      title: '选择要回退的公开版本',
      content: <div className="version-rollback-form"><p className="muted">仅切换公开档案，当前已修改的产品信息和附件会保留，可继续编辑并重新发布。</p><SelectMenu ariaLabel="选择公开版本" value={versionNo} onChange={(value) => { versionNo = value; }} options={versions.map((item) => ({ value: item.versionNo, label: `版本 ${item.versionNo} · ${String(item.createdAt).replace('T', ' ').slice(0, 16)} · ${item.description || '无版本描述'}` }))} /></div>,
      okText: '确认回退', onOk: () => action(record, 'rollback', { versionNo }),
    });
  };

  // 回退历史版本：复用服务器端版本快照（保留数量以接口 maxCount 为准）；最新一条就是当前内容，不列入可回退范围
  const rollback = async (record) => {
    const data = await api.get(`/products/${record.id}/revisions`);
    const all = data.items || [];
    if (!all.length) { message.info('暂无历史版本，点击「保存产品」后会生成版本快照'); return; }
    const versions = all.filter((item) => !item.isCurrent);
    if (!versions.length) { message.info(`当前只有最新版本（版本 ${all[0].versionNo}），没有可回退的历史版本`); return; }
    let revisionId = versions[0].id;
    const versionLabel = (item) => `版本 ${item.versionNo}${item.source === 'restore' && item.restoredFromVersion ? `（回退自版本 ${item.restoredFromVersion}）` : ''} · ${String(item.createdAt).replace('T', ' ').slice(0, 16)} · ${item.operatorName || '系统'}`;
    Modal.confirm({
      title: '选择要回退的历史版本',
      content: <div className="version-rollback-form">
        <p className="muted">当前为版本 {all[0].versionNo}。回退会把所选版本的产品信息写回当前产品，并生成一个新的版本（可再次回退）。最多保留最近 {data.maxCount || 20} 个版本。</p>
        <SelectMenu ariaLabel="选择历史版本" value={revisionId} onChange={(value) => { revisionId = value; }} options={versions.map((item) => ({ value: item.id, label: versionLabel(item) }))} />
      </div>,
      okText: '确认回退',
      onOk: async () => {
        const result = await api.post(`/products/${record.id}/revisions/${revisionId}/restore`, {}, { silent: true });
        message.success(result.message || '已回退');
        load();
      },
    });
  };
  const actionButton = (key, icon, label, onClick, danger = false) => <IconTooltip key={key} title={label}><Button className="product-action-button" type="text" size="small" danger={danger} icon={icon} aria-label={label} onClick={onClick} /></IconTooltip>;
  // 目标企业只列出当前用户具备编辑权限且订阅有效的企业；单企业用户不显示该选择项
  const copyCompanyOptions = (companies || [])
    .filter((item) => can(item, 'edit'))
    .map((item) => ({
      value: item.id,
      name: item.name,
      label: item.id === company?.id ? `${item.name}（当前）` : item.name,
    }));
  const openCopy = (record) => {
    copyForm.resetFields();
    copyForm.setFieldsValue({ targetCompanyId: company?.id });
    setCopyTarget(record);
  };
  const doCopy = async () => {
    if (!copyTarget) return;
    const values = await copyForm.validateFields();
    const targetCompanyId = Number(values.targetCompanyId || company?.id);
    setCopying(true);
    try {
      const data = await api.post(`/products/${copyTarget.id}/copy`, {
        productName: values.productName.trim(), model: values.model.trim(), targetCompanyId,
      });
      setCopyTarget(null);
      if (data.crossCompany) {
        // 副本属于目标企业：当前企业列表不变，也不能直接打开编辑器（当前企业下查不到该产品）
        Modal.confirm({
          title: '复制成功',
          content: `副本已创建在「${data.companyName}」。是否切换到该企业并打开编辑？`,
          okText: '切换并编辑',
          cancelText: '留在当前企业',
          onOk: () => {
            const target = (companies || []).find((item) => item.id === data.companyId);
            if (!target) { message.warning('未找到目标企业，请手动切换企业后查看副本'); return; }
            setCompany(target);
            setEditor({ open: true, id: data.id });
          },
        });
        return;
      }
      message.success(data.message || '已复制产品');
      load();
      setEditor({ open: true, id: data.id });
    } finally { setCopying(false); }
  };
  const rowActions = (record) => [
    can(company, 'edit') && actionButton('copy', <CopyOutlined />, '复制产品', () => openCopy(record)),
    !record.deletedAt && actionButton('verify', <SafetyCertificateOutlined />, '第三方核验留痕', () => setVerifyTarget(record)),
    (record.status !== 'published' || record.reviewStatus !== 'approved' || !record.hasPublishedVersion) && canPublish && actionButton('publish', <SendOutlined />, '直接发布', () => publish(record)),
    can(company, 'edit') && actionButton('rollback', <HistoryOutlined />, '回退历史版本', () => rollback(record)),
    record.status === 'published' && record.hasPreviousVersion && can(company, 'publish') && actionButton('rollback-public', <RollbackOutlined />, '回退公开版本', () => rollbackPublic(record)),
    record.hasPublishedVersion && can(company, 'publish') && actionButton('unpublish', <StopOutlined />, '下架发布', () => unpublish(record), true),
  ].filter(Boolean);
  const menuItems = (record) => [
    can(company, 'delete') && { key: 'delete', icon: <DeleteOutlined />, label: '删除产品', danger: true, onClick: () => remove(record) },
  ].filter(Boolean);

  // 「主动翻译」为全量重翻，不按缺失数量决定范围
  const translateOne = (row) => Modal.confirm({
    title: `重新翻译产品 ${row.model} 的多语言内容？`,
    content: '将按当前中文内容在后台重新翻译其余 24 种语言并覆盖现有译文，不会跳过已翻译的语言和字段；上传的认证文件如果文件名是中文，会一并翻译成英文展示名。'
      + '已人工填写的英文会保留。'
      + (row.status === 'published' && row.reviewStatus !== 'approved'
        ? '该产品有未发布修改，翻译完成后需重新发布，公开页才会更新。'
        : '已发布的产品翻译完成后自动更新公开页。'),
    okText: '开始翻译',
    cancelText: '取消',
    onOk: async () => {
      setTranslatingId(row.id);
      try {
        const result = await api.post(`/products/${row.id}/translate`, {}, { silent: true });
        message.success(result.message || '已开始翻译');
        load();
      } catch (error) {
        message.error(error?.friendlyMessage || error?.message || '翻译失败');
      } finally {
        setTranslatingId(null);
      }
    },
  });

  const runRepair = async (productIds) => {
    setRepair({ open: true, running: true, progress: { done: 0, total: productIds.length }, language: '', queuePosition: 0, result: null, error: '' });
    try {
      const created = await api.post('/products/repair-translations', { productIds }, { silent: true });
      let task = null;
      for (let round = 0; round < 1800; round += 1) {
        await new Promise((resolve) => { setTimeout(resolve, 1000); });
        if (repairDisposed.current) return;
        task = await api.get(`/products/translate/${created.taskId}`, { silent: true });
        setRepair((current) => ({ ...current, progress: task.progress || current.progress, language: task.language || '', queuePosition: Number(task.queuePosition || 0) }));
        if (task.status === 'done' || task.status === 'failed') break;
      }
      if (task?.status === 'failed') throw new Error(task.error || '批量纠错失败');
      if (task?.status !== 'done') throw new Error('任务等待超时，请稍后刷新产品列表查看结果');
      const result = task.repair || { total: productIds.length, repaired: 0, failed: [], warnings: [] };
      setRepair((current) => ({ ...current, running: false, result }));
      setSelectedRowKeys((result.failed || []).map((item) => item.id));
      load();
    } catch (error) {
      setRepair((current) => ({ ...current, running: false, error: error?.friendlyMessage || error?.message || '批量纠错失败' }));
    }
  };
  const repairSelected = () => {
    const productIds = selectedRowKeys.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0);
    if (!productIds.length) return;
    Modal.confirm({
      title: `按中文翻译 ${productIds.length} 个产品？`,
      content: '将以中文主内容重新生成全部语言译文，并同步列表条目、图片和共享数值，现有多语言人工译文会被覆盖。已发布产品需重新发布后，公开页才会更新。',
      okText: '开始翻译',
      cancelText: '取消',
      onOk: () => { void runRepair(productIds); },
    });
  };
  const closeRepair = () => { if (!repair.running) setRepair((current) => ({ ...current, open: false })); };
  // 按钮禁用时 hover 告知具体原因，避免用户只看到一个灰按钮
  const publishDisabledReason = !canPublish
    ? (company?.subscriptionExpired ? '企业订阅已到期，续期后可批量发布' : '当前账号没有发布权限，请联系企业管理员')
    : !selectedRowKeys.length ? '请先在下方列表中勾选需要发布的产品' : '';
  const exportSelected = async () => {
    const productIds = selectedRowKeys.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0);
    if (!productIds.length) return;
    // 与服务端 parseExportIds 的上限保持一致，避免勾选过多时被静默截断
    if (productIds.length > 200) { message.warning('单次最多导出 200 个主产品，请分批勾选'); return; }
    setExporting(true);
    try {
      await downloadFile(`/products/export?ids=${productIds.join(',')}`, `产品清单_${new Date().toISOString().slice(0, 10)}.xlsx`);
      message.success(`已导出 ${productIds.length} 个主产品及其子产品的公开链接与全部二维码`);
    } catch {
      return;
    } finally {
      setExporting(false);
    }
  };
  const publishSelected = () => {
    const productIds = selectedRowKeys.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0);
    if (!productIds.length) return;
    Modal.confirm({
      title: `批量发布 ${productIds.length} 个产品？`,
      content: '将直接发布所选产品的当前内容并更新公开档案；已发布且无修改的产品会自动跳过。尚无二维码的产品会自动按型号生成一张二维码，已有二维码会自动展示新内容。',
      okText: '批量发布',
      cancelText: '取消',
      onOk: async () => {
        setPublishing(true);
        try {
          const result = await api.post('/products/publish-batch', { productIds, createModelQrcode: true });
          setPublishResult(result);
          setSelectedRowKeys((result.failed || []).map((item) => item.id));
          load();
          scheduleFamilyRefresh();
        } finally { setPublishing(false); }
      },
    });
  };

  const columns = [
    { title: '型号 / 产品', key: 'product', width: 290, render: (_, row) => <div className="product-cell"><b>{row.model}</b><span>{row.productName}</span>{Number(row.childCount) > 0 && <Space size={4} wrap>
      <Tag color="blue">{row.childCount} 个子产品</Tag>
      {Number(row.childEditedCount) > 0 && <Tooltip title={`有 ${row.childEditedCount} 个子产品已发布但又有新修改未发布，展开产品行可查看并处理`}>      <Tag color="orange">{row.childEditedCount} 个有未发布修改</Tag></Tooltip>}
    </Space>}</div> },
    { title: '对内命名', key: 'internalName', width: 190, render: (_, row) => row.internalName ? <Tooltip title={row.internalName}><b>{row.internalName}</b></Tooltip> : <span className="muted">未填写</span> },
    { title: '批次 / 客户单号', key: 'batch', width: 190, render: (_, row) => <div className="product-cell"><span>{row.batchNo || '—'}</span><small>{row.customerOrderNo || '无客户单号'}</small></div> },
    { title: '状态', key: 'status', width: 170, render: (_, row) => <Space direction="vertical" size={4}>{row.deletedAt ? <Tag color="default">已删除</Tag> : <Tag color={statusMap[row.status][0]}>{statusMap[row.status][1]}</Tag>}{!row.deletedAt && row.status === 'pending' && row.hasPublishedVersion && <Tag color="success">公开版本仍在线</Tag>}{!row.deletedAt && row.status === 'published' && row.reviewStatus !== 'approved' && <Tag color="orange">有未发布修改</Tag>}</Space> },
    { title: '访问（今日 / 累计）', key: 'views', width: 145, render: (_, row) => <span className="view-count"><b>{row.todayViews}</b> / {row.totalViews}</span> },
    { title: '新增日期', dataIndex: 'createdAt', width: 160, sorter: (a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')), render: (value) => String(value || '').replace('T', ' ').slice(0, 16) || '—' },
    { title: '更新日期', dataIndex: 'updatedAt', width: 160, sorter: (a, b) => String(a.updatedAt || '').localeCompare(String(b.updatedAt || '')), render: (value) => String(value || '').replace('T', ' ').slice(0, 16) || '—' },
    { title: '语言翻译', key: 'translationStatus', width: 175, render: (_, row) => <TranslationProgress row={row} canTranslate={can(company, 'edit')} translating={translatingId === row.id} onTranslate={translateOne} /> },
    { title: '操作', key: 'actions', fixed: 'right', width: 280, render: (_, row) => row.deletedAt
      ? <div className="product-actions">{can(company, 'delete') && <IconTooltip title="恢复产品"><Button type="text" size="small" icon={<UndoOutlined />} aria-label="恢复产品" onClick={() => restore(row)} /></IconTooltip>}</div>
      : <div className="product-actions"><IconTooltip title="预览"><Button type="text" size="small" icon={<EyeOutlined />} aria-label="预览" loading={previewLoadingId === row.id} onClick={() => preview(row)} /></IconTooltip>{can(company, 'edit') && <IconTooltip title="编辑"><Button type="text" size="small" icon={<EditOutlined />} aria-label="编辑" onClick={() => setEditor({ open: true, id: row.id })} /></IconTooltip>}{rowActions(row)}{menuItems(row).length > 0 && <IconTooltip title="更多"><Dropdown menu={{ items: menuItems(row) }} trigger={['click']}><Button type="text" size="small" icon={<MoreOutlined />} aria-label="更多" /></Dropdown></IconTooltip>}</div> },
  ];

  return (
    <div className="page-container">
      <div className="page-heading"><div><span className="eyebrow">PRODUCT LIBRARY</span><h1>产品信息</h1><p>配置完整电池档案并直接发布至公开追溯页；展开产品行可管理子产品与发布二维码。</p></div><Space wrap><Button icon={<DownloadOutlined />} onClick={() => downloadFile('/products/import/template', '电池产品导入模板.xlsx')}>Excel 导入模板</Button>{can(company, 'edit') && <Button icon={<FileExcelOutlined />} onClick={openImport}>批量导入</Button>}{can(company, 'edit') && <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditor({ open: true, id: null })}>新建产品</Button>}</Space></div>
      <Modal
        title="批量导入产品"
        open={importOpen}
        onCancel={() => !importing && setImportOpen(false)}
        maskClosable={!importing}
        closable={!importing}
        footer={<Button onClick={() => setImportOpen(false)} disabled={importing}>关闭</Button>}
      >
        <p className="modal-intro">Excel 填写每个产品的识别、规格信息及有害物质、关键原材料明细；其它共用内容默认由所选产品模板提供，Excel 填了会覆盖。</p>
        <Form layout="vertical">
          <Form.Item label="产品模板" required extra="批量导入前需先在「产品模板」页创建模板">
            <Select
              loading={templateLoading}
              showSearch
              optionFilterProp="label"
              placeholder="选择产品模板"
              value={importTemplateId ?? undefined}
              onChange={setImportTemplateId}
              options={templateOptions.map((item) => ({ value: item.id, label: item.name }))}
            />
          </Form.Item>
        </Form>
        {!templateLoading && !templateOptions.length && <Alert
          type="warning"
          showIcon
          message="还没有产品模板"
          description={<span>请先在「产品模板」页创建模板，把共用内容填好后回来导入。<Link to="/templates">前往创建模板</Link></span>}
        />}
        <Space direction="vertical" style={{ width: '100%' }}>
          <Button icon={<DownloadOutlined />} onClick={() => downloadFile('/products/import/template', '电池产品导入模板.xlsx')}>下载 Excel 导入模板</Button>
          <Upload accept=".xlsx" showUploadList={false} disabled={!importTemplateId} customRequest={importExcel}>
            <Button type="primary" icon={<FileExcelOutlined />} loading={importing} disabled={!importTemplateId}>选择 Excel 文件并导入</Button>
          </Upload>
        </Space>
      </Modal>
      <div className="filter-bar"><Input allowClear prefix={<SearchOutlined />} placeholder="搜索型号、名称、批次或客户单号" value={query.keyword} onChange={(event) => setQuery({ ...query, keyword: event.target.value, page: 1 })} onPressEnter={load} /><Select mode="multiple" allowClear placeholder="全部状态（不含已删除）" style={{ minWidth: 260, width: 'auto' }} maxTagCount="responsive" value={query.statuses ? query.statuses.split(',') : []} onChange={(values) => { setSelectedRowKeys([]); setQuery({ ...query, statuses: values.join(','), page: 1 }); }} options={statusOptions} /><Button onClick={load}>查询</Button>{(canPublish || isAdmin) && <Tooltip title={publishDisabledReason}><span style={{ display: 'inline-block' }}><Button type="primary" icon={<SendOutlined />} loading={publishing} disabled={Boolean(publishDisabledReason)} onClick={publishSelected}>批量发布{selectedRowKeys.length ? `（${selectedRowKeys.length}）` : ''}</Button></span></Tooltip>}{isSvip && isAdmin && <Button icon={<TranslationOutlined />} disabled={!selectedRowKeys.length} onClick={repairSelected}>按中文翻译{selectedRowKeys.length ? `（${selectedRowKeys.length}）` : ''}</Button>}{(user?.isSuperuser || user?.impersonating) && <Tooltip title={!selectedRowKeys.length ? '请先在下方列表中勾选要修改的产品' : '把勾选产品（可含子产品）的指定字段统一设为同一内容或清空'}><span style={{ display: 'inline-block' }}><Button icon={<FormOutlined />} disabled={!selectedRowKeys.length} onClick={() => setBatchEditOpen(true)}>批量修改{selectedRowKeys.length ? `（${selectedRowKeys.length}）` : ''}</Button></span></Tooltip>}<Tooltip title={!selectedRowKeys.length ? '请先在下方列表中勾选要导出的产品' : '导出所选主产品及其子产品的公开链接与全部二维码图片（Excel）'}><span style={{ display: 'inline-block' }}><Button icon={<FileExcelOutlined />} loading={exporting} disabled={!selectedRowKeys.length} onClick={exportSelected}>批量导出{selectedRowKeys.length ? `（${selectedRowKeys.length}）` : ''}</Button></span></Tooltip></div>
      <div className="panel table-panel"><Table
        rowKey="id"
        loading={loading}
        columns={columns}
        dataSource={data.items}
        expandable={{
          expandedRowKeys,
          onExpandedRowsChange: (keys) => setExpandedRowKeys(keys),
          expandedRowRender: (row) => <ProductFamilyPanel parent={row} company={company} refreshSignal={familyRefreshSignal} onEdit={(id) => setEditor({ open: true, id })} onPreview={preview} onChanged={load} />,
          rowExpandable: (row) => !row.deletedAt,
        }}
        onRow={(record) => ({
          onClick: (event) => {
            // 回收站中的产品不展开展开面板，也不参与批量操作
            if (record.deletedAt) return;
            // 行内按钮、链接、复选框、展开图标等交互元素不触发展开
            if (event.target?.closest?.('button, a, input, textarea, select, [role="button"], .ant-select, .ant-dropdown, .ant-checkbox-wrapper, .ant-table-row-expand-icon')) return;
            setExpandedRowKeys((keys) => (keys.includes(record.id)
              ? keys.filter((key) => key !== record.id)
              : [...keys, record.id]));
          },
          style: { cursor: 'pointer' },
        })}
        rowSelection={canBatchSelect ? { selectedRowKeys, onChange: setSelectedRowKeys, preserveSelectedRowKeys: true, getCheckboxProps: (row) => ({ disabled: Boolean(row.deletedAt) }) } : undefined}
        scroll={{ x: 1700 }}
        pagination={{ current: query.page, pageSize: query.pageSize, total: data.total, showSizeChanger: false, showTotal: (total) => `共 ${total} 条`, onChange: (page) => setQuery({ ...query, page }) }}
      /></div>
      <Modal
        title={copyTarget ? `复制产品 ${copyTarget.model}` : '复制产品'}
        open={Boolean(copyTarget)}
        onCancel={() => setCopyTarget(null)}
        onOk={() => doCopy()}
        okText="创建副本"
        confirmLoading={copying}
        forceRender
      >
        <p className="modal-intro">将复制该产品的内容与附件为一份草稿。同型号只能有一个主产品，请填写新的产品名称与型号；如需保留原型号，请在展开面板使用「添加子产品」。{copyCompanyOptions.length > 1 && '您有多家企业，可选择把副本直接创建到其他企业。'}</p>
        <Form form={copyForm} layout="vertical">
          {copyCompanyOptions.length > 1 && <Form.Item name="targetCompanyId" label="目标企业" extra="复制到其他企业时，源企业的产品模板与父子关系不会带入，副本作为独立主产品创建" rules={[{ required: true, message: '请选择目标企业' }]}>
            <Select showSearch optionFilterProp="label" options={copyCompanyOptions.map(({ value, label }) => ({ value, label }))} />
          </Form.Item>}
          <Form.Item name="productName" label="新产品名称" rules={[{ required: true, whitespace: true, message: '请填写新产品名称' }, { max: 190, message: '不能超过 190 个字符' }]}>
            <Input placeholder="例如：聚合物锂离子电池 副本" />
          </Form.Item>
          <Form.Item name="model" label="新型号" extra="不可与目标企业现有主产品型号重复" rules={[{ required: true, whitespace: true, message: '请填写新型号' }, { max: 120, message: '不能超过 120 个字符' }]}>
            <Input placeholder="请输入与源产品不同的新型号" />
          </Form.Item>
        </Form>
      </Modal>
      <Modal
        title="批量发布结果"
        open={Boolean(publishResult)}
        onCancel={() => setPublishResult(null)}
        footer={<Button onClick={() => setPublishResult(null)}>关闭</Button>}
      >
        {publishResult && <Alert
          type={publishResult.failed?.length ? 'warning' : 'success'}
          showIcon
          message={publishResult.message}
          description={<div>
            <p>成功发布 {publishResult.published?.length || 0} 个，跳过 {publishResult.skipped?.length || 0} 个。</p>
            {publishResult.failed?.length > 0 && <div style={{ maxHeight: 220, overflow: 'auto' }}>
              <b>失败产品（已保留勾选，可重试）：</b>
              <ul>{publishResult.failed.map((item) => <li key={item.id}>{item.model || `产品 #${item.id}`}：{item.message}</li>)}</ul>
            </div>}
          </div>}
        />}
      </Modal>
      <Modal
        title="按中文批量翻译"
        open={repair.open}
        onCancel={closeRepair}
        closable={!repair.running}
        maskClosable={!repair.running}
        keyboard={!repair.running}
        footer={<Button onClick={closeRepair} disabled={repair.running}>关闭</Button>}
      >
        {repair.running && <div>
          <Progress percent={repair.progress.total ? Math.round(repair.progress.done / repair.progress.total * 100) : 0} status="active" />
          <p className="muted">{repair.queuePosition ? `翻译任务排队中（第 ${repair.queuePosition} 位），请勿重复提交。` : `正在处理 ${repair.progress.done}/${repair.progress.total}${repair.language ? ` · ${repair.language}` : ''}，请勿重复提交。`}</p>
        </div>}
        {repair.error && <Alert type="error" showIcon message="批量纠错未完成" description={repair.error} />}
        {repair.result && <Alert
          type={repair.result.failed?.length ? 'warning' : 'success'}
          showIcon
          message={`处理完成：成功 ${repair.result.repaired}/${repair.result.total} 个产品`}
          description={<div>
            {repair.result.failed?.length > 0 && <div style={{ maxHeight: 160, overflow: 'auto', marginBottom: 8 }}>
              <b>失败产品（已保留勾选，可重试）：</b>
              <ul>{repair.result.failed.map((item) => <li key={item.id}>{item.model}：{item.message}</li>)}</ul>
            </div>}
            {repair.result.warnings?.length > 0 && <details>
              <summary>{repair.result.warnings.length} 条翻译警告，对应内容优先回退英文</summary>
              <ul style={{ maxHeight: 140, overflow: 'auto' }}>{repair.result.warnings.slice(0, 20).map((item, index) => <li key={index}>{item}</li>)}</ul>
            </details>}
            <p style={{ marginBottom: 0 }}>已发布产品需重新发布后，公开页才会使用纠错后的内容。</p>
          </div>}
        />}
      </Modal>
      <ProductForm
        open={editor.open}
        productId={editor.id}
        initialTab={editor.tab}
        highlightAttachmentId={editor.highlight}
        onClose={() => setEditor({ open: false, id: null })}
        onSaved={(createdId) => {
          load();
          // 新建用返回的新 id，编辑用当前打开的产品 id：保存后自动展开，方便继续生成二维码
          const targetId = Number(createdId || editor.id);
          if (!Number.isSafeInteger(targetId) || targetId <= 0) return;
          setExpandedRowKeys((keys) => (keys.includes(targetId) ? keys : [...keys, targetId]));
          if (createdId && !data.items.some((item) => Number(item.id) === targetId)) {
            setQuery((current) => ({ ...current, page: 1 }));
          }
        }}
      />
      <ProductPreviewModal
        data={previewData}
        onClose={() => setPreviewData(null)}
        onPrevious={() => navigatePreview(-1)}
        onNext={() => navigatePreview(1)}
        previousDisabled={!hasPreviousPreview}
        nextDisabled={!hasNextPreview}
        navigationLoading={previewNavLoading}
      />
      <VerificationDrawer product={verifyTarget} onClose={() => setVerifyTarget(null)} />
      <BatchProductEditModal
        open={batchEditOpen}
        productIds={selectedRowKeys}
        onClose={() => setBatchEditOpen(false)}
        onDone={() => { load(); scheduleFamilyRefresh(); }}
      />
    </div>
  );
}
