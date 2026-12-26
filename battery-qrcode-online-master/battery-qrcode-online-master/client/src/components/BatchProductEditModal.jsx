import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Checkbox, Divider, Input, InputNumber, Modal, Radio, Select, Tag, message } from 'antd';
import { FormOutlined } from '@ant-design/icons';
import api from '../api';
import { useApp } from '../store';
import CertificationSelect from './CertificationSelect';

/**
 * 批量修改产品信息（仅超级管理员）：把勾选产品（可含子产品）的指定字段统一设为同一内容或清空。
 * 每个字段三态：不改（默认）/ 清空 / 统一设为。没选「清空 / 设为」的字段不会被提交，不会被改动。
 *
 * 规则（与后端 productBatchUpdate 白名单一致）：
 * - 多语言字段（产品名称、电池类别、产品类型、制造地点、循环寿命、适用灭火剂）被统一修改时，
 *   后端会移除该字段的各语言旧译文，防止公开页显示过期译文；需要重新翻译。
 * - 已发布产品仍需重新发布，公开页才会更新；改的是默认批次 / 展示文案，不影响已有二维码。
 * - 结构化内容（有害物质、原材料、再生料、信息总览等）这里只支持批量清空，内容请在单个产品里编辑。
 */

const TAG_SPLIT_HINT = '回车或逗号分隔多个值';

const SECTIONS = [
  {
    title: '识别与制造',
    fields: [
      { key: 'productName', label: '产品名称', kind: 'text', translatable: true, noClear: true },
      { key: 'productType', label: '产品类型', kind: 'text', translatable: true },
      { key: 'category', label: '电池类别', kind: 'text', translatable: true, placeholder: '例如：便携式电池' },
      { key: 'batchNo', label: '生产批次', kind: 'text', hint: '产品的默认批次 / 公开页展示文案；已有二维码不受影响，以后生成二维码时仍需填实际追溯值' },
      { key: 'customerName', label: '客户名称', kind: 'text', hint: '仅后台按客户分组使用，不进入公开页；清空则取消分组' },
      { key: 'customerOrderNo', label: '订单号', kind: 'text', hint: '填写订单号时各语言共用；填写说明文字（中文超过 2 个字）时按语言翻译，统一修改后需用「按中文批量翻译」重新生成译文' },
      { key: 'serialNo', label: '序列号', kind: 'text', hint: '填写序列号时各语言共用；填写说明文字（中文超过 2 个字）时按语言翻译，统一修改后需用「按中文批量翻译」重新生成译文' },
      { key: 'version', label: '法规信息版本', kind: 'text', placeholder: '例如：(EU) 2023/1542' },
      { key: 'manufacturingDate', label: '制造日期', kind: 'text', hint: '填写具体日期（如 2026-10-05）时各语言共用；填写说明文字（如「详见实物」）时按语言翻译，统一修改后需用「按中文批量翻译」重新生成译文' },
      { key: 'manufacturePlace', label: '制造地点', kind: 'text', translatable: true },
    ],
  },
  {
    title: '规格与运行',
    fields: [
      { key: 'chemistry', label: '化学体系', kind: 'text' },
      { key: 'dimensions', label: '尺寸', kind: 'text' },
      { key: 'weightG', label: '重量', kind: 'text' },
      { key: 'nominalVoltage', label: '标称电压', kind: 'text' },
      { key: 'capacityMah', label: '额定容量', kind: 'text' },
      { key: 'energyWh', label: '额定能量', kind: 'text' },
      { key: 'cycleLife', label: '循环寿命', kind: 'text', translatable: true },
      { key: 'chargeCurrent', label: '标准充电电流', kind: 'text' },
      { key: 'dischargeCurrent', label: '标准放电电流', kind: 'text' },
      { key: 'maxChargeCurrent', label: '最大充电电流', kind: 'text' },
      { key: 'maxDischargeCurrent', label: '最大放电电流', kind: 'text' },
      { key: 'chargeCutoffVoltage', label: '充电截止电压', kind: 'text' },
      { key: 'dischargeCutoffVoltage', label: '放电截止电压', kind: 'text' },
      { key: 'chargeTemp', label: '充电温度范围', kind: 'text' },
      { key: 'dischargeTemp', label: '放电温度范围', kind: 'text' },
      { key: 'storageTemp', label: '储存温度范围', kind: 'text' },
      { key: 'thicknessExpansion', label: '厚度膨胀', kind: 'text' },
      { key: 'inpNo', label: 'INP 编号', kind: 'text' },
      { key: 'reportNo', label: '主报告编号', kind: 'text' },
    ],
  },
  {
    title: '安全与合规',
    fields: [
      { key: 'extinguishingAgents', label: '适用灭火剂', kind: 'tags', translatable: true, placeholder: TAG_SPLIT_HINT },
      { key: 'certifications', label: '合规认证', kind: 'certifications' },
      { key: 'carbonFootprintKgCo2e', label: '碳足迹（kg CO₂e）', kind: 'number' },
      { key: 'carbonFootprintMethodology', label: '碳足迹核算方法学', kind: 'text' },
      { key: 'carbonFootprintDeclarationVersion', label: '碳足迹声明版本', kind: 'text' },
      { key: 'carbonFootprintDeclarationDate', label: '碳足迹声明日期', kind: 'text', placeholder: 'YYYY-MM-DD' },
      { key: 'hazardousSubstances', label: '有害物质', kind: 'text', clearOnly: true },
      { key: 'otherHazardousSubstances', label: '有害物质（除铅镉汞以外）', kind: 'text', clearOnly: true },
      { key: 'rawMaterials', label: '原材料', kind: 'text', clearOnly: true },
      { key: 'recycledContent', label: '再生材料', kind: 'text', clearOnly: true },
      { key: 'recycledMetals', label: '再生料比例', kind: 'text', clearOnly: true },
      { key: 'overview', label: '信息总览', kind: 'text', clearOnly: true },
    ],
  },
  {
    title: '展示与声明',
    fields: [
      {
        key: 'brandMode', label: '品牌显示方式', kind: 'radio', noClear: true,
        options: [{ value: 'company', label: '沿用企业品牌' }, { value: 'custom', label: '自定义品牌' }, { value: 'hidden', label: '不显示' }],
      },
      { key: 'brandCustom', label: '自定义品牌', kind: 'text' },
      { key: 'docEnabled', label: '在线生成 DoC 声明文件', kind: 'switch', noClear: true },
      { key: 'docStampEnabled', label: '声明文件盖章', kind: 'switch', noClear: true },
      { key: 'docSignatureId', label: '声明文件签名', kind: 'signature' },
      { key: 'labelTemplateId', label: '信息总览展示的标签版式', kind: 'labelTemplate' },
      {
        key: 'inheritedFields', label: '合规板块引用方式', kind: 'radio', noClear: true,
        hint: '安全警告、废旧电池预防与管理、环境影响、碳足迹说明、符合性声明 5 个板块',
        options: [{ value: 'company', label: '全部引用企业统一配置' }, { value: 'custom', label: '全部改为本产品自定义' }],
      },
      { key: 'notes', label: '内部备注', kind: 'text', placeholder: '不在公开页展示' },
    ],
  },
];

