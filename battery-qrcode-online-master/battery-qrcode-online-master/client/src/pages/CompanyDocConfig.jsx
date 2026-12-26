import React, { useCallback, useEffect, useState } from 'react';
import { Button, Card, Form, Input, Progress, Select, Space, Spin, Tabs, Tag, message } from 'antd';
import { SaveOutlined, TranslationOutlined } from '@ant-design/icons';
import api from '../api';
import { can, useApp } from '../store';
import useStickyTab from '../utils/useStickyTab';
import DocEuRepresentativePanel from '../components/DocEuRepresentativePanel';
import DocSignaturesPanel from '../components/DocSignaturesPanel';
import DocStampPanel from '../components/DocStampPanel';
import { LANGUAGE_OPTIONS } from '../../../shared/languages.js';
import { DOC_FIELDS, DOC_FIELD_HINTS, DOC_FIELD_LABELS } from '../../../shared/docConfig.js';

const POLL_MS = 3000;

/**
 * DoC 符合性声明的统一条款配置。
 * 与「安全与合规」共用同一行企业配置、译文列和翻译队列；各语言译文改完点保存即可人工修正。
 */
export default function CompanyDocConfig() {
  const { company } = useApp();
  const [form] = Form.useForm();
  const [language, setLanguage] = useState('zh');
  const [doc, setDoc] = useState(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [translating, setTranslating] = useState(false);

  const apply = useCallback((data) => {
    setDoc(data);
    form.setFieldsValue({ ...data.fields, translations: data.translations || {} });
  }, [form]);

  const load = useCallback(async () => {
    if (!company?.id) return;
    const data = await api.get(`/companies/${company.id}/compliance`, { silent: true });
    apply(data);
  }, [company?.id, apply]);

  useEffect(() => {
    form.resetFields();
    setDoc(null);
    if (!company?.id) return;
    setLoading(true);
    load().catch(() => { /* 接口封装已提示 */ }).finally(() => setLoading(false));
  }, [company?.id, load, form]);

  const busy = ['pending', 'running'].includes(doc?.translationStatus);
  useEffect(() => {
    if (!company?.id || !busy) return undefined;
    const timer = setInterval(async () => {
      try {
        const data = await api.get(`/companies/${company.id}/compliance`, { silent: true });
        setDoc(data);
        if (!['pending', 'running'].includes(data.translationStatus)) message.success('DoC 条款翻译已完成');
      } catch { /* 下一轮重试 */ }
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [company?.id, busy]);

  const save = async () => {
    const values = form.getFieldsValue(true);
    setSaving(true);
    try {
      const data = await api.put(`/companies/${company.id}/compliance`, {
        ...Object.fromEntries(DOC_FIELDS.map((field) => [field, values[field]])),
        translations: values.translations || {},
        lockVersion: doc?.lockVersion,
      }, { silent: true });
      apply(data);
      message.success(data.message || '已保存');
    } catch (error) {
      if (error?.response?.status === 409) message.warning('该配置已被他人更新，请刷新页面后重试');
      else message.error(error?.friendlyMessage || '保存失败，请重试');
    } finally {
      setSaving(false);
    }
  };

  const translateAll = async () => {
    setTranslating(true);
    try {
      const data = await api.post(`/companies/${company.id}/compliance/translate`, {}, { silent: true });
      message.info(data.message);
      await load();
    } catch (error) {
      message.error(error?.friendlyMessage || '翻译失败，请重试');
    } finally {
      setTranslating(false);
    }
  };

  const status = doc?.translationStatus || 'idle';
  const done = Number(doc?.translationDone || 0);
  const total = Number(doc?.translationTotal || 0);
  const statusView = busy
    ? <div style={{ width: 150 }}><Progress percent={total ? Math.round(done / total * 100) : 0} size="small" status={status === 'running' ? 'active' : 'normal'} /><span className="muted">{status === 'pending' ? '等待翻译' : '后台翻译'} {done}/{total}</span></div>
    : status === 'failed' ? <Tag color="red">翻译失败：{doc?.translationError}</Tag>
      : <Tag color="green">已翻译 {doc?.translatedLanguages?.length || 0} 种语言</Tag>;
  const needTranslate = Boolean(doc?.translatableContent) && (Number(doc?.incompleteLanguages || 0) > 0 || Boolean(doc?.translationError));

  const tabsItems = [
          {
            key: 'clauses',
            label: '条款与译文',
            children: <Spin spinning={loading}>
              <div className="doc-config-toolbar">
                {statusView}
                <Space>
                  {needTranslate && <Button icon={<TranslationOutlined />} disabled={busy || translating} loading={translating} onClick={translateAll}>翻译全部语言</Button>}
                  <Button type="primary" icon={<SaveOutlined />} loading={saving} disabled={busy} onClick={save}>保存</Button>
                </Space>
              </div>
              <Card>
                <div className="template-picker product-language-picker">
                  <div className="language-picker-main">
                    <span className="picker-label">条款语言</span>
                    <Select value={language} onChange={setLanguage} showSearch optionFilterProp="label" style={{ width: 260 }}
                      options={LANGUAGE_OPTIONS.map((item) => ({ value: item.code, label: `${item.nativeName} · ${item.label}` }))} />
                  </div>
                  <p className="picker-note">这些条款会出现在所有开启在线 DoC 的产品声明文件里；产品型号、企业资料由系统自动填入，无需在这里维护。</p>
                </div>
                <Form form={form} layout="vertical">
                  {DOC_FIELDS.map((field) => (
                    <Form.Item key={field} name={language === 'zh' ? [field] : ['translations', language, field]}
                      label={DOC_FIELD_LABELS[field]} extra={DOC_FIELD_HINTS[field]}>
                      <Input.TextArea rows={language === 'zh' ? 3 : 4} maxLength={4000} showCount disabled={busy} />
                    </Form.Item>
                  ))}
                </Form>
              </Card>
            </Spin>,
          },
          // 欧盟授权代表、欧盟代理联系人属于企业资料，按「企业资料」权限开放；没有该权限的账号看不到这一页签
          can(company, 'profile') && {
            key: 'euRep',
            label: '欧盟联系人',
            children: <DocEuRepresentativePanel />,
          },
          {
            key: 'signatures',
            label: '签名管理',
            // Tabs 默认首次切到该页签才渲染，不会在进入页面时就请求签名库
            children: <DocSignaturesPanel />,
          },
          {
            key: 'stamp',
            label: '盖章',
            children: <DocStampPanel />,
          },
  ];
  // 当前页签记到会话存储里：保存后页面重绘也停留在原来的页签
  const [activeTab, setActiveTab] = useStickyTab('clauses', tabsItems);

  return (
    <div className="page-container company-doc-config-page">
      <div className="page-heading">
        <div>
          <span className="eyebrow">DOC TEMPLATE</span>
          <h1>DoC 统一配置</h1>
          <p>全企业共用一套符合性声明条款、欧盟授权代表与欧盟代理联系人、签名库和电子章：产品在「合规声明区块」开启并选用签名后，声明文件按当前数据实时生成，落款处自动盖上电子章。中文条款维护后点「保存」自动翻译改动内容；各语言译文可直接修改并保存。</p>
        </div>
      </div>
      <Tabs activeKey={activeTab} onChange={setActiveTab} items={tabsItems} />
    </div>
  );
}
