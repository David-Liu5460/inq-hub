import React, { useEffect, useState } from 'react';
import { Form, Input, Modal } from 'antd';

/** 管理员重置他人密码：仅支持设置新密码，不展示原密码。 */
export default function PasswordResetModal({ open, title = '重置密码', description, okText = '确认重置', onCancel, onSubmit }) {
  const [form] = Form.useForm();
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => { if (open) form.resetFields(); }, [open, form]);

  const submit = async () => {
    const values = await form.validateFields();
    setSubmitting(true);
    try { await onSubmit(values.password); } finally { setSubmitting(false); }
  };

  return (
    <Modal
      title={title}
      open={open}
      onCancel={submitting ? undefined : onCancel}
      onOk={submit}
      okText={okText}
      cancelText="取消"
      confirmLoading={submitting}
      maskClosable={!submitting}
      destroyOnHidden
    >
      {description && <p className="modal-intro">{description}</p>}
      <Form form={form} layout="vertical" preserve={false}>
        <Form.Item
          name="password"
          label="新密码"
          rules={[
            { required: true, message: '请输入新密码' },
            { min: 8, message: '密码至少 8 位' },
            { pattern: /^(?=.*[A-Za-z])(?=.*\d).+$/, message: '密码需同时包含字母和数字' },
          ]}
        >
          <Input.Password autoComplete="new-password" placeholder="至少 8 位，包含字母和数字" />
        </Form.Item>
        <Form.Item
          name="confirm"
          label="确认新密码"
          dependencies={['password']}
          rules={[
            { required: true, message: '请再次输入新密码' },
            ({ getFieldValue }) => ({
              validator(_, value) {
                if (!value || getFieldValue('password') === value) return Promise.resolve();
                return Promise.reject(new Error('两次输入的密码不一致'));
              },
            }),
          ]}
        >
          <Input.Password autoComplete="new-password" placeholder="再次输入新密码" />
        </Form.Item>
      </Form>
    </Modal>
  );
}