/** 一条字段的操作状态。 */
const keep = () => ({ action: 'keep', value: undefined });

function ValueInput({ field, value, onChange }) {
  if (field.kind === 'tags') {
    return <Select mode="tags" tokenSeparators={[',', '，', '、', '\n']} placeholder={field.placeholder} value={value} onChange={onChange} style={{ width: '100%' }} />;
  }
  if (field.kind === 'certifications') return <CertificationSelect value={value} onChange={onChange} placeholder="点击勾选，或直接输入认证编号" />;
  if (field.kind === 'number') return <InputNumber min={0} value={value} onChange={onChange} style={{ width: 220 }} />;
  if (field.kind === 'switch') {
    return (
      <Radio.Group value={value} onChange={(event) => onChange(event.target.value)}
        options={[{ value: true, label: '开启' }, { value: false, label: '关闭' }]} optionType="button" />
    );
  }
  if (field.kind === 'radio') return <Radio.Group value={value} onChange={(event) => onChange(event.target.value)} options={field.options} />;
  if (field.kind === 'signature') return <SignatureSelect value={value} onChange={onChange} />;
  if (field.kind === 'labelTemplate') return <LabelTemplateSelect value={value} onChange={onChange} />;
  return <Input value={value} onChange={(event) => onChange(event.target.value)} placeholder={field.placeholder} maxLength={500} />;
}

