import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Checkbox, DatePicker, Form, Input, Modal, Select, Space, Table, Tag, message } from 'antd';
import { EyeOutlined, PlusOutlined, ReloadOutlined, StopOutlined } from '@ant-design/icons';
import api from '../api';
import { can, useApp } from '../store';

const STATUS_TAG = { valid: { color: 'green', text: '有效' }, expired: { color: 'orange', text: '已过期' }, revoked: { color: 'default', text: '已撤销' } };
const VISIBILITY_LABEL = { public: '公众可见', interested: '合法利益方', notified: '公告机构' };

/** 数据出境与授权管理：字段级出境标记 + 授权记录 + 导出预览。只做可审计的过滤口径，不构成法律判断。 */
export default function DataTransfers() {
  const { company } = useApp();
  const canEdit = can(company, 'edit');
  const [form] = Form.useForm();
  const [fields, setFields] = useState([]);
  const [products, setProducts] = useState([]);
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [preview, setPreview] = useState({ auth: null, productId: null, result: null, loading: false });

  const load = useCallback(async () => {
    if (!company?.id) return;
    setLoading(true);
    try {
      const [list, options] = await Promise.all([api.get('/data-transfers', { params: { page } }), api.get('/data-transfers/options')]);
      setItems(list.items || []);
      setTotal(list.total || 0);
      setFields(options.fields || []);
      setProducts(options.products || []);
    } finally { setLoading(false); }
  }, [company?.id, page]);
  useEffect(() => { load(); }, [load]);

  const submit = async () => {
    const values = await form.validateFields();
    setSubmitting(true);
    try {
      await api.post('/data-transfers', { ...values, expiresAt: values.expiresAt ? values.expiresAt.format('YYYY-MM-DD') : null });
      message.success('授权记录已登记');
      setModalOpen(false);
      form.resetFields();
      load();
    } finally { setSubmitting(false); }
  };

  const revoke = async (row) => {
    try { await api.put(`/data-transfers/${row.id}/revoke`); message.success('授权已撤销'); load(); } catch { /* 拦截器已提示 */ }
  };

  const runPreview = async () => {
    if (!preview.auth || !preview.productId) { message.warning('请选择产品'); return; }
    setPreview({ ...preview, loading: true, result: null });
    try {
      const result = await api.get(`/data-transfers/${preview.auth.id}/preview`, { params: { productId: preview.productId } });
      setPreview({ ...preview, result, loading: false });
    } catch { setPreview({ ...preview, loading: false }); }
  };

  const columns = [
    { title: '授权目的', dataIndex: 'purpose' },
    { title: '接收方', key: 'recipient', render: (_, row) => <Space direction="vertical" size={0}><span>{row.recipient}</span>{row.recipientRegion && <span className="muted">{row.recipientRegion}</span>}</Space> },
    { title: '法律依据', dataIndex: 'legalBasis' },
    { title: '追加字段', dataIndex: 'fieldLabels', render: (v) => (v || []).map((label) => <Tag key={label}>{label}</Tag>) },
    { title: '有效期', dataIndex: 'expiresAt', render: (v) => v || '长期' },
    { title: '状态', dataIndex: 'status', render: (v) => <Tag color={STATUS_TAG[v]?.color}>{STATUS_TAG[v]?.text || v}</Tag> },
    { title: '操作', key: 'actions', render: (_, row) => <Space>
      <Button size="small" icon={<EyeOutlined />} onClick={() => setPreview({ auth: row, productId: null, result: null, loading: false })}>导出预览</Button>
      {canEdit && row.status !== 'revoked' && <Button size="small" danger icon={<StopOutlined />} onClick={() => revoke(row)}>撤销</Button>}
    </Space> },
  ];

  return (
    <div className="serial-ranges-page">
      <div className="page-head">
        <div><h1>数据出境与授权</h1><p className="page-subtitle">护照字段带字段级出境标记：公众可见的数据点可直接出境，合法利益方 / 公告机构级字段必须凭有效授权追加，内部字段任何情况下不出境。</p></div>
        <Space>
          <Button icon={<ReloadOutlined />} onClick={load}>刷新</Button>
          {canEdit && <Button type="primary" icon={<PlusOutlined />} onClick={() => setModalOpen(true)}>登记授权</Button>}
        </Space>
      </div>
      <Alert type="warning" showIcon style={{ marginBottom: 16 }}
        message="授权记录是可审计的过滤口径，不是法律意见"
        description="是否构成法律意义上的数据出境、需要何种法律依据，需由法务按实际业务判断；本页只保证：没有有效授权时，导出只包含公开白名单字段。" />
      <Table rowKey="id" loading={loading} dataSource={items} columns={columns} pagination={{ current: page, total, pageSize: 10, onChange: setPage }} scroll={{ x: 'max-content' }} />

      <Modal open={modalOpen} title="登记数据出境授权" onCancel={() => setModalOpen(false)} onOk={submit} okText="登记" cancelText="取消" confirmLoading={submitting} destroyOnHidden>
        <Form form={form} layout="vertical" initialValues={{ fields: [] }}>
          <div className="form-grid two">
            <Form.Item name="purpose" label="授权目的" rules={[{ required: true, min: 2, message: '请填写授权目的' }]}><Input maxLength={190} placeholder="例如：回收商评估梯次利用可行性" /></Form.Item>
            <Form.Item name="recipient" label="数据接收方" rules={[{ required: true, message: '请填写接收方' }]}><Input maxLength={190} placeholder="企业或机构名称" /></Form.Item>
            <Form.Item name="recipientRegion" label="接收方所在国家/地区"><Input maxLength={80} placeholder="例如：德国" /></Form.Item>
            <Form.Item name="legalBasis" label="法律依据" rules={[{ required: true, message: '请填写法律依据' }]}><Input maxLength={190} placeholder="例如：合同第 3 条 / 单独同意" /></Form.Item>
            <Form.Item name="expiresAt" label="有效期至（可空表示长期）"><DatePicker style={{ width: '100%' }} /></Form.Item>
          </div>
          <Form.Item name="fields" label="允许追加出境的字段" rules={[{ required: true, message: '至少选择一个字段' }]}
            extra="公众可见字段无需授权；此处只能勾选合法利益方 / 公告机构级字段，内部字段不可授权。">
            <Checkbox.Group options={fields.map((field) => ({ value: field.key, label: `${field.label}（${VISIBILITY_LABEL[field.visibility] || field.visibility}）`, disabled: field.publicByDefault }))} />
          </Form.Item>
          <Form.Item name="remark" label="备注"><Input.TextArea rows={2} maxLength={500} /></Form.Item>
        </Form>
      </Modal>

      <Modal open={Boolean(preview.auth)} title={`导出预览 · ${preview.auth?.recipient || ''}`} onCancel={() => setPreview({ auth: null, productId: null, result: null, loading: false })} footer={null} destroyOnHidden width={720}>
        <Space style={{ marginBottom: 12 }} wrap>
          <Select showSearch optionFilterProp="label" placeholder="选择产品" style={{ width: 320 }} value={preview.productId}
            onChange={(v) => setPreview({ ...preview, productId: v, result: null })}
            options={products.map((p) => ({ value: p.id, label: p.label }))} />
          <Button type="primary" icon={<EyeOutlined />} loading={preview.loading} onClick={runPreview}>生成预览</Button>
        </Space>
        {preview.result && (
          <>
            <Alert type={preview.result.authorization?.status === 'valid' ? 'success' : 'warning'} showIcon style={{ marginBottom: 12 }}
              message={preview.result.authorization
                ? `授权状态：${STATUS_TAG[preview.result.authorization.status]?.text || preview.result.authorization.status}`
                : '该授权当前无效，只导出公开白名单字段'}
              description={preview.result.grantedKeys.length ? `凭本授权追加 ${preview.result.grantedKeys.length} 个字段：${preview.result.grantedKeys.map((key) => preview.result.fieldLabels[key]).join('、')}` : '没有凭授权追加的字段，仅公开白名单。'} />
            <Table rowKey="key" size="small" pagination={false} dataSource={Object.entries(preview.result.fields).map(([key, value]) => ({ key, label: preview.result.fieldLabels[key], value, granted: preview.result.grantedKeys.includes(key) }))}
              columns={[{ title: '字段', dataIndex: 'label' }, { title: '值', dataIndex: 'value', render: (v) => (typeof v === 'object' ? JSON.stringify(v) : String(v)) }, { title: '来源', dataIndex: 'granted', render: (v) => v ? <Tag color="blue">授权追加</Tag> : <Tag>公开白名单</Tag> }]} />
          </>
        )}
      </Modal>
    </div>
  );
}
