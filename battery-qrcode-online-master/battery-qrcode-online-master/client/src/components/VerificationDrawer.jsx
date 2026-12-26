import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Checkbox, DatePicker, Drawer, Form, Input, Select, Space, Table, Tag, message } from 'antd';
import { PlusOutlined, ReloadOutlined, StopOutlined } from '@ant-design/icons';
import api from '../api';
import { can, useApp } from '../store';

const STATUS_TAG = { valid: { color: 'green', text: '有效' }, expired: { color: 'orange', text: '已过期' }, revoked: { color: 'default', text: '已撤销' } };

/**
 * 产品级第三方核验留痕抽屉：登记核验机构、报告编号、依据、覆盖字段与有效期；可撤销。
 * 公开护照视图只展示有效/过期的摘要，撤销后立即不再显示为有效核验。
 */
export default function VerificationDrawer({ product, onClose }) {
  const { company } = useApp();
  const canEdit = can(company, 'edit');
  const [form] = Form.useForm();
  const [options, setOptions] = useState({ verifierTypes: [], fields: [] });
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formOpen, setFormOpen] = useState(false);

  useEffect(() => {
    if (!product?.id) return;
    api.get('/verifications/options').then(setOptions).catch(() => {});
  }, [product?.id]);

  const load = useCallback(async () => {
    if (!product?.id) return;
    setLoading(true);
    try {
      const result = await api.get('/verifications', { params: { productId: product.id, page } });
      setItems(result.items || []);
      setTotal(result.total || 0);
    } finally { setLoading(false); }
  }, [product?.id, page]);

  useEffect(() => { setPage(1); setFormOpen(false); form.resetFields(); if (product?.id) load(); }, [product?.id, load]);

  const submit = async () => {
    const values = await form.validateFields();
    setSubmitting(true);
    try {
      await api.post('/verifications', { ...values, productId: product.id, verifiedAt: values.verifiedAt.format('YYYY-MM-DD'), validUntil: values.validUntil ? values.validUntil.format('YYYY-MM-DD') : null });
      message.success('核验记录已登记');
      setFormOpen(false);
      form.resetFields();
      load();
    } finally { setSubmitting(false); }
  };

  const revoke = async (row) => {
    try {
      await api.put(`/verifications/${row.id}/revoke`);
      message.success('已撤销');
      load();
    } catch { /* 拦截器已提示 */ }
  };

  const fieldLabel = (key) => options.fields.find((field) => field.key === key)?.label || key;
  const columns = [
    { title: '核验机构', dataIndex: 'verifierName', render: (v, row) => <Space direction="vertical" size={0}><span>{v}</span><Tag>{options.verifierTypes.find((t) => t.value === row.verifierType)?.label || row.verifierType}</Tag></Space> },
    { title: '报告编号', dataIndex: 'reportNo' },
    { title: '依据', dataIndex: 'standard', render: (v) => v || <span className="muted">—</span> },
    { title: '覆盖字段', dataIndex: 'scope', render: (v) => (v || []).map((key) => <Tag key={key}>{fieldLabel(key)}</Tag>) },
    { title: '核验日期', dataIndex: 'verifiedAt' },
    { title: '有效期', dataIndex: 'validUntil', render: (v) => v || '长期' },
    { title: '状态', dataIndex: 'status', render: (v) => <Tag color={STATUS_TAG[v]?.color}>{STATUS_TAG[v]?.text || v}</Tag> },
    ...(canEdit ? [{ title: '操作', key: 'actions', render: (_, row) => row.status !== 'revoked'
      ? <Button size="small" danger icon={<StopOutlined />} onClick={() => revoke(row)}>撤销</Button> : null }] : []),
  ];

  return (
    <Drawer title={`第三方核验留痕 · ${product?.model || ''}`} open={Boolean(product)} onClose={onClose} width={860} destroyOnHidden>
      <Alert type="info" showIcon style={{ marginBottom: 16 }}
        message="核验留痕只做记录，不代表本平台认证"
        description="登记核验机构、报告编号与有效期后，公开护照视图会展示核验摘要；已撤销的记录不对外显示为有效核验。内部备注与附件不会公开。" />
      <Space style={{ marginBottom: 12 }}>
        <Button icon={<ReloadOutlined />} onClick={load}>刷新</Button>
        {canEdit && <Button type="primary" icon={<PlusOutlined />} onClick={() => setFormOpen(true)}>登记核验</Button>}
      </Space>
      {formOpen && (
        <Form form={form} layout="vertical" style={{ marginBottom: 16, padding: 16, border: '1px solid var(--line)', borderRadius: 8 }} initialValues={{ verifierType: 'third_party', scope: [] }}>
          <div className="form-grid two">
            <Form.Item name="verifierName" label="核验机构名称" rules={[{ required: true, message: '请填写核验机构' }]}><Input maxLength={190} placeholder="例如：TÜV Rheinland" /></Form.Item>
            <Form.Item name="verifierType" label="机构类型" rules={[{ required: true }]}><Select options={(options.verifierTypes || []).map((t) => ({ value: t.value, label: t.label }))} /></Form.Item>
            <Form.Item name="reportNo" label="报告编号" rules={[{ required: true, message: '请填写报告编号' }]}><Input maxLength={120} /></Form.Item>
            <Form.Item name="standard" label="核验依据（标准/规范）"><Input maxLength={190} placeholder="例如：ISO 14067" /></Form.Item>
            <Form.Item name="verifiedAt" label="核验日期" rules={[{ required: true, message: '请选择核验日期' }]}><DatePicker style={{ width: '100%' }} /></Form.Item>
            <Form.Item name="validUntil" label="有效期至（可空表示长期）"><DatePicker style={{ width: '100%' }} /></Form.Item>
          </div>
          <Form.Item name="scope" label="核验覆盖的护照字段" rules={[{ required: true, message: '至少选择一个字段' }]}>
            <Checkbox.Group options={(options.fields || []).map((field) => ({ value: field.key, label: field.label }))} />
          </Form.Item>
          <Form.Item name="remark" label="内部备注（不公开）"><Input.TextArea rows={2} maxLength={500} /></Form.Item>
          <Space><Button type="primary" loading={submitting} onClick={submit}>保存</Button><Button onClick={() => setFormOpen(false)}>取消</Button></Space>
        </Form>
      )}
      <Table rowKey="id" size="small" loading={loading} dataSource={items} columns={columns} pagination={{ current: page, total, pageSize: 10, onChange: setPage }} scroll={{ x: 'max-content' }} />
    </Drawer>
  );
}
