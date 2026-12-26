import React, { useState } from 'react';
import { Form, Modal, message } from 'antd';
import api from '../api';
import { useApp } from '../store';
import DocSignatureFields, { docSignatureEmptyForm } from './DocSignatureFields';

/**
 * 新增签名的弹窗：在产品编辑页的签名下拉框里直接添加，不用跳去「DoC 统一配置 → 签名管理」。
 * 添加成功后把新签名交给调用方（刷新下拉选项并自动选中）。表单随弹窗挂载，每次打开都是空白。
 */
export default function DocSignatureCreateModal({ open, onCancel, onCreated }) {
  const { company } = useApp();
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    const values = await form.validateFields().catch(() => null);
    if (!values) return;
    setSaving(true);
    try {
      const item = await api.post(`/companies/${company.id}/doc/signatures`, values, { silent: true });
      message.success('签名已添加并已选中，保存产品后生效');
      onCreated?.(item);
      onCancel?.();
    } catch (error) {
      message.error(error?.friendlyMessage || '添加失败，请重试');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title="新增签名" open={open} onCancel={onCancel} onOk={submit} okText="保存签名" cancelText="取消"
      confirmLoading={saving} width={780} destroyOnHidden>
      <p className="form-hint">签署日期取添加当天，写在声明文件的落款处。保存后这份签名会进入企业签名库，其它产品也可以选用。</p>
      {open && <Form form={form} layout="vertical" initialValues={docSignatureEmptyForm}><DocSignatureFields /></Form>}
    </Modal>
  );
}