function SignatureSelect({ value, onChange }) {
  const { company } = useApp();
  const [options, setOptions] = useState([]);
  useEffect(() => {
    if (!company?.id) return undefined;
    let cancelled = false;
    api.get(`/companies/${company.id}/doc/signatures`, { silent: true })
      .then((list) => { if (!cancelled) setOptions(Array.isArray(list) ? list : []); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [company?.id]);
  return (
    <Select
      showSearch optionFilterProp="label" placeholder="请选择签名" style={{ width: 280 }}
      value={value} onChange={onChange}
      options={options.map((item) => ({ value: item.id, label: item.name }))}
      notFoundContent={options.length ? null : '还没有签名，请到「DoC 统一配置」里添加'}
    />
  );
}

function LabelTemplateSelect({ value, onChange }) {
  const { company } = useApp();
  const [options, setOptions] = useState([]);
  useEffect(() => {
    if (!company?.id) return undefined;
    let cancelled = false;
    api.get('/labels/options', { silent: true })
      .then((list) => { if (!cancelled) setOptions(Array.isArray(list) ? list : []); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [company?.id]);
  return (
    <Select
      showSearch optionFilterProp="label" placeholder="请选择标签版式" style={{ width: 280 }}
      value={value} onChange={onChange}
      options={options.map((item) => ({ value: item.id, label: `${item.name}（${item.widthMm} × ${item.heightMm} mm）` }))}
      notFoundContent={options.length ? null : '还没有可用的标签版式，请先到「标签管理」里新建'}
    />
  );
}

export default function BatchProductEditModal({ open, productIds, onClose, onDone }) {
  const [state, setState] = useState({});
  const [includeChildren, setIncludeChildren] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (open) { setState({}); setIncludeChildren(true); setResult(null); }
  }, [open]);

  const operations = useMemo(() => Object.entries(state)
    .filter(([, entry]) => entry.action !== 'keep')
    .map(([field, entry]) => ({ field, action: entry.action, value: entry.value })), [state]);

  const update = (key, patch) => setState((current) => ({ ...current, [key]: { ...keep(), ...current[key], ...patch } }));

  const submit = async () => {
    if (!operations.length) { message.warning('请先选择要统一修改的字段（清空或统一设为）'); return; }
    for (const operation of operations) {
      const field = SECTIONS.flatMap((section) => section.fields).find((item) => item.key === operation.field);
      if (operation.action === 'set' && (operation.value == null || operation.value === '' || (Array.isArray(operation.value) && !operation.value.length))) {
        message.warning(`「${field.label}」选择了统一设为，请填写内容`); return;
      }
    }
    setSubmitting(true);
    try {
      const data = await api.post('/products/batch-update', { productIds, includeChildren, operations });
      setResult(data);
      if (data.failed?.length) message.warning(data.message || '部分产品修改失败');
      else message.success(data.message || '批量修改完成');
      onDone?.();
    } catch { /* api 拦截器已提示 */ } finally {
      setSubmitting(false);
    }
  };

  const renderField = (field) => {
    const entry = state[field.key] || keep();
    const actionOptions = field.clearOnly
      ? [{ value: 'keep', label: '不改' }, { value: 'clear', label: '清空' }]
      : [{ value: 'keep', label: '不改' }, ...(field.noClear ? [] : [{ value: 'clear', label: '清空' }]), { value: 'set', label: '统一设为' }];
    return (
      <div key={field.key} className="batch-edit-row">
        <div className="batch-edit-label">
          {field.label}
          {field.translatable && <Tag className="batch-edit-tag">多语言</Tag>}
          {field.clearOnly && <Tag className="batch-edit-tag">只支持清空</Tag>}
        </div>
        <div className="batch-edit-control">
          <Radio.Group size="small" value={entry.action} onChange={(event) => update(field.key, { action: event.target.value, value: undefined })} options={actionOptions} optionType="button" />
          {entry.action === 'set' && <ValueInput field={field} value={entry.value} onChange={(value) => update(field.key, { value })} />}
          {field.hint && <span className="form-hint batch-edit-hint">{field.hint}</span>}
        </div>
      </div>
    );
  };

  return (
    <Modal
      title="批量修改产品信息（仅超级管理员）"
      open={open}
      onCancel={() => !submitting && onClose?.()}
      maskClosable={!submitting}
      width={860}
      okText={`统一修改（${operations.length} 项字段）`}
      okButtonProps={{ loading: submitting, disabled: !operations.length }}
      onOk={submit}
      cancelText="关闭"
    >
      <Alert
        type="info"
        showIcon
        message={<span><FormOutlined /> 没选「清空 / 统一设为」的字段不会被改动</span>}
        description="统一修改直接覆盖所有勾选产品，不做冲突检测。已发布产品需重新发布后公开页才会更新；多语言字段被统一修改时，该字段的各语言旧译文会被移除，请之后用「按中文批量翻译」重新生成。已有二维码不受影响。"
      />
      <p style={{ margin: '12px 0 4px' }}>
        已勾选 <b>{productIds.length}</b> 个主产品。
        <Checkbox checked={includeChildren} onChange={(event) => setIncludeChildren(event.target.checked)} style={{ marginLeft: 16 }}>
          同时修改这些主产品下的全部子产品
        </Checkbox>
      </p>
      {result && (
        <Alert
          style={{ marginBottom: 12 }}
          type={result.failed?.length ? 'warning' : 'success'}
          showIcon
          message={result.message}
          description={result.failed?.length ? result.failed.slice(0, 8).map((item) => <div key={item.id}>{item.model}：{item.reason}</div>) : undefined}
        />
      )}
      <Divider style={{ margin: '8px 0 12px' }} />
      {SECTIONS.map((section) => (
        <div key={section.title} className="batch-edit-section">
          <div className="form-section-title">{section.title}</div>
          {section.fields.map(renderField)}
        </div>
      ))}
    </Modal>
  );
}
