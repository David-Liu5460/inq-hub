import React, { useEffect, useState } from 'react';
import { Alert, Form, Input, Modal, message } from 'antd';
import api from '../api';
import { useApp } from '../store';
import { isEmail } from '../../../shared/contactValidation.js';

export default function CompanyModal({ open, onClose, onCreated, onboarding = false }) {
  const [form] = Form.useForm();
  const { user, reload, companies, setCompany } = useApp();
  const [duplicate, setDuplicate] = useState(null);
  const watchedName = Form.useWatch('name', form);

  // 名称一改动，旧的查重结果立即失效，避免按过期结果展示他人信息
  useEffect(() => { setDuplicate(null); }, [watchedName]);

  // 联系人与企业邮箱默认取创建人（当前登录账号）信息，可修改
  useEffect(() => {
    if (!open) return;
    form.resetFields();
    setDuplicate(null);
    form.setFieldsValue({ contactPerson: user?.name || '', email: user?.email || '' });
  }, [open, form, user?.name, user?.email]);

  const checkCompanyName = async (_, value) => {
    const name = String(value || '').trim();
    if (!name) { setDuplicate(null); return; }
    let result;
    try {
      result = await api.get('/companies/check-name', { params: { name }, silent: true });
    } catch {
      // 查重服务不可用时放行，创建接口仍会在事务内兜底校验
      setDuplicate(null);
      return;
    }
    if (!result?.exists) { setDuplicate(null); return; }
    setDuplicate(result);
    throw new Error(result.isSelfCreated
      ? '您已创建过同名企业，请直接切换到该企业协作空间'
      : '该企业已存在，请联系创建人邀请您加入');
  };

  const submit = async () => {
    let values;
    try { values = await form.validateFields(); } catch { return; }
    let data;
    try {
      data = await api.post('/companies', values);
    } catch (error) {
      const hit = error?.details?.duplicateCompany;
      if (hit) setDuplicate(hit);
      return;
    }
    message.success(data.message || '企业创建成功，已获得 7 天免费试用');
    const list = await reload();
    const created = list?.find((item) => item.id === data.id);
    if (created) setCompany(created);
    onCreated?.(data.id);
    onClose();
  };

  return (
    <Modal title="创建企业协作空间" open={open} onCancel={onboarding && !duplicate ? undefined : onClose} onOk={submit} okText="创建企业" cancelButtonProps={{ style: onboarding && !duplicate ? { display: 'none' } : {} }} closable={!onboarding || Boolean(duplicate)} maskClosable={false} width={640}>
      <p className="modal-intro">企业用于隔离产品、成员、报告与二维码数据。创建后自动获得 7 天免费试用，并可邀请其他账号加入。</p>
      {duplicate && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          message={duplicate.isSelfCreated ? '您已创建过该企业' : '该企业已存在，无需重复创建'}
          description={(
            <div>
              <div>「{duplicate.company?.name}」由 {duplicate.creator?.name}（邮箱 {duplicate.creator?.email}）创建。</div>
              <div style={{ marginTop: 4 }}>{duplicate.isSelfCreated
                ? '请关闭本窗口并刷新页面，再从页面顶部的企业切换入口进入该协作空间。'
                : '请联系该企业创建人，在「成员与企业」中通过「邀请成员」将您的账号加入企业；接受邀请后刷新页面即可进入。'}</div>
            </div>
          )}
        />
      )}
      <Form form={form} layout="vertical" initialValues={{}}>
        <div className="form-grid two">
          <Form.Item
            name="name"
            label="企业中文名称"
            validateTrigger="onBlur"
            rules={[
              { required: true, message: '请输入企业名称' },
              { validator: checkCompanyName },
            ]}
          >
            <Input placeholder="例如：示例电池制造有限公司" />
          </Form.Item>
          <Form.Item name="nameEn" label="企业英文名称"><Input placeholder="Company name in English" /></Form.Item>
          <Form.Item name="creditCode" label="统一社会信用代码"><Input /></Form.Item>
          <Form.Item name="phone" label="联系电话"><Input /></Form.Item>
          <Form.Item name="contactPerson" label="联系人" extra="将展示在已发布产品公开档案的制造商信息中"><Input maxLength={80} /></Form.Item>
          <Form.Item name="contactPersonEn" label="联系人（英文）" extra="英文等外语语种在公开档案优先展示"><Input maxLength={80} placeholder="Contact person in English" /></Form.Item>
          <Form.Item name="email" label="企业邮箱" rules={[{ validator: (_, value) => (!value || isEmail(value) ? Promise.resolve() : Promise.reject(new Error('请输入包含 @ 的邮箱'))) }]}><Input /></Form.Item>
          <Form.Item name="website" label="企业网站"><Input placeholder="https://" /></Form.Item>
        </div>
        <Form.Item name="address" label="公司地址（中文）"><Input.TextArea rows={2} /></Form.Item>
        <Form.Item name="addressEn" label="公司地址（英文）"><Input.TextArea rows={2} /></Form.Item>
      </Form>
      {companies.length > 0 && <p className="form-hint">您可加入并管理多家企业，通过页面顶部随时切换。</p>}
    </Modal>
  );
}
