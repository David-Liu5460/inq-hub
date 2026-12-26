import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { Alert, Button, Checkbox, DatePicker, Empty, Form, Input, List, Modal, Progress, Radio, Select, Space, Spin, Switch, Tag, Tooltip, Upload, message } from 'antd';
import {
  CheckCircleFilled, CloudUploadOutlined, DeleteOutlined, DownloadOutlined, EditOutlined, EyeOutlined, FilePdfOutlined, InboxOutlined,
  PlusCircleOutlined, PlusOutlined, ShareAltOutlined, UndoOutlined, UploadOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import api from '../api';
import { can, useApp } from '../store';
import SelectMenu from './SelectMenu';
import DocDeclarationUploader from './DocDeclarationUploader';
import AttachmentPreviewModal from './AttachmentPreviewModal';
import AttachmentShareModal from './AttachmentShareModal';
import {
  ATTACHMENT_TYPES, ATTACHMENT_TYPE_LABELS, MAX_REPORT_ATTACHMENTS as MAX_ATTACHMENTS, STANDARD_CERTIFICATES,
  STANDARD_CERTIFICATE_OPTIONS, isDocAttachment, resolveAttachmentDisplayName,
} from '../../../shared/productOptions.js';

/** 报告是否已过期（有效期为空表示长期有效，不算过期）。 */
const isExpired = (date) => (date ? dayjs(date).diff(dayjs().startOf('day'), 'day') < 0 : false);

const MAX_FILE_BYTES = 30 * 1024 * 1024;

async function postAttachment(productId, file, values) {
  const body = new FormData();
  body.append('file', file);
  body.append('displayName', values.displayName || '');
  body.append('displayNameEn', values.displayNameEn || '');
  body.append('reportType', values.reportType || 'report');
  body.append('standardType', values.standardType || '');
  body.append('reportNo', values.reportNo || '');
  body.append('validUntil', values.validUntil ? dayjs(values.validUntil).format('YYYY-MM-DD') : '');
  body.append('downloadable', values.downloadable === false ? '0' : '1');
  await api.post(`/products/${productId}/attachments`, body);
}

/** 证书报告清单：16 项常见证书报告，一眼看出缺哪些。非强制，点哪项就按该项上传；已上传的点了定位到对应附件。 */
function StandardChecklist({ attachments, editable, remaining, onPick }) {
  const countOf = (value) => attachments.filter((item) => item.standardType === value).length;
  const done = STANDARD_CERTIFICATES.filter((item) => countOf(item.value)).length;
  return (
    <div className="cert-checklist">
      <div className="cert-checklist-head">
        <b>证书报告清单</b>
        <span className="muted">已上传 {done} / {STANDARD_CERTIFICATES.length} 项。非强制，仅用于核对；清单外的报告和证书用下方按钮添加。</span>
      </div>
      <div className="cert-checklist-grid">
        {STANDARD_CERTIFICATES.map((item) => {
          const count = countOf(item.value);
          return (
            <Tooltip key={item.value} title={count ? `已上传 ${count} 份，点击定位` : (editable && remaining > 0 ? `点击上传「${item.name}」` : item.nameEn)}>
              <button
                type="button" className={`cert-chip${count ? ' is-done' : ''}`} aria-label={`${item.name}：${count ? `已上传 ${count} 份` : '未上传'}`}
                disabled={!count && !(editable && remaining > 0)} onClick={() => onPick(item)}
              >
                {count ? <CheckCircleFilled /> : <PlusCircleOutlined />}
                <span>{item.name}</span>
                {count > 1 && <em>×{count}</em>}
              </button>
            </Tooltip>
          );
        })}
      </div>
    </div>
  );
}

/** 每份报告一个独立表单区块：展示名称、类型、编号、有效期 + 可一次选择多个 PDF。preset 为从清单点进来时的预填项。
 *  autoOpenPicker：从证书报告清单点进来时，区块挂在列表最下方（附件多时在可视区外），挂载后滚到可见位置并直接弹出选文件框。 */
const ReportFormBlock = forwardRef(function ReportFormBlock({ index, preset, productId, remaining, autoOpenPicker, onUploaded, onRemove, onPendingCount }, ref) {
  const [form] = Form.useForm();
  const [files, setFiles] = useState([]);
  const [uploading, setUploading] = useState(0);
  const pendingRef = useRef(0);
  const selectionRef = useRef({ files: [], timer: null });
  const rootRef = useRef(null);
  const pickerOpenedRef = useRef(false);

  // 浏览器只允许在用户的点击操作仍有效时程序化打开选文件框，所以必须在挂载的同步阶段立即触发，不能放进定时器。
  // opened 标记只在首次挂载时触发一次：开发环境严格模式会重复执行副作用，否则会连续弹两次。
  useLayoutEffect(() => {
    if (!autoOpenPicker || pickerOpenedRef.current) return;
    pickerOpenedRef.current = true;
    const root = rootRef.current;
    if (!root) return;
    root.scrollIntoView({ block: 'center', behavior: 'smooth' });
    // 个别浏览器拦截程序化弹框时，区块已滚动到可见位置并有高亮，用户仍可直接点拖拽区
    root.querySelector('input[type="file"]')?.click();
  }, [autoOpenPicker]);

  // 回调放在 ref 里：父组件每次渲染都会传入新的函数，直接放进依赖会「更新状态 → 重渲染 → 再更新」死循环
  const pendingCountRef = useRef(onPendingCount);
  pendingCountRef.current = onPendingCount;
  useEffect(() => {
    pendingCountRef.current?.(files.length);
    return () => pendingCountRef.current?.(0);
  }, [files.length]);

  useImperativeHandle(ref, () => ({
    hasFile: () => files.length > 0,
    fileCount: () => files.length,
    upload: async (pid) => {
      if (!files.length) return 0;
      const values = form.getFieldsValue();
      const isBatch = files.length > 1;
      let count = 0;
      for (const item of files) {
        await postAttachment(pid, item, { ...values, displayName: resolveAttachmentDisplayName(values.displayName, item.name, isBatch) });
        count += 1;
      }
      return count;
    },
  }));

  const uploadFile = async (file, isBatch) => {
    const values = form.getFieldsValue();
    const displayName = resolveAttachmentDisplayName(values.displayName, file.name, isBatch);
    pendingRef.current += 1;
    setUploading(pendingRef.current);
    try {
      await postAttachment(productId, file, { ...values, displayName });
      message.success(`${file.name} 已上传`);
    } catch {
      message.error(`${file.name} 上传失败，请重试`);
    } finally {
      pendingRef.current -= 1;
      setUploading(pendingRef.current);
      if (pendingRef.current === 0) onUploaded();
    }
  };

  const beforeUpload = (selected) => {
    if (selected.type !== 'application/pdf' && !/\.pdf$/i.test(selected.name)) { message.error('只能上传 PDF 文件'); return Upload.LIST_IGNORE; }
    if (selected.size > MAX_FILE_BYTES) { message.error('单个文件不能超过 30MB'); return Upload.LIST_IGNORE; }
    const selection = selectionRef.current;
    selection.files.push(selected);
    if (selection.timer) clearTimeout(selection.timer);
    selection.timer = setTimeout(() => { selection.files = []; }, 400);
    const isBatch = selection.files.length > 1;
    if (selection.files.length > remaining) { message.error(`最多还能上传 ${remaining} 份附件`); return Upload.LIST_IGNORE; }
    if (!productId) {
      setFiles((current) => [...current, selected]);
      const currentName = String(form.getFieldValue('displayName') || '').trim();
      if (!isBatch && !currentName) form.setFieldValue('displayName', selected.name);
      return false;
    }
    uploadFile(selected, isBatch);
    return false;
  };

  return (
    <div className={`attachment-form-block${autoOpenPicker ? ' is-new' : ''}`} ref={rootRef}>
      <div className="attachment-add-head"><b>{preset ? preset.name : `检测报告 / 合规附件 ${index}`}</b><Button type="text" danger icon={<DeleteOutlined />} onClick={onRemove}>移除</Button></div>
      <Form form={form} layout="vertical" component={false} initialValues={preset ? {
        displayName: preset.name, displayNameEn: preset.nameEn, reportType: preset.reportType, standardType: preset.value,
      } : undefined}>
        <div className="attachment-form-grid">
          <Form.Item name="displayName" label="展示名称" extra="留空默认使用文件名；批量上传时逐份取各自文件名"><Input maxLength={255} placeholder="例如：IEC 62133 测试报告" /></Form.Item>
          <Form.Item name="displayNameEn" label="英文展示名称" extra="选填，公开档案英文环境优先展示"><Input maxLength={255} placeholder="例如：IEC 62133 Test Report" /></Form.Item>
          <Form.Item name="reportType" label="附件类型" initialValue={preset?.reportType || 'report'}><Radio.Group optionType="button" buttonStyle="solid" options={ATTACHMENT_TYPES} /></Form.Item>
          <Form.Item name="standardType" hidden><Input /></Form.Item>
          <Form.Item name="reportNo" label="报告/证书编号"><Input placeholder="例如：IEC-2026-001" /></Form.Item>
          <Form.Item name="validUntil" label="有效期至" extra="留空表示长期有效"><DatePicker style={{ width: '100%' }} placeholder="留空表示长期有效" /></Form.Item>
        </div>
        <Form.Item name="downloadable" label="允许下载" valuePropName="checked" initialValue={false} extra="默认不允许下载；开启后公开档案提供下载入口">
          <Switch checkedChildren="可下载" unCheckedChildren="仅在线预览" />
        </Form.Item>
      </Form>
      {!productId && files.length > 0 ? (
        <div className="attachment-file-list">
          {files.map((file, position) => (
            <div className="attachment-file-chip" key={`${file.name}-${position}`}>
              <FilePdfOutlined /><span>{file.name}</span>
              <Button type="text" size="small" onClick={() => setFiles((current) => current.filter((_, i) => i !== position))}>移除</Button>
            </div>
          ))}
          <span className="muted">保存产品时自动上传 {files.length} 份文件</span>
        </div>
      ) : (
        <Upload.Dragger multiple beforeUpload={beforeUpload} showUploadList={false} accept=".pdf,application/pdf" disabled={uploading > 0}>
          <p className="ant-upload-drag-icon"><InboxOutlined /></p>
          <p className="ant-upload-text">{uploading ? '正在上传…' : productId ? '上传这份报告的 PDF 文件' : '选择这份报告的 PDF 文件'}</p>
          <p className="ant-upload-hint">{uploading ? '请稍候' : productId ? '可一次选择多个 PDF，选择后立即上传保存；单个不超过 30MB' : '可一次选择多个 PDF，保存产品时自动上传；单个不超过 30MB'}</p>
        </Upload.Dragger>
      )}
    </div>
  );
});

const AttachmentManager = forwardRef(function AttachmentManager({ productId, attachments = [], productStatus, onChange, highlightId }, ref) {
  const { company } = useApp();
  const [editForm] = Form.useForm();
  const [editing, setEditing] = useState(null);
  // 页内查看：弹窗预览，不新开窗口暴露文件地址
  const [previewItem, setPreviewItem] = useState(null);
  // 单独分享设置：给附件生成一条可以单独发给客户的链接（不影响公开页展示）
  const [shareItem, setShareItem] = useState(null);
  const [blocks, setBlocks] = useState([]);
  const [focusId, setFocusId] = useState(null);
  const [pendingCounts, setPendingCounts] = useState({});
  const [selectedKeys, setSelectedKeys] = useState([]);
  const [bulkType, setBulkType] = useState(undefined);
  const [bulkDownloadable, setBulkDownloadable] = useState(undefined);
  const [bulkValidUntil, setBulkValidUntil] = useState(undefined);
  const [bulkSaving, setBulkSaving] = useState(false);
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchFiles, setBatchFiles] = useState([]);
  const [batchProgress, setBatchProgress] = useState({ uploading: false, done: 0, failed: 0, total: 0 });
  // 附件回收站：默认展示正常附件，切到「已删除」后单独拉取回收站列表
  const [showDeleted, setShowDeleted] = useState(false);
  const [deletedItems, setDeletedItems] = useState([]);
  const [deletedLoading, setDeletedLoading] = useState(false);
  const blockRefs = useRef(new Map());
  const docUploaderRef = useRef(null);
  const nextId = useRef(1);
  const pendingTotal = Object.values(pendingCounts).reduce((sum, count) => sum + count, 0);
  // 符合性声明（DOC）走单独的上传区，不计入检测报告 / 证书的数量与清单
  const docs = attachments.filter(isDocAttachment);
  const reports = attachments.filter((item) => !isDocAttachment(item));
  const used = reports.length + pendingTotal;
  const remaining = Math.max(0, MAX_ATTACHMENTS - used);

  const loadDeleted = useCallback(async () => {
    if (!productId) { setDeletedItems([]); return; }
    setDeletedLoading(true);
    try {
      const result = await api.get(`/products/${productId}/attachments`, { params: { statuses: 'deleted' }, silent: true });
      setDeletedItems(Array.isArray(result) ? result : []);
    } catch { setDeletedItems([]); }
    finally { setDeletedLoading(false); }
  }, [productId]);
  useEffect(() => { if (showDeleted) void loadDeleted(); }, [showDeleted, loadDeleted]);

  const restoreAttachment = async (id) => {
    try {
      const result = await api.post(`/products/${productId}/attachments/${id}/restore`);
      message.success(result.message || '附件已恢复');
      await loadDeleted();
      onChange();
    } catch (error) { message.error(error?.friendlyMessage || '恢复失败'); }
  };

  useImperativeHandle(ref, () => ({
    uploadPending: async (pid) => {
      let count = await (docUploaderRef.current?.uploadPending(pid) || 0);
      for (const id of blocks) {
        const block = blockRefs.current.get(id);
        if (block?.hasFile()) { count += await block.upload(pid); }
      }
      if (count) { setBlocks([]); setPendingCounts({}); blockRefs.current.clear(); presetsRef.current.clear(); }
      return count;
    },
  }), [blocks]);

  // preset：从证书报告清单点进来时，预填该项的名称、类型与清单项标识
  const presetsRef = useRef(new Map());
  const addBlock = (preset) => { const id = nextId.current++; if (preset) presetsRef.current.set(id, preset); setBlocks((current) => [...current, id]); };
  const removeBlock = (id) => {
    blockRefs.current.delete(id); presetsRef.current.delete(id);
    setPendingCounts((current) => { const next = { ...current }; delete next[id]; return next; });
    setBlocks((current) => current.filter((item) => item !== id));
  };
  // 点清单项：已上传的定位到对应附件，没上传的新增一个预填好的上传区块（并直接弹出选文件框）
  const pickStandard = (item) => {
    const existing = reports.find((attachment) => attachment.standardType === item.value);
    if (existing) { setFocusId(existing.id); return; }
    addBlock(item);
  };
  const reportPendingCount = (id, count) => setPendingCounts((current) => (current[id] === count ? current : { ...current, [id]: count }));

  // 批量设置：仅提交用户实际选择过的项，未选择的字段保持原值
  const resetBulk = () => { setSelectedKeys([]); setBulkType(undefined); setBulkDownloadable(undefined); setBulkValidUntil(undefined); };
  const applyBulk = async () => {
    const ids = selectedKeys.filter((id) => attachments.some((item) => item.id === id));
    if (!ids.length) return;
    const payload = {};
    if (bulkType !== undefined) payload.reportType = bulkType;
    if (bulkDownloadable !== undefined) payload.downloadable = bulkDownloadable;
    if (bulkValidUntil !== undefined) payload.validUntil = bulkValidUntil ? dayjs(bulkValidUntil).format('YYYY-MM-DD') : '';
    if (!Object.keys(payload).length) { message.warning('请先选择要批量设置的内容'); return; }
    setBulkSaving(true);
    try {
      await Promise.all(ids.map((id) => api.put(`/products/${productId}/attachments/${id}`, payload)));
      message.success(`已更新 ${ids.length} 份附件`);
      resetBulk();
      onChange();
    } catch {
      message.error('批量更新失败，请重试');
    } finally { setBulkSaving(false); }
  };

  // 批量上传：按默认规则一次创建多份附件（检测报告 / 长期有效 / 仅在线预览 / 展示名称取文件名）
  const openBatch = () => { setBatchFiles([]); setBatchProgress({ uploading: false, done: 0, failed: 0, total: 0 }); setBatchOpen(true); };
  const batchBeforeUpload = (selected) => {
    if (selected.type !== 'application/pdf' && !/\.pdf$/i.test(selected.name)) { message.error('只能上传 PDF 文件'); return Upload.LIST_IGNORE; }
    if (selected.size > MAX_FILE_BYTES) { message.error('单个文件不能超过 30MB'); return Upload.LIST_IGNORE; }
    setBatchFiles((current) => {
      if (current.length >= remaining) { message.error(`最多还能上传 ${remaining} 份附件`); return current; }
      return [...current, selected];
    });
    return false;
  };
  const startBatchUpload = async () => {
    if (!batchFiles.length) return;
    setBatchProgress({ uploading: true, done: 0, failed: 0, total: batchFiles.length });
    let done = 0;
    let failed = 0;
    for (const file of batchFiles) {
      try {
        await postAttachment(productId, file, { displayName: file.name, reportType: 'report', reportNo: '', validUntil: null, downloadable: false });
        done += 1;
      } catch {
        failed += 1;
      }
      setBatchProgress({ uploading: true, done, failed, total: batchFiles.length });
    }
    setBatchProgress({ uploading: false, done, failed, total: batchFiles.length });
    message.success(`已上传 ${done} 份附件${failed ? `，${failed} 份失败请重试` : ''}`);
    setBatchOpen(false);
    onChange();
  };

  const saveEdit = async () => {
    const values = await editForm.validateFields();
    // standardType 传空字符串表示移出清单项
    await api.put(`/products/${productId}/attachments/${editing.id}`, { ...values, standardType: values.standardType || '', validUntil: values.validUntil?.format('YYYY-MM-DD') });
    message.success('报告信息已更新，提醒计划已重置');
    setEditing(null); onChange();
  };
  const remove = async (id) => {
    Modal.confirm({
      title: '把这份检测报告或证书移入回收站？',
      content: '公开链接立即失效；文件与访问记录保留，可在「已删除」筛选中恢复。',
      okText: '移入回收站', okButtonProps: { danger: true },
      onOk: async () => {
        await api.delete(`/products/${productId}/attachments/${id}`);
        message.success('已移入回收站，可在附件区右上角「已删除（回收站）」中恢复');
        onChange();
      },
    });
  };
  // 批量删除勾选的附件：二次确认时列出文件名，避免误删
  const removeSelected = () => {
    const targets = attachments.filter((item) => selectedKeys.includes(item.id));
    if (!targets.length) { message.warning('请先勾选要删除的附件'); return; }
    const go = () => Modal.confirm({
      title: `确认把这 ${targets.length} 份附件移入回收站？`,
      content: <div>
        <p>公开链接立即失效；文件与访问记录保留，可在「已删除」筛选中恢复。</p>
        <ul className="attachment-remove-list">{targets.map((item) => <li key={item.id}>{item.displayName || item.originalName}</li>)}</ul>
      </div>,
      okText: '移入回收站', okButtonProps: { danger: true },
      onOk: async () => {
        const result = await api.post(`/products/${productId}/attachments/batch-delete`, { ids: targets.map((item) => item.id) });
        message.success(result.message || '附件已移入回收站');
        resetBulk();
        onChange();
      },
    });
    targets.length > 1 ? Modal.confirm({
      title: `移入回收站勾选的 ${targets.length} 份附件？`, content: '公开链接立即失效，可在「已删除」筛选中恢复。',
      okText: '继续', okButtonProps: { danger: true }, onOk: go,
    }) : go();
  };
  const expiry = (date) => {
    if (!date) return <Tag>长期有效</Tag>;
    const days = dayjs(date).diff(dayjs().startOf('day'), 'day');
    return <Tag color={days < 0 ? 'red' : days <= 30 ? 'orange' : 'green'}>{days < 0 ? `已过期 ${Math.abs(days)} 天` : `${days} 天后到期`}</Tag>;
  };

  // 从报告预警跳转过来时，滚动并高亮对应附件
  useEffect(() => {
    const targetId = focusId || highlightId;
    if (!targetId) return undefined;
    const timer = window.setTimeout(() => {
      const target = document.querySelector(`[data-attachment-id="${targetId}"]`);
      target?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 400);
    return () => window.clearTimeout(timer);
  }, [highlightId, focusId, attachments.length]);

  return (
    <div className="attachment-manager">
      <div className="attachment-summary">
        <Tag color={remaining ? 'green' : 'orange'}>{used} / {MAX_ATTACHMENTS} 份</Tag>
        <Select size="small" value={showDeleted ? 'deleted' : 'active'} style={{ width: 150 }} aria-label="附件状态筛选"
          options={[{ value: 'active', label: '正常附件' }, { value: 'deleted', label: '已删除（回收站）' }]}
          onChange={(value) => { setShowDeleted(value === 'deleted'); resetBulk(); }} />
        {!showDeleted && productId && can(company, 'edit') && remaining > 0 && (
          <Button size="small" icon={<CloudUploadOutlined />} onClick={openBatch}>批量上传</Button>
        )}
      </div>
      {showDeleted ? (
        <div className="attachment-recycle">
          {productId ? (
            <Spin spinning={deletedLoading}>
              <List dataSource={deletedItems} locale={{ emptyText: '回收站里没有附件' }}
                renderItem={(item) => (
                  <List.Item actions={can(company, 'delete') ? [
                    <Button key="restore" type="link" size="small" icon={<UndoOutlined />} onClick={() => restoreAttachment(item.id)}>恢复</Button>,
                  ] : []}>
                    <List.Item.Meta
                      title={<Space>{item.displayName || item.originalName}<Tag color="default">已删除</Tag></Space>}
                      description={`${item.originalName} · ${ATTACHMENT_TYPE_LABELS[item.reportType] || '检测报告'} · 删除于 ${String(item.deletedAt || '').replace('T', ' ').slice(0, 16) || '—'}`}
                    />
                  </List.Item>
                )} />
            </Spin>
          ) : <Empty description="保存产品后可在这里查看已删除的附件" />}
        </div>
      ) : <>
      <DocDeclarationUploader
        ref={docUploaderRef}
        productId={productId}
        items={docs}
        editable={can(company, 'edit')}
        onChange={onChange}
      />
      <StandardChecklist attachments={reports} editable={can(company, 'edit')} remaining={remaining} onPick={pickStandard} />
      {productStatus === 'published' && (
        <Alert type="info" showIcon message="附件属于已发布档案：新增、修改或删除后需重新发布，公开追溯页才会更新。" />
      )}
      {selectedKeys.length > 0 && (
        <div className="attachment-bulk-bar">
          <span className="attachment-bulk-count">已选 {selectedKeys.length} 项</span>
          <SelectMenu allowClear placeholder="设置附件类型" value={bulkType} onChange={(value) => setBulkType(value === undefined ? undefined : value)} options={ATTACHMENT_TYPES} />
          <SelectMenu allowClear placeholder="设置下载权限" value={bulkDownloadable} onChange={(value) => setBulkDownloadable(value === undefined ? undefined : value)} options={[{ value: true, label: '可下载' }, { value: false, label: '仅在线预览' }]} />
          <DatePicker allowClear placeholder="设置有效期" value={bulkValidUntil === undefined ? null : bulkValidUntil} onChange={(value) => setBulkValidUntil(value ?? null)} />
          <Button type="primary" loading={bulkSaving} onClick={applyBulk}>批量应用</Button>
          {productId && can(company, 'delete') && <Button danger onClick={removeSelected}>批量删除</Button>}
          <Button onClick={resetBulk}>取消选择</Button>
        </div>
      )}
      {productId && reports.length > 0 && can(company, 'edit') && (
        <div className="attachment-select-bar">
          <Checkbox
            checked={selectedKeys.length > 0 && reports.every((item) => selectedKeys.includes(item.id))}
            indeterminate={selectedKeys.length > 0 && !reports.every((item) => selectedKeys.includes(item.id))}
            onChange={(event) => setSelectedKeys(event.target.checked ? reports.map((item) => item.id) : [])}
          >
            全选
          </Checkbox>
          <span className="muted">勾选后可批量设置类型 / 下载权限 / 有效期，或批量删除</span>
        </div>
      )}
      {productId && <List
        dataSource={reports}
        locale={{ emptyText: '暂未上传检测报告或证书' }}
        renderItem={(item) => (
        <List.Item
          data-attachment-id={item.id}
          className={item.id === (focusId || highlightId) ? (isExpired(item.validUntil) ? 'attachment-item-expired' : 'attachment-item-warning') : undefined}
          actions={[<Button key="view" type="link" size="small" icon={<EyeOutlined />} onClick={() => setPreviewItem(item)}>查看</Button>, can(company, 'edit') && <Button key="share" type="link" size="small" icon={<ShareAltOutlined />} onClick={() => setShareItem(item)}>单独分享</Button>, can(company, 'edit') && <Button key="edit" type="text" icon={<EditOutlined />} onClick={() => { setEditing(item); editForm.setFieldsValue({ displayName: item.displayName, displayNameEn: item.displayNameEn, reportType: item.reportType || 'report', standardType: item.standardType || undefined, reportNo: item.reportNo, validUntil: item.validUntil ? dayjs(item.validUntil) : null, downloadable: item.downloadable === undefined ? false : Boolean(Number(item.downloadable)) }); }} />, can(company, 'delete') && <Button key="delete" type="text" danger icon={<DeleteOutlined />} onClick={() => remove(item.id)} />].filter(Boolean)}>
          {/* antd List 不支持 rowSelection，勾选框手动渲染在行首 */}
          <List.Item.Meta
            avatar={can(company, 'edit')
              ? <Checkbox className="attachment-select" aria-label={`选择 ${item.displayName || item.originalName}`} checked={selectedKeys.includes(item.id)} onChange={(event) => setSelectedKeys(event.target.checked ? [...selectedKeys, item.id] : selectedKeys.filter((key) => key !== item.id))} />
              : <FilePdfOutlined className="pdf-icon" />}
            title={<Space>{can(company, 'edit') && <FilePdfOutlined className="pdf-icon" />}{item.displayName || item.originalName}{expiry(item.validUntil)}<Tag color={item.downloadable === 0 ? 'orange' : 'green'}>{item.downloadable === 0 ? '仅在线预览' : '可下载'}</Tag>{(item.shareEnabled || item.sharePath) && <Tag color="purple">单独分享</Tag>}</Space>} description={<>{item.displayNameEn && <div className="attachment-name-en">EN: {item.displayNameEn}</div>}{`${item.originalName} · ${ATTACHMENT_TYPE_LABELS[item.reportType] || '检测报告'} · ${item.reportNo || '无编号'} · ${item.validUntil || '长期有效'}`}</>} />
        </List.Item>
      )} />}
      {can(company, 'edit') && <>
        {blocks.map((id, index) => (
          <ReportFormBlock
            key={id} index={attachments.length + index + 1} preset={presetsRef.current.get(id)} productId={productId} remaining={remaining}
            autoOpenPicker={Boolean(presetsRef.current.get(id))}
            ref={(block) => { if (block) blockRefs.current.set(id, block); else blockRefs.current.delete(id); }}
            onPendingCount={(count) => reportPendingCount(id, count)}
            onUploaded={() => { removeBlock(id); onChange(); }}
            onRemove={() => removeBlock(id)}
          />
        ))}
        {remaining > 0 ? (
          <Button block type="dashed" icon={<PlusOutlined />} onClick={() => addBlock()}>添加其它报告 / 证书（清单外）</Button>
        ) : (
          <Alert type="info" showIcon message={`每个产品最多可关联 ${MAX_ATTACHMENTS} 份检测报告或合规附件，如需更换请先删除旧文件。`} />
        )}
      </>}
      <Modal
        title="批量上传附件"
        open={batchOpen}
        onCancel={() => { if (!batchProgress.uploading) setBatchOpen(false); }}
        footer={[
          <Button key="cancel" onClick={() => setBatchOpen(false)} disabled={batchProgress.uploading}>取消</Button>,
          <Button key="start" type="primary" loading={batchProgress.uploading} disabled={!batchFiles.length} onClick={startBatchUpload}>
            {batchProgress.uploading ? '上传中…' : `开始上传（${batchFiles.length}）`}
          </Button>,
        ]}
        width="min(640px, 94vw)"
      >
        <Upload.Dragger multiple beforeUpload={batchBeforeUpload} showUploadList={false} accept=".pdf,application/pdf" disabled={batchProgress.uploading}>
          <p className="ant-upload-drag-icon"><InboxOutlined /></p>
          <p className="ant-upload-text">点击或拖拽多个 PDF 到此处</p>
          <p className="ant-upload-hint">可一次选择多个 PDF，单个不超过 30MB；还可上传 {remaining} 份</p>
        </Upload.Dragger>
        {batchFiles.length > 0 && (
          <ul className="batch-upload-list">
            {batchFiles.map((file, index) => (
              <li key={`${file.name}-${index}`}>
                <FilePdfOutlined /><span>{file.name}</span>
                {!batchProgress.uploading && (
                  <Button type="text" size="small" onClick={() => setBatchFiles((current) => current.filter((_, i) => i !== index))}>移除</Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {batchProgress.uploading && (
          <Progress percent={Math.round(((batchProgress.done + batchProgress.failed) / Math.max(1, batchProgress.total)) * 100)} status="active" />
        )}
        <p className="form-hint">
          批量上传按默认规则创建：附件类型=检测报告、有效期=长期有效、仅在线预览（不允许下载）、公开展示名称=文件名。上传后可在列表中勾选批量调整类型、下载权限与有效期。
        </p>
      </Modal>
      <Modal title="编辑报告信息" open={Boolean(editing)} onCancel={() => setEditing(null)} onOk={saveEdit} okText="保存">
        <Form form={editForm} layout="vertical"><Form.Item name="displayName" label="公开自定义展示名称"><Input maxLength={255} placeholder="留空时使用原始文件名" /></Form.Item><Form.Item name="displayNameEn" label="英文展示名称" extra="公开档案英文环境优先展示；留空则回退中文名称"><Input maxLength={255} placeholder="例如：IEC 62133 Test Report" /></Form.Item><Form.Item name="reportType" label="附件类型"><Radio.Group optionType="button" buttonStyle="solid" options={ATTACHMENT_TYPES} /></Form.Item><Form.Item name="standardType" label="所属清单项" extra="清单外的报告和证书留空即可"><Select allowClear placeholder="清单外（其它报告 / 证书）" options={STANDARD_CERTIFICATE_OPTIONS} /></Form.Item><Form.Item name="reportNo" label="报告编号"><Input /></Form.Item><Form.Item name="validUntil" label="有效期至"><DatePicker style={{ width: '100%' }} placeholder="留空表示长期有效" /></Form.Item><Form.Item name="downloadable" label="允许下载" valuePropName="checked" extra="关闭后公开档案仍可在线预览，但不提供下载入口"><Switch checkedChildren="可下载" unCheckedChildren="仅在线预览" /></Form.Item></Form>
        <p className="form-hint"><UploadOutlined /> 修改有效期后，30/7/3/1 天提醒将按新日期重新计算。</p>
      </Modal>
      <AttachmentPreviewModal item={previewItem} onClose={() => setPreviewItem(null)} />
      {/* 附件列表刷新后用列表里的最新数据渲染弹窗，分享状态与列表保持一致 */}
      <AttachmentShareModal
        item={attachments.find((item) => item.id === shareItem?.id) || null}
        productId={productId}
        onChange={onChange}
        onClose={() => setShareItem(null)}
      />
      </>}
    </div>
  );
});

export default AttachmentManager;
