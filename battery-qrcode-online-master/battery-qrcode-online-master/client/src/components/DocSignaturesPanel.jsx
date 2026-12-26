import React, { useCallback, useEffect, useState } from 'react';
import { Button, Card, Empty, Form, Image, Popconfirm, Select, Space, Spin, Tag, message } from 'antd';
import { DeleteOutlined, PlusOutlined, UndoOutlined } from '@ant-design/icons';
import api from '../api';
import { useApp } from '../store';
import DocSignatureFields, { docSignatureEmptyForm } from './DocSignatureFields';

/**
 * 企业签名库：签名一次，多个产品复用。产品在「合规声明区块」开启 DoC 后从这里选一份签名，
 * 声明文件按当前数据实时生成，所以不需要逐个产品签署。
 * 顶部是说明与「新增签名」入口，点开后在上方展开编辑卡片；下面是已保存签名的卡片列表。
 */
export default function DocSignaturesPanel() {
  const { company } = useApp();
  const [form] = Form.useForm();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [status, setStatus] = useState('active');

  const load = useCallback(async () => {
    if (!company?.id) return;
    setLoading(true);
    try {
      const data = await api.get(`/companies/${company.id}/doc/signatures`, { params: { statuses: status }, silent: true });
      const list = Array.isArray(data) ? data : [];
      setItems(list);
      // 还没有正常签名时直接展开编辑卡片；回收站视图不打扰用户
      if (!list.length && status === 'active') setEditing(true);
    } catch (error) {
      message.error(error?.friendlyMessage || '签名库加载失败');
    } finally {
      setLoading(false);
    }
  }, [company?.id, status]);

  useEffect(() => { load(); }, [load]);

  const closeEditor = () => { form.resetFields(); setEditing(false); };

  const submit = async () => {
    const values = await form.validateFields().catch(() => null);
    if (!values) return;
    setSaving(true);
    try {
      await api.post(`/companies/${company.id}/doc/signatures`, values, { silent: true });
      message.success('签名已添加，可在产品编辑页的「合规声明区块」选用');
      closeEditor();
      await load();
    } catch (error) {
      message.error(error?.friendlyMessage || '添加失败，请重试');
    } finally {
      setSaving(false);
    }
  };

  /** 设为 / 取消企业默认签名：产品开启声明文件时默认选用它（每家企业最多一份默认）。 */
  const toggleDefault = async (row) => {
    try {
      const next = !row.isDefault;
      await api.put(`/companies/${company.id}/doc/signatures/${row.id}/default`, { isDefault: next }, { silent: true });
      setItems((list) => list.map((item) => ({ ...item, isDefault: next && item.id === row.id })));
      message.success(next ? `已把「${row.name}」设为默认签名，产品开启声明文件时会默认选用` : '已取消默认签名');
    } catch (error) {
      message.error(error?.friendlyMessage || '设置失败，请重试');
    }
  };

  const remove = async (id) => {
    try {
      await api.delete(`/companies/${company.id}/doc/signatures/${id}`, { silent: true });
      message.success('签名已移入回收站，可在「已删除」筛选中恢复');
      await load();
    } catch (error) {
      message.error(error?.friendlyMessage || '删除失败，请重试');
    }
  };

  const restore = async (id) => {
    try {
      const result = await api.post(`/companies/${company.id}/doc/signatures/${id}/restore`, {}, { silent: true });
      message.success(result.message || '签名已恢复');
      await load();
    } catch (error) {
      message.error(error?.friendlyMessage || '恢复失败，请重试');
    }
  };

  return (
    <div className="doc-signatures-panel">
      <div className="doc-config-toolbar">
        <div>
          <h3 className="doc-signatures-title">{status === 'deleted' ? '回收站中的签名' : '已保存的签名'}{!loading && <span>{items.length} 份</span>}</h3>
          <p className="form-hint">签署日期取添加当天，写在声明文件的落款处。多个签署人可以各加一份。设为「默认签名」的那份，会在产品开启声明文件时默认选用。</p>
        </div>
        <Space>
          <Select size="small" value={status} style={{ width: 150 }} aria-label="签名状态筛选"
            options={[{ value: 'active', label: '正常签名' }, { value: 'deleted', label: '已删除（回收站）' }]}
            onChange={setStatus} />
          {status === 'active' && <Button type="primary" icon={<PlusOutlined />} disabled={editing} onClick={() => setEditing(true)}>新增签名</Button>}
        </Space>
      </div>

      {status === 'active' && editing && (
        <Card className="doc-signature-editor" title={<span><PlusOutlined /> 新增签名</span>}>
          <Form form={form} layout="vertical" initialValues={docSignatureEmptyForm}>
            <DocSignatureFields />
            <div className="doc-signature-editor-actions">
              <Button onClick={closeEditor}>取消</Button>
              <Button type="primary" loading={saving} onClick={submit}>保存签名</Button>
            </div>
          </Form>
        </Card>
      )}

      {loading ? <div style={{ textAlign: 'center', padding: 40 }}><Spin /></div> : items.length === 0 ? (
        <Empty description={status === 'deleted' ? '回收站里没有签名' : '还没有签名，点右上角「新增签名」创建第一份'} />
      ) : (
        <div className="doc-signature-grid">
          {items.map((row) => (
            <Card key={row.id} className="doc-signature-card">
              <div className="doc-signature-ink">
                <Image src={row.signature} alt={`${row.name}的签名`} width="100%" height="100%" style={{ objectFit: 'contain' }}
                  preview={{ mask: '查看大图' }} />
              </div>
              <div className="doc-signature-meta">
                <div className="doc-signature-name"><b>{row.name}</b>{row.nameEn && <span className="muted">{row.nameEn}</span>}</div>
                <div className="doc-signature-line">
                  {[row.title, row.place].filter(Boolean).join(' · ') || <span className="muted">未填写职务和地点</span>}
                </div>
                <div className="doc-signature-foot">
                  <span>{String(row.signedAt || '').slice(0, 10)}</span>
                  <span className="doc-signature-tags">
                    {row.deletedAt && <Tag color="default">已删除</Tag>}
                    {!row.deletedAt && row.isDefault && <Tag color="green">默认签名</Tag>}
                    {!row.deletedAt && (row.inUse > 0 ? <Tag color="blue">{row.inUse} 个产品使用中</Tag> : <Tag>未使用</Tag>)}
                  </span>
                </div>
              </div>
              <div className="doc-signature-actions">
                {row.deletedAt ? (
                  <Button size="small" icon={<UndoOutlined />} onClick={() => restore(row.id)}>恢复</Button>
                ) : <>
                  <Button size="small" type={row.isDefault ? 'text' : 'default'} onClick={() => toggleDefault(row)}>{row.isDefault ? '取消默认' : '设为默认'}</Button>
                  <Popconfirm
                    title="确定把这份签名移入回收站？" okText="移入回收站" cancelText="取消" okButtonProps={{ danger: true }}
                    disabled={row.inUse > 0} onConfirm={() => remove(row.id)}
                  >
                    <Button danger type="text" size="small" icon={<DeleteOutlined />} disabled={row.inUse > 0}
                      title={row.inUse > 0 ? '有产品正在使用，需先在产品里改选其它签名' : '移入回收站'}>
                      移入回收站
                    </Button>
                  </Popconfirm>
                </>}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
