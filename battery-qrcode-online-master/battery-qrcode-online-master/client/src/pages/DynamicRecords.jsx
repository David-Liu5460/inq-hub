import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Button, DatePicker, Form, Input, InputNumber, Modal, Select, Space, Statistic, Table, Tag, message } from 'antd';
import { PlusOutlined, ReloadOutlined, StopOutlined, UploadOutlined } from '@ant-design/icons';
import api from '../api';
import { can, useApp } from '../store';

const TYPE_LABEL = {}; // 由 /dynamic-records/options 填充

/** 使用后档案（动态数据层）：SoH、循环次数、维修、梯次利用、回收去向。记录不进入发布快照，作废不物理删除。 */
export default function DynamicRecords() {
  const { company } = useApp();
  const canEdit = can(company, 'edit');
  const [form] = Form.useForm();
  const [products, setProducts] = useState([]);
  const [types, setTypes] = useState([]);
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [summary, setSummary] = useState(null);
  const [filters, setFilters] = useState({ productId: null, type: null, serialNo: '', batchNo: '' });
  const [loading, setLoading] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importing, setImporting] = useState(false);

  const loadOptions = useCallback(async () => {
    if (!company?.id) return;
    try {
      const data = await api.get('/dynamic-records/options');
      setProducts(data.products || []);
      setTypes(data.recordTypes || []);
      data.recordTypes?.forEach((item) => { TYPE_LABEL[item.value] = item.label; });
    } catch { /* 拦截器已提示 */ }
  }, [company?.id]);

  const load = useCallback(async () => {
    if (!company?.id) return;
    setLoading(true);
    try {
      const params = { page };
      if (filters.productId) params.productId = filters.productId;
      if (filters.type) params.type = filters.type;
      if (filters.serialNo.trim()) params.serialNo = filters.serialNo.trim();
      if (filters.batchNo.trim()) params.batchNo = filters.batchNo.trim();
      const [list, sum] = await Promise.all([
        api.get('/dynamic-records', { params }),
        api.get('/dynamic-records/summary', { params: filters.productId ? { productId: filters.productId } : {} }),
      ]);
      setItems(list.items || []);
      setTotal(list.total || 0);
      setSummary(sum);
    } finally { setLoading(false); }
  }, [company?.id, page, filters]);

  useEffect(() => { loadOptions(); }, [loadOptions]);
  useEffect(() => { load(); }, [load]);

  const submit = async () => {
    const values = await form.validateFields();
    setSubmitting(true);
    try {
      await api.post('/dynamic-records', {
        ...values,
        productId: values.productId,
        occurredAt: values.occurredAt.format('YYYY-MM-DD HH:mm'),
      });
      message.success('记录已登记');
      setModalOpen(false);
      form.resetFields();
      load();
    } finally { setSubmitting(false); }
  };

  const voidRecord = async (row) => {
    try {
      await api.put(`/dynamic-records/${row.id}/void`);
      message.success('记录已作废');
      load();
    } catch { /* 拦截器已提示 */ }
  };

  /**
   * 批量导入：每行一条，字段用逗号分隔：产品ID,序列号,批次号,类型,数值,发生时间[,说明]。
   * 序列号与批次号可留空其一；服务端整批校验，任一条失败则整批不写入并返回行号。
   */
  const runImport = async () => {
    const lines = importText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (!lines.length) { message.warning('请粘贴至少一条记录'); return; }
    let records;
    try {
      records = lines.map((line, index) => {
        const parts = line.split(/[,，]/).map((part) => part.trim());
        if (parts.length < 6) throw new Error(`第 ${index + 1} 行字段不足 6 个`);
        const [productId, serialNo, batchNo, type, value, occurredAt, ...rest] = parts;
        return { productId: Number(productId), serialNo, batchNo, type, value, occurredAt, content: rest.join(',') || null };
      });
    } catch (error) {
      message.error(error.message);
      return;
    }
    setImporting(true);
    try {
      const result = await api.post('/dynamic-records/batch', { records });
      message.success(result.message || '导入完成');
      setImportOpen(false);
      load();
    } catch (error) {
      message.error(error.friendlyMessage || error.message || '导入失败');
    } finally { setImporting(false); }
  };

  const columns = [
    { title: '产品', dataIndex: 'productId', render: (id) => products.find((p) => p.id === id)?.label || `#${id}` },
    { title: '类型', dataIndex: 'type', render: (v) => <Tag color="blue">{TYPE_LABEL[v] || v}</Tag> },
    { title: '序列号', dataIndex: 'serialNo', render: (v) => v || <span className="muted">—</span> },
    { title: '批次号', dataIndex: 'batchNo', render: (v) => v || <span className="muted">—</span> },
    { title: '数值', dataIndex: 'value', render: (v, row) => (v == null ? <span className="muted">—</span> : `${v}${types.find((t) => t.value === row.type)?.unit || ''}`) },
    { title: '说明', dataIndex: 'content', ellipsis: true, render: (v) => v || <span className="muted">—</span> },
    { title: '发生时间', dataIndex: 'occurredAt', render: (v) => String(v).slice(0, 16) },
    { title: '来源', dataIndex: 'source', render: (v) => ({ manual: '手工', api: '接口', import: '导入' }[v] || v) },
    ...(canEdit ? [{ title: '操作', key: 'actions', render: (_, row) => <Button size="small" danger icon={<StopOutlined />} onClick={() => voidRecord(row)}>作废</Button> }] : []),
  ];

  return (
    <div className="serial-ranges-page">
      <div className="page-head">
        <div><h1>使用后档案</h1><p className="page-subtitle">记录电池投放市场后的 SoH、循环次数、维修、梯次利用与回收去向。记录不进入发布快照，更正通过「作废 + 新记录」完成，保留审计链。</p></div>
        <Space>
          <Button icon={<ReloadOutlined />} onClick={load}>刷新</Button>
          {canEdit && <Button type="primary" icon={<PlusOutlined />} onClick={() => setModalOpen(true)}>登记记录</Button>}
          {canEdit && <Button icon={<UploadOutlined />} onClick={() => { setImportText(''); setImportOpen(true); }}>批量导入</Button>}
        </Space>
      </div>
      {summary && (
        <Space size={24} style={{ marginBottom: 16 }} styles={{ item: { minWidth: 120 } }}>
          <Statistic title="有效记录" value={summary.total} />
          <Statistic title="涉及序列号" value={summary.serialCount} />
          <Statistic title="最新 SoH 均值" value={summary.latestSohAverage ?? '—'} suffix={summary.latestSohAverage != null ? '%' : ''} />
          <Statistic title="循环次数合计" value={summary.cycleCountSum ?? '—'} />
        </Space>
      )}
      <Space style={{ marginBottom: 12 }} wrap>
        <Select allowClear showSearch optionFilterProp="label" placeholder="全部产品" style={{ width: 260 }} value={filters.productId}
          onChange={(v) => { setPage(1); setFilters({ ...filters, productId: v || null }); }} options={products.map((p) => ({ value: p.id, label: p.label }))} />
        <Select allowClear placeholder="全部类型" style={{ width: 160 }} value={filters.type}
          onChange={(v) => { setPage(1); setFilters({ ...filters, type: v || null }); }} options={types.map((t) => ({ value: t.value, label: t.label }))} />
        <Input.Search placeholder="序列号" allowClear style={{ width: 180 }} onSearch={(v) => { setPage(1); setFilters({ ...filters, serialNo: v }); }} />
        <Input.Search placeholder="批次号" allowClear style={{ width: 180 }} onSearch={(v) => { setPage(1); setFilters({ ...filters, batchNo: v }); }} />
      </Space>
      <Table rowKey="id" loading={loading} dataSource={items} columns={columns} pagination={{ current: page, total, pageSize: 10, onChange: setPage }} scroll={{ x: 'max-content' }} />

      <Modal open={modalOpen} title="登记使用后记录" onCancel={() => setModalOpen(false)} onOk={submit} okText="登记" cancelText="取消" confirmLoading={submitting} destroyOnHidden>
        <Alert type="info" showIcon style={{ marginBottom: 16 }} message="序列号与批次号至少填一项；SoH 为 0 至 100 的百分比，循环次数为非负整数。" />
        <Form form={form} layout="vertical" initialValues={{ type: 'soh' }}>
          <Form.Item name="productId" label="产品" rules={[{ required: true, message: '请选择产品' }]}>
            <Select showSearch optionFilterProp="label" options={products.map((p) => ({ value: p.id, label: p.label }))} />
          </Form.Item>
          <div className="form-grid two">
            <Form.Item name="type" label="记录类型" rules={[{ required: true }]}><Select options={types.map((t) => ({ value: t.value, label: t.label }))} /></Form.Item>
            <Form.Item name="occurredAt" label="发生时间" rules={[{ required: true, message: '请选择发生时间' }]}><DatePicker showTime={{ format: 'HH:mm' }} format="YYYY-MM-DD HH:mm" style={{ width: '100%' }} /></Form.Item>
            <Form.Item name="serialNo" label="序列号"><Input maxLength={80} placeholder="单节电池序列号" /></Form.Item>
            <Form.Item name="batchNo" label="批次号"><Input maxLength={120} placeholder="按批次登记时填写" /></Form.Item>
            <Form.Item name="value" label="数值（SoH % / 循环次数）"><InputNumber min={0} style={{ width: '100%' }} /></Form.Item>
          </div>
          <Form.Item name="content" label="说明"><Input.TextArea rows={3} maxLength={2000} placeholder="维修内容、梯次用途、回收去向等" /></Form.Item>
        </Form>
      </Modal>

      <Modal open={importOpen} title="批量导入使用后记录" onCancel={() => setImportOpen(false)} onOk={runImport} okText="开始导入" cancelText="取消" confirmLoading={importing} destroyOnHidden width={720}>
        <Alert type="info" showIcon style={{ marginBottom: 12 }}
          message="每行一条，字段用逗号分隔：产品ID,序列号,批次号,类型,数值,发生时间[,说明]"
          description="序列号与批次号至少填一项；类型取值：soh / cycle_count / repair / second_life / recycling / other；时间为 YYYY-MM-DD 或 YYYY-MM-DD HH:mm。单次最多 500 条，整批校验，任一条失败则整批不写入。" />
        <Input.TextArea rows={10} value={importText} onChange={(e) => setImportText(e.target.value)}
          placeholder={'12,CELL-000017,B2401,soh,92.5,2026-11-01 09:30\n12,CELL-000018,,cycle_count,320,2026-11-01'} />
      </Modal>
    </div>
  );
}
