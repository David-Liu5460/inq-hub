import React, { useEffect, useState } from 'react';
import { Button, Card, Divider, Form, Input, Spin, message } from 'antd';
import { SaveOutlined } from '@ant-design/icons';
import { Link } from 'react-router-dom';
import api from '../api';
import { useApp } from '../store';

const isEmail = (_, value) => (!value || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? Promise.resolve() : Promise.reject(new Error('请输入有效邮箱')));
// 两组都是非必填；[字段名, 标签, 占位提示, 最大长度, 校验规则]
const groups = [
  {
    key: 'representative', label: '欧盟授权代表',
    hint: '履行欧盟电池法规义务的授权代表（机构），显示在声明文件第 2 节的「欧盟授权代表」部分。',
    fields: [
      ['euRepName', '授权代表名称', '例如：TOP PLUS SOLUTION LTD', 190],
    ],
    textarea: ['euRepAddress', '授权代表地址', '欧盟境内的完整地址'],
  },
  {
    key: 'contact', label: '欧盟代理联系人',
    hint: '授权代表一方的联系人，显示在声明文件第 2 节的「欧盟代理联系人」部分。',
    fields: [
      ['euRepContact', '联系人', '', 80],
      ['euRepPhone', '电话', '', 80],
      ['euRepEmail', '邮箱', '', 190, isEmail],
    ],
    textarea: null,
  },
];

/**
 * 欧盟联系人资料：分成「欧盟授权代表」与「欧盟代理联系人」两组，各自填写、都是非必填，
 * 分别显示在 DoC 声明文件第 2 节「制造商名称和地址」里，全企业产品共用。
 * 制造商自己的名称、地址、联系人等取自企业资料，不在这里维护。
 */
export default function DocEuRepresentativePanel() {
  const { company } = useApp();
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!company?.id) return undefined;
    let cancelled = false;
    setLoading(true);
    api.get(`/companies/${company.id}/eu-representative`, { silent: true })
      .then((data) => { if (!cancelled) form.setFieldsValue(data); })
      .catch((error) => { if (!cancelled) message.error(error?.friendlyMessage || '欧盟联系人资料加载失败'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [company?.id, form]);

  const save = async () => {
    const values = await form.validateFields().catch(() => null);
    if (!values) return;
    setSaving(true);
    try {
      const data = await api.put(`/companies/${company.id}/eu-representative`, values, { silent: true });
      message.success(data.message || '欧盟联系人已保存');
    } catch (error) {
      message.error(error?.friendlyMessage || '保存失败，请重试');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Spin spinning={loading}>
      <Card
        className="doc-eu-rep-card"
        title="欧盟联系人"
        extra={<Button type="primary" icon={<SaveOutlined />} loading={saving} disabled={loading} onClick={save}>保存</Button>}
      >
        <p className="form-hint">
          两组都是非必填：出口到欧盟的电池如由欧盟境内的授权代表履行法规义务，在「欧盟授权代表」里填写机构信息；需要留一个具体联系人时，在「欧盟代理联系人」里填写。没有授权代表时全部留空即可。
        </p>
        <Form form={form} layout="vertical" className="doc-eu-rep-form">
          {groups.map(({ key, label, hint, fields, textarea }) => (
            <React.Fragment key={key}>
              <Divider orientation="left" plain>{label}</Divider>
              <p className="form-hint">{hint}</p>
              <div className="form-grid two">
                {fields.map(([name, fieldLabel, placeholder, maxLength, rules]) => (
                  <Form.Item key={name} name={name} label={fieldLabel} rules={rules ? [rules] : undefined}>
                    <Input maxLength={maxLength} placeholder={placeholder} />
                  </Form.Item>
                ))}
              </div>
              {textarea && <Form.Item name={textarea[0]} label={textarea[1]}>
                <Input.TextArea rows={3} maxLength={2000} showCount placeholder={textarea[2]} />
              </Form.Item>}
            </React.Fragment>
          ))}
        </Form>
        <p className="form-hint">
          声明文件里的制造商名称、地址、邮编、联系人、邮箱、电话取自 <Link to="/members">企业资料</Link>，填写完整后才会全部显示。
        </p>
      </Card>
    </Spin>
  );
}
