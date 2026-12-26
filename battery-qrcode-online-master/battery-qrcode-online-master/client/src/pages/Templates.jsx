import React, { useCallback, useEffect, useState } from 'react';
import { Button, Card, Form, Input, Modal, Pagination, Select, Space, Tag, message } from 'antd';
import { DeleteOutlined, EditOutlined, FileAddOutlined, PlusOutlined, UndoOutlined } from '@ant-design/icons';
import api from '../api';
import { can, useApp } from '../store';
import ProductFields from '../components/ProductFields';

export default function Templates() {
  const { company } = useApp();
  const [form] = Form.useForm();
  const [data, setData] = useState({ items: [], total: 0 });
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('active');
  const [editing, setEditing] = useState(null);
  const [open, setOpen] = useState(false);
  const load = useCallback(async () => {
    if (company?.id) setData(await api.get('/templates', { params: { page, pageSize: 10, statuses: status } }));
  }, [company?.id, page, status]);
  useEffect(() => { load(); }, [load]);

  const edit = (item = null) => {
    setEditing(item); setOpen(true);
    form.resetFields();
    if (item) form.setFieldsValue({ name: item.name, description: item.description, ...item.payload });
  };

  const closeModal = () => setOpen(false);

  const save = async () => {
    await form.validateFields();
    const { name, description, ...payload } = form.getFieldsValue(true);
    const body = { name, description, payload };
    if (editing) await api.put(`/templates/${editing.id}`, body); else await api.post('/templates', body);
    message.success('模板已保存');
    setOpen(false); load();
  };

  const remove = (item) => Modal.confirm({
    title: `把模板「${item.name}」移入回收站？`,
    content: '已创建的产品不受影响；可在「已删除」筛选中恢复。',
    okText: '移入回收站', okButtonProps: { danger: true },
    onOk: async () => { await api.delete(`/templates/${item.id}`); load(); },
  });

  const restore = async (item) => {
    try {
      const result = await api.post(`/templates/${item.id}/restore`);
      message.success(result.message || '模板已恢复');
      await load();
    } catch (error) { message.error(error?.friendlyMessage || '恢复失败'); }
  };

  return (
    <div className="page-container">
      <div className="page-heading"><div><span className="eyebrow">REUSABLE PRESETS</span><h1>产品模板</h1><p>沉淀不同电池体系的常用参数，新建产品时一键自动填写；删除的模板进入回收站，可筛选恢复。</p></div><Space>
        <Select size="small" value={status} style={{ width: 150 }} aria-label="模板状态筛选"
          options={[{ value: 'active', label: '正常模板' }, { value: 'deleted', label: '已删除（回收站）' }]}
          onChange={(value) => { setStatus(value); setPage(1); }} />
        {status === 'active' && can(company, 'edit') && <Button type="primary" icon={<PlusOutlined />} onClick={() => edit()}>新建模板</Button>}
      </Space></div>
      <div className="template-grid">
        {data.items.map((item) => <Card key={item.id} className="template-card"><div className="template-icon"><FileAddOutlined /></div><h3>{item.name}{item.deletedAt && <Tag color="default">已删除</Tag>}</h3><p>{item.description || '未填写模板说明'}</p><div className="template-meta">更新于 {String(item.updatedAt).slice(0, 10)}</div><Space>{!item.deletedAt && can(company, 'edit') && <Button icon={<EditOutlined />} onClick={() => edit(item)}>编辑</Button>}{item.deletedAt ? (can(company, 'delete') && <Button icon={<UndoOutlined />} onClick={() => restore(item)}>恢复</Button>) : (can(company, 'delete') && <Button danger type="text" icon={<DeleteOutlined />} onClick={() => remove(item)} />)}</Space></Card>)}
      </div>
      {!data.items.length && <div className="empty-block"><FileAddOutlined /><h3>{status === 'deleted' ? '回收站里没有模板' : '还没有产品模板'}</h3><p>{status === 'deleted' ? '删除过的模板会显示在这里，恢复后可再次选用。' : '将常用规格、材料与合规说明保存为模板，减少重复录入。'}</p></div>}
      <Pagination className="standalone-pagination" current={page} total={data.total} pageSize={10} onChange={setPage} showSizeChanger={false} />
      <Modal title={editing ? '编辑产品模板' : '新建产品模板'} open={open} onCancel={closeModal} onOk={save} width="min(1040px, 96vw)" okText="保存模板" styles={{ body: { maxHeight: '72vh', overflowY: 'auto' } }}>
        <Form form={form} layout="vertical"><div className="form-grid two"><Form.Item name="name" label="模板名称" rules={[{ required: true, message: '请输入模板名称' }]}><Input placeholder="例如：便携式钴酸锂电池" /></Form.Item><Form.Item name="description" label="模板说明"><Input placeholder="适用产品和使用说明" /></Form.Item></div><ProductFields requireIdentity={false} /></Form>
      </Modal>
    </div>
  );
}
