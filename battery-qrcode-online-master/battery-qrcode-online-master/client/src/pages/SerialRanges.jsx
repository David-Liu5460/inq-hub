import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Form, Input, Modal, Select, Space, Table, Tag, message } from 'antd';
import { PlusOutlined, ReloadOutlined, StopOutlined } from '@ant-design/icons';
import api from '../api';
import { can, useApp } from '../store';

const BATTERY_TYPES = [
  { value: 'LI', label: '锂离子电池 LI' },
  { value: 'LFP', label: '磷酸铁锂 LFP' },
  { value: 'NCM', label: '三元锂 NCM' },
  { value: 'LMO', label: '锰酸锂 LMO' },
  { value: 'LTO', label: '钛酸锂 LTO' },
  { value: 'NA', label: '钠离子 NA' },
  { value: 'LEAD', label: '铅酸 LEAD' },
  { value: 'NI', label: '镍系 NI' },
  { value: 'FLOW', label: '液流 FLOW' },
];

/** 号段管理：按产品+批次登记合法流水号区间，供一池一码溯源验真使用。 */
export default function SerialRanges() {
  const { company } = useApp();
  // 登记与作废需要「编辑信息」权限；没有权限的成员只能查看号段
  const canEdit = can(company, 'edit');
  const [form] = Form.useForm();
  const [products, setProducts] = useState([]);
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const loadProducts = useCallback(async () => {
    if (!company?.id) return;
    try { setProducts((await api.get('/serial-ranges/products')).items || []); } catch { setProducts([]); }
  }, [company?.id]);

  const loadRanges = useCallback(async () => {
    if (!company?.id) return;
    setLoading(true);
    try {
      const result = await api.get('/serial-ranges', { params: { page } });
      setItems(result.items || []);
      setTotal(result.total || 0);
    } finally { setLoading(false); }
  }, [company?.id, page]);

  useEffect(() => { loadProducts(); }, [loadProducts]);
  useEffect(() => { loadRanges(); }, [loadRanges]);

  const submit = async () => {
    const values = await form.validateFields();
    setSubmitting(true);
    try {
      await api.post('/serial-ranges', values);
      message.success('号段已登记');
      setModalOpen(false);
      form.resetFields();
      loadRanges();
    } finally { setSubmitting(false); }
  };

  const voidRange = async (id) => {
    try {
      await api.put(`/serial-ranges/${id}/void`);
      message.success('号段已作废');
      loadRanges();
    } catch { /* 拦截器已提示错误 */ }
  };

  const columns = [
    { title: '产品', dataIndex: 'productId', render: (id) => products.find((p) => p.id === id)?.label || `#${id}` },
    { title: '电池类型', dataIndex: 'batteryType', render: (v) => <Tag color="blue">{v}</Tag> },
    { title: '批次号', dataIndex: 'batchNo' },
    { title: '流水号区间', key: 'range', render: (_, row) => `${row.prefix || ''}${row.startNo} ~ ${row.prefix || ''}${row.endNo}` },
    { title: '明码示例', dataIndex: 'sampleCode', render: (v) => v || <span className="muted">未设置企业编码</span> },
    { title: '状态', dataIndex: 'status', render: (v) => v === 'active' ? <Tag color="green">有效</Tag> : <Tag>已作废</Tag> },
    // 只有能编辑的成员才显示「作废」
    ...(canEdit ? [{
      title: '操作', key: 'actions',
      render: (_, row) => row.status === 'active'
        ? <Button size="small" danger icon={<StopOutlined />} onClick={() => voidRange(row.id)}>作废</Button>
        : null,
    }] : []),
  ];

  return (
    <div className="serial-ranges-page">
      <div className="page-head">
        <div><h1>一池一码号段</h1><p className="page-subtitle">按批次登记合法流水号区间（电池类型 + 企业号 + 批次号 + 流水号）；号段用于溯源验真，不构成防伪结论。</p></div>
        <Space>
          <Button icon={<ReloadOutlined />} onClick={loadRanges}>刷新</Button>
          {canEdit && <Button type="primary" icon={<PlusOutlined />} onClick={() => setModalOpen(true)}>登记号段</Button>}
        </Space>
      </div>
      <Alert type="info" showIcon style={{ marginBottom: 16 }}
        message="关于一池一码"
        description="编码按电池类型 + 国家溯源平台企业编码 + 批次号 + 流水号生成。此处登记每批次的流水号起止区间，公开验真只返回是否在有效号段内，不泄露企业与号段细节。明码可预测，防伪需另配暗码。" />
      <Table rowKey="id" loading={loading} dataSource={items} columns={columns} pagination={{ current: page, total, pageSize: 10, onChange: setPage }} scroll={{ x: 'max-content' }} />

      <Modal open={modalOpen} title="登记流水号号段" onCancel={() => setModalOpen(false)} onOk={submit} okText="登记" cancelText="取消" confirmLoading={submitting} destroyOnHidden>
        <Alert type="warning" showIcon style={{ marginBottom: 16 }} message="同批次号段不得重叠" description="端点相等也视为重叠（流水号会同时命中两段），提交时会做区间重叠校验。" />
        <Form form={form} layout="vertical" initialValues={{ batteryType: 'LI', prefix: '' }}>
          <Form.Item name="productId" label="产品" rules={[{ required: true, message: '请选择产品' }]}>
            <Select showSearch optionFilterProp="label" placeholder="选择产品" options={products.map((p) => ({ value: p.id, label: p.label }))} />
          </Form.Item>
          <Form.Item name="batteryType" label="电池类型" rules={[{ required: true, message: '请选择电池类型' }]}>
            <Select options={BATTERY_TYPES} />
          </Form.Item>
          <Form.Item name="batchNo" label="批次号" rules={[{ required: true, message: '请填写批次号' }]}>
            <Input maxLength={120} placeholder="如 BATCH2401" />
          </Form.Item>
          <Form.Item name="prefix" label="流水号前缀（选填）">
            <Input maxLength={40} placeholder="如 A；无前缀留空" />
          </Form.Item>
          <Form.Item name="startNo" label="起始流水号" rules={[{ required: true, message: '请填写起始流水号' }]}>
            <Input maxLength={40} placeholder="如 000001" />
          </Form.Item>
          <Form.Item name="endNo" label="结束流水号" rules={[{ required: true, message: '请填写结束流水号' }]}>
            <Input maxLength={40} placeholder="如 001000" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
