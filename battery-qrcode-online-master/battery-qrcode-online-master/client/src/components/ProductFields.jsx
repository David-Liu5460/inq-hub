import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, AutoComplete, Button, Form, Input, InputNumber, Modal, Radio, Select, Switch, Tabs, Tag, Tooltip, message } from 'antd';
import SelectMenu from './SelectMenu';
import { ArrowDownOutlined, ArrowUpOutlined, FileTextOutlined, InfoCircleOutlined, MinusCircleOutlined, PlusOutlined, RightOutlined, SyncOutlined } from '@ant-design/icons';
import { LANGUAGE_OPTIONS } from '../../../shared/languages.js';
import { BRAND_MODES, CATEGORY_OPTIONS, CHEMISTRY_PRESETS, CHEMICAL_FORMULA_PRESETS, DEFAULT_BRAND_MODE, MAX_BRAND_CUSTOM_LENGTH, toChemicalNotation, chemicalSearchKey } from '../../../shared/productOptions.js';
import { SPEC_UNIT_FIELDS, computeRatedEnergy, formatSpecValue, parseSpecValue } from '../../../shared/specUnits.js';
import SectionContentInput from './SectionContentInput';
import SectionContent from './SectionContent';
import { COMPLIANCE_FIELD_LABELS, COMPLIANCE_FIELDS } from '../../../shared/companyCompliance.js';
import { sectionHasContent } from '../../../shared/sectionContent.js';
import SectionIconPicker from './SectionIconPicker';
import ProductImageUploader from './ProductImageUploader';
import AutoTranslateSync from './AutoTranslateSync';
import DocSignatureCreateModal from './DocSignatureCreateModal';
import CertificationSelect from './CertificationSelect';
import { findCertificationConflicts } from './certificationCatalog';
import { isPresetComplianceStatement } from './compliancePreset';
import { SHARED_SPEC_FIELDS, resolveProductField } from '../../../shared/localizedProduct.js';
import { isAutoTranslatableField } from '../../../shared/autoTranslate.js';
import { CARBON_METHODOLOGIES, RECYCLED_METALS } from '../../../shared/carbonFootprint.js';
import { normalizePercentageInput } from '../../../shared/percentage.js';
import { suggestChemistryMaterials } from '../../../shared/chemistryMaterials.js';
import api, { reportClientEvent } from '../api';
import { can, useApp } from '../store';

const NO_SAVE_SIGNAL = { id: 0, fields: {}, changed: [] };
/** 企业统一配置各板块在快捷修改弹窗里的输入提示（与「安全与合规」页面一致） */
const COMPANY_SECTION_PLACEHOLDERS = {
  safetyWarnings: { richPlaceholder: '自由编排安全警告，可图文混排', itemPlaceholder: '例如：⚠️ 禁止拆解、挤压或短路' },
  wasteManagement: { richPlaceholder: '废物预防、单独收集、返还回收、安全处置等说明', itemPlaceholder: '例如：♻️ 通过指定收集点单独回收' },
  environmentalImpact: { richPlaceholder: '说明环境影响、健康风险及正确回收的益处', itemPlaceholder: '例如：避免投入火中或自然环境' },
  carbonFootprintNote: { richPlaceholder: '生命周期边界、核算规则、第三方核查信息等', itemPlaceholder: '例如：核算边界为原材料获取到产品出厂' },
  complianceStatement: { richPlaceholder: '欧盟电池法规及适用协调标准声明', itemPlaceholder: '例如：符合 Regulation (EU) 2023/1542' },
};

// maxLength 与后端列宽一致（services/products.js TEXT_FIELD_LIMITS）：所有语言共享的中文主字段落库为 VARCHAR，超长会被后端拒绝
const text = (placeholder, maxLength) => <Input placeholder={placeholder} maxLength={maxLength} />;
const tagSelect = (placeholder) => <Select mode="tags" tokenSeparators={[',', '，', '\n']} placeholder={placeholder} open={false} suffixIcon={null} />;

/**
 * 化学式 / 化学体系输入：内置电池行业预设可快速选用，同时允许自由输入化学方程式。
 * 输入数字自动转下标（LiFePO4 → LiFePO₄）；系数、电荷与反应箭头按行业惯例保留。
 */
function PresetChemInput({ presets, placeholder, value, onChange, disabled }) {
  const options = presets.map((item) => ({ value: item }));
  const searchKey = chemicalSearchKey(value);
  const filtered = searchKey ? options.filter((item) => chemicalSearchKey(item.value).includes(searchKey)) : options;
  return <Tooltip title="可直接输入化学式，数字自动转下标（LiFePO4 → LiFePO₄）；系数与电荷保持普通写法，可选内置预设" mouseEnterDelay={0.6}>
    <AutoComplete
      value={value}
      onChange={(next) => onChange(toChemicalNotation(next))}
      options={filtered.length ? filtered : options}
      placeholder={placeholder}
      disabled={disabled}
      filterOption={false}
      allowClear
      dropdownMatchSelectWidth={false}
      popupClassName="chem-preset-dropdown"
    />
  </Tooltip>;
}

// 规格输入：单位由系统固定，用户只填数值（值仍以带单位的文本存储）
function SpecNumberInput({ field, value, onChange, placeholder }) {
  const spec = SPEC_UNIT_FIELDS[field];
  const parsed = parseSpecValue(field, value) || { min: null, max: null };
  return (
    <InputNumber
      value={parsed.min}
      onChange={(next) => onChange(formatSpecValue(field, next, null))}
      addonBefore={spec.prefix}
      addonAfter={spec.unit}
      placeholder={placeholder}
      style={{ width: '100%' }}
    />
  );
}

function SpecRangeInput({ field, value, onChange, placeholder }) {
  const spec = SPEC_UNIT_FIELDS[field];
  const parsed = parseSpecValue(field, value) || { min: null, max: null };
  return (
    <div className="spec-range">
      <InputNumber
        value={parsed.min}
        onChange={(next) => onChange(formatSpecValue(field, next, parsed.max))}
        addonAfter={spec.unit}
        placeholder={placeholder}
      />
      <span className="spec-range-sep">～</span>
      <InputNumber
        value={parsed.max}
        onChange={(next) => onChange(formatSpecValue(field, parsed.min, next))}
        addonAfter={spec.unit}
        placeholder="上限"
      />
    </div>
  );
}

function PercentageInput({ value, onChange, disabled, placeholder }) {
  return <Input
    value={value == null ? '' : String(value)}
    onChange={(event) => onChange(normalizePercentageInput(event.target.value))}
    addonAfter="%"
    placeholder={placeholder}
    disabled={disabled}
    style={{ width: '100%' }}
  />;
}

const CUSTOM_CATEGORY = '__custom_category__';

/** 板块图标字段的占位容器：只用于注册字段，不渲染值（值是对象）。 */
function SectionIconsHolder() { return <span style={{ display: 'none' }} />; }

function CategorySelect({ value, onChange }) {
  const [customMode, setCustomMode] = useState(false);
  useEffect(() => { if (CATEGORY_OPTIONS.some((item) => item.value === value)) setCustomMode(false); }, [value]);
  if (customMode || (value && !CATEGORY_OPTIONS.some((item) => item.value === value))) {
    return <div className="category-custom-field"><Input value={value || ''} maxLength={190} placeholder="输入自定义电池类别，例如：无人机电池" onChange={(event) => onChange(event.target.value)} /><Button type="text" onClick={() => { setCustomMode(false); onChange(undefined); }}>选择预设</Button></div>;
  }
  return <SelectMenu value={value} onChange={(next) => { if (next === CUSTOM_CATEGORY) { setCustomMode(true); onChange(''); } else onChange(next); }} options={[...CATEGORY_OPTIONS, { value: CUSTOM_CATEGORY, label: '自定义类别…' }]} />;
}

const PLACEHOLDER_CACHE = new Map();
const PLACEHOLDER_PENDING = new Map();

/** 非中文译文框的占位提示：按当前语言即时翻译中文主数据，不写入表单值。 */
function useTranslatedPlaceholders(texts, language) {
  const [, setVersion] = useState(0);
  const signature = texts.join('\u0000');
  useEffect(() => {
    if (language === 'zh' || !texts.length) return undefined;
    const missing = [...new Set(texts)].filter((text) => !PLACEHOLDER_CACHE.has(`${language}:${text}`));
    if (!missing.length) return undefined;
    let cancelled = false;
    const batch = missing.slice(0, 100);
    const cacheKey = `${language}:${batch.join('\u0000')}`;
    let pending = PLACEHOLDER_PENDING.get(cacheKey);
    if (!pending) {
      pending = api.post('/products/translate-text', { texts: batch, targetLanguage: language }, { silent: true })
        .then(({ translations }) => {
          batch.forEach((text, index) => PLACEHOLDER_CACHE.set(`${language}:${text}`, translations?.[index] || ''));
        })
        .catch(() => { batch.forEach((text) => PLACEHOLDER_CACHE.set(`${language}:${text}`, '')); })
        .finally(() => PLACEHOLDER_PENDING.delete(cacheKey));
      PLACEHOLDER_PENDING.set(cacheKey, pending);
    }
    pending.then(() => { if (!cancelled) setVersion((value) => value + 1); });
    return () => { cancelled = true; };
  }, [language, signature]);
  return (text) => (language === 'zh' ? '' : PLACEHOLDER_CACHE.get(`${language}:${text}`) || '');
}

function ObjectList({ name, addLabel, fields, language }) {
  const form = Form.useFormInstance();
  const isChinese = language === 'zh';
  // Form.List 内的 Form.Item name 会自动加上列表前缀；译文必须直接读写 translations 绝对路径。
  const rootItems = Form.useWatch([name], form) || [];
  // translations 没有注册对应的 Form.Item，默认的 useWatch 只回传已注册字段的值、永远读不到译文；
  // 必须带 preserve 从完整表单数据里取，否则译文输入框输入后立刻被重置为空
  const translatedItems = Form.useWatch(['translations', language, name], { form, preserve: true }) || [];
  const englishItems = Form.useWatch(['translations', 'en', name], { form, preserve: true }) || [];
  const translatedValue = (items, index, key) => {
    const row = Array.isArray(items) ? items[index] : null;
    const value = row && typeof row === 'object' ? row[key] : '';
    return value == null ? '' : String(value);
  };
  const placeholderTexts = (rootItems || []).flatMap((row) => fields
    .filter((item) => !item.shared)
    .map((item) => row?.[item.name]))
    .filter((value) => typeof value === 'string' && value.trim()).map((value) => value.trim());
  const translatedPlaceholder = useTranslatedPlaceholders(placeholderTexts, language);
  const setTranslatedValue = (index, key, next) => {
    const all = form.getFieldValue('translations') || {};
    const current = all[language]?.[name];
    const rows = Array.isArray(current) ? [...current] : [];
    rows[index] = { ...(rows[index] && typeof rows[index] === 'object' ? rows[index] : {}), [key]: next === '' ? null : next };
    form.setFieldValue('translations', {
      ...all,
      [language]: { ...(all[language] || {}), [name]: rows },
    });
  };
  const removeRow = (index, remove) => {
    remove(index);
    const translations = form.getFieldValue('translations') || {};
    const next = Object.fromEntries(Object.entries(translations).map(([code, content]) => [code, {
      ...content,
      ...(Array.isArray(content?.[name]) ? { [name]: content[name].filter((_, itemIndex) => itemIndex !== index) } : {}),
    }]));
    form.setFieldValue('translations', next);
  };
  // 调整行顺序：主数据行与各语言的译文行一起移动，保持下标对应
  const moveRow = (from, to, move) => {
    if (to < 0) return;
    move(from, to);
    const translations = form.getFieldValue('translations') || {};
    const next = Object.fromEntries(Object.entries(translations).map(([code, content]) => {
      const rows = Array.isArray(content?.[name]) ? content[name] : null;
      if (!rows || to >= rows.length) return [code, content];
      const moved = [...rows];
      [moved[from], moved[to]] = [moved[to], moved[from]];
      return [code, { ...content, [name]: moved }];
    }));
    form.setFieldValue('translations', next);
  };
  return (
    <Form.List name={name}>
      {(items, { add, remove, move }) => (
        <div className="object-list">
          {items.map((field) => (
            <div className={`object-list-row${fields.length === 2 ? ' two-fields' : ''}`} key={field.key}>
              {fields.map((item) => {
                const sourceValue = rootItems?.[field.name]?.[item.name];
                // 非中文译文框的占位提示按当前语言翻译中文主数据；翻译不可用时回退到已存英文或通用提示。
                const sourceHint = !isChinese && !item.shared && typeof sourceValue === 'string' ? translatedPlaceholder(sourceValue.trim()) : '';
                const englishHint = isChinese || item.shared ? '' : translatedValue(englishItems, field.name, item.name);
                const placeholder = sourceHint || englishHint || item.placeholderEn || item.placeholder;
                const label = field.name === 0 ? item.label : undefined;
                if (!isChinese && !item.shared) {
                  return <Form.Item key={item.name} label={label}>
                    <Input
                      value={translatedValue(translatedItems, field.name, item.name)}
                      placeholder={placeholder}
                      onChange={(event) => setTranslatedValue(field.name, item.name, event.target.value)}
                    />
                  </Form.Item>;
                }
                return <Form.Item key={item.name} name={[field.name, item.name]} label={label} rules={item.required && isChinese ? [{ required: true, message: `请输入${item.label}` }] : []}>
                  {item.percentage
                    ? <PercentageInput placeholder={isChinese ? '如 2.5 或 1-5' : 'e.g. 2.5 or 1-5'} disabled={!isChinese && item.shared} />
                    : item.number
                      ? <InputNumber style={{ width: '100%' }} min={0} addonAfter={item.unit} disabled={!isChinese && item.shared} />
                    : item.preset
                      ? <PresetChemInput presets={item.preset} placeholder={placeholder} disabled={!isChinese && item.shared} />
                      : <Input placeholder={placeholder} disabled={!isChinese && item.shared} />}
                </Form.Item>;
              })}
              {isChinese && (
                <div className="object-list-ops">
                  <Tooltip title="上移"><Button type="text" size="small" icon={<ArrowUpOutlined />} disabled={field.name === 0} onClick={() => moveRow(field.name, field.name - 1, move)} /></Tooltip>
                  <Tooltip title="下移"><Button type="text" size="small" icon={<ArrowDownOutlined />} disabled={field.name === items.length - 1} onClick={() => moveRow(field.name, field.name + 1, move)} /></Tooltip>
                  <Button type="text" danger size="small" icon={<MinusCircleOutlined />} onClick={() => removeRow(field.name, remove)} className="remove-row" />
                </div>
              )}
            </div>
          ))}
          {isChinese
            ? <Button type="dashed" icon={<PlusOutlined />} onClick={() => add({})}>{addLabel}</Button>
            : <p className="form-hint">条目增删及「共享」值请在中文内容中维护；此处仅填写译文，空白项在公开页优先回退英文，英文也为空才显示中文。</p>}
        </div>
      )}
    </Form.List>
  );
}

/**
 * 可引用企业统一配置的板块：默认「使用企业统一配置」（只读预览企业内容，随企业配置实时更新、不参与本产品翻译）；
 * 打开「自定义内容」开关才在产品里填写，开启时先用企业配置的内容和译文自动填充（onCustomize），再在此基础上修改。
 * companyCompliance 为空（如产品模板页）时不提供引用功能，按普通字段渲染。
 */
function InheritableSection({ field, label, companyCompliance, language, onCustomize, onQuickEdit, children }) {
  const form = Form.useFormInstance();
  const inherited = (Form.useWatch('inheritedFields', form) || []).includes(field);
  if (!companyCompliance) return children;
  const setInherited = (next) => {
    form.setFieldValue('inheritedFields', COMPLIANCE_FIELDS.filter((item) => item === field ? next : (form.getFieldValue('inheritedFields') || []).includes(item)));
    if (!next) onCustomize?.(field);
  };
  // 标题行：左侧板块名 + 来源标签，右侧「自定义内容」开关；两种状态共用同一行，切换时布局不跳动
  const head = (tag) => (
    <div className="inherit-head">
      <div className="inherit-head-title"><span className="inherit-title">{label}</span>{tag}</div>
      <label className={`inherit-toggle${inherited ? '' : ' is-on'}`}>
        <span>自定义内容</span>
        <Switch size="small" checked={!inherited} onChange={(checked) => setInherited(!checked)} />
      </label>
    </div>
  );
  if (!inherited) {
    // 标题已在标题行展示，去掉表单项自带的标签，让编辑区占满整行
    const editor = React.isValidElement(children) ? React.cloneElement(children, { label: null }) : children;
    return <>
      {head(<span className="inherit-own-tag">本产品自定义</span>)}
      {editor}
    </>;
  }
  const companyContent = companyCompliance.fields?.[field];
  const preview = resolveProductField({ ...companyCompliance.fields, translations: companyCompliance.translations }, field, language);
  return <div className="inherit-field" data-field={field}>
    {head(<span className="inherit-source-group"><Link className="inherit-source" to="/compliance" title="打开企业统一配置页面">使用企业统一配置<RightOutlined /></Link>{onQuickEdit && <Button className="inherit-quick-edit" type="link" size="small" onClick={() => onQuickEdit(field)} title="在弹窗里修改企业统一配置的这部分内容">快捷修改</Button>}</span>)}
    {sectionHasContent(preview)
      ? <div className="inherit-field-preview"><SectionContent value={preview} variant="classic" /></div>
      : <p className="form-hint">企业统一配置里还没有这个板块的内容，公开页会显示本产品自己的内容。可先在「安全与合规」页面填写，或打开「自定义内容」开关在本产品里填写。</p>}
    <p className="form-hint">内容来自「安全与合规」企业配置，随企业配置实时更新，不在本产品里重复翻译。</p>
  </div>;
}

/**
 * 开关下方的 DoC 配置：从企业签名库选一份签名，声明文件按当前数据实时生成，不需要逐个产品签署。
 * 「预览声明文件」按已保存的数据生成：刚改选但未保存的签名与库里不一致时不出链接，避免预览到旧签名。
 * 下拉框底部带「新增签名」入口（签名库为空时它就是唯一的选项）：在弹窗里手写签名，保存后自动选中。
 * 企业上传了电子章时，签名下方多一个「声明文件盖章」开关（默认开），不需要盖章的产品在这里关闭。
 * @param savedSignatureId 产品已保存的签名 id（由父组件传入）
 */
function DocSignaturePicker({ productId, savedSignatureId = null }) {
  const { company } = useApp();
  const form = Form.useFormInstance();
  const selectRef = useRef(null);
  const docEnabled = Form.useWatch('docEnabled');
  const signatureId = Form.useWatch('docSignatureId');
  const [options, setOptions] = useState([]);
  // 企业电子章（PNG data URL）；空字符串表示企业还没有上传
  const [stamp, setStamp] = useState('');
  const [adding, setAdding] = useState(false);
  // 新增签名是写操作：没有编辑权限（如订阅到期）时不显示入口
  const canAdd = can(company, 'edit');
  /** 拉取签名库；签名库可能刚在「签名管理」或新增弹窗里有变化，所以每次展开下拉都重新拉。 */
  const loadOptions = useCallback(async () => {
    if (!company?.id) return [];
    const data = await api.get(`/companies/${company.id}/doc/signatures`, { silent: true });
    const list = Array.isArray(data) ? data : [];
    setOptions(list);
    return list;
  }, [company?.id]);
  useEffect(() => {
    if (!docEnabled || !company?.id) return undefined;
    let cancelled = false;
    loadOptions()
      .then((list) => { if (!cancelled) applyDefaultSignature(list); })
      .catch(() => { /* 签名库加载失败不阻塞编辑，接口封装已提示 */ });
    return () => { cancelled = true; };
    // applyDefaultSignature 只依赖表单与当前选中值，随 loadOptions 一起在开关变化时执行
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docEnabled, company?.id, loadOptions]);
  /** 当前没有选签名时（打开开关、或打开一个开了开关但没选签名的产品），选上企业默认签名；已经选了的不动。 */
  const applyDefaultSignature = (list) => {
    if (form.getFieldValue('docSignatureId')) return;
    const preset = list.find((item) => item.isDefault);
    if (preset) form.setFieldValue('docSignatureId', preset.id);
  };
  const defaultSignature = options.find((item) => item.isDefault);
  if (!docEnabled) return null;
  const saved = Boolean(productId && savedSignatureId) && Number(savedSignatureId) === Number(signatureId);
  // 按下时不抢焦点，点击后收起下拉框再打开弹窗
  const addEntry = canAdd && (
    <button type="button" className="doc-signature-add-entry" onMouseDown={(event) => event.preventDefault()}
      onClick={() => { selectRef.current?.blur(); setAdding(true); }}>
      <PlusOutlined /> 新增签名
    </button>
  );
  // 下拉里每项带签名缩略图和职务 / 地点 / 添加时间：同名签名（手写一份、上传一份）靠这些区分
  const optionRender = (option) => {
    const item = options.find((row) => row.id === option.value) || {};
    return <div className="doc-signature-option">
      <img className="doc-signature-option-thumb" src={item.signature} alt="" />
      <div className="doc-signature-option-text">
        <b>{item.name}</b>{item.isDefault && <Tag className="doc-signature-option-default">默认</Tag>}
        <span>{[item.title, item.place].filter(Boolean).join(' · ')}</span>
        <span className="muted">添加于 {String(item.signedAt || '').slice(0, 16).replace('T', ' ')}</span>
      </div>
    </div>;
  };
  return (
    <div className="doc-config-row">
      <Form.Item name="docSignatureId" label="声明文件签名" extra={defaultSignature
        ? `默认选用企业默认签名「${defaultSignature.name}」，可在下拉里更换；没有合适的可在下拉框里点「新增签名」直接添加。`
        : '从企业签名库中选择，没有合适的可在下拉框里点「新增签名」直接添加。在「签名管理」里可以设置默认签名，产品会默认选用。'}>
        <Select ref={selectRef} allowClear showSearch optionFilterProp="search" placeholder="请选择签名" style={{ width: 360 }}
          onOpenChange={(open) => { if (open && !adding) loadOptions().catch(() => { /* 已由接口封装提示 */ }); }}
          notFoundContent={addEntry || '签名库还是空的'}
          popupRender={options.length > 0 && canAdd ? (menu) => <>{menu}<div className="doc-signature-add-footer">{addEntry}</div></> : undefined}
          optionRender={optionRender}
          options={options.map((item) => ({
            value: item.id, search: `${item.name} ${item.nameEn} ${item.title} ${item.place}`.toLowerCase(),
            // 选中后的显示：带缩略图和添加时间，同名的签名（手写一份、上传一份）选完也能看出选的是哪份
            label: <span className="doc-signature-selected"><img src={item.signature} alt="" /><span className="doc-signature-selected-name">{item.name}</span><span className="muted">{String(item.signedAt || '').slice(5, 16).replace('T', ' ')}</span></span>,
          }))}
          filterOption={(input, option) => String(option?.search || '').includes(String(input).trim().toLowerCase())} />
      </Form.Item>
      {stamp && (
        <Form.Item name="docStampEnabled" label="声明文件盖章" valuePropName="checked"
          extra={<span className="doc-stamp-switch-hint">
            <img className="doc-stamp-thumb" src={stamp} alt="企业电子章" />
            企业已上传电子章：开启后盖在落款的签名上，不需要盖章的产品可以关闭。电子章在「DoC 统一配置 → 盖章」里更换。
          </span>}>
          <Switch checkedChildren="盖章" unCheckedChildren="不盖章" />
        </Form.Item>
      )}
      {saved
        ? <a href={`/doc/preview/${productId}`} target="_blank" rel="noreferrer"><FileTextOutlined /> 预览声明文件</a>
        : <span className="form-hint">{!productId ? '保存产品后可预览声明文件' : '选择签名并保存后，可预览实时生成的声明文件'}</span>}
      {adding && <DocSignatureCreateModal open onCancel={() => setAdding(false)} onCreated={(item) => {
        setOptions((list) => [item, ...list.filter((row) => row.id !== item.id)]);
        form.setFieldValue('docSignatureId', item.id);
      }} />}
    </div>
  );
}

/**
 * 公开档案「信息总览」里展示的标签：产品级设置，保存后实时生效，不需要重新发布。
 * 打开开关后从「标签管理」里已保存的版式中选一个；标签按本产品当前已发布的信息动态渲染，
 * 访客扫哪张二维码打开档案，标签上的「产品追溯链接」就指向哪张二维码。
 * 表单里只有一个字段 labelTemplateId（版式 id）：开关状态就是「是否选了版式」。
 */
function OverviewLabelPicker() {
  const { company } = useApp();
  const form = Form.useFormInstance();
  const [options, setOptions] = useState([]);
  useEffect(() => {
    if (!company?.id) return undefined;
    let cancelled = false;
    api.get('/labels/options', { silent: true })
      .then((list) => { if (!cancelled) setOptions(Array.isArray(list) ? list : []); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [company?.id]);
  const toggle = (checked) => {
    if (!checked) {
      form.setFieldValue('labelTemplateId', null);
      return;
    }
    if (options.length) form.setFieldValue('labelTemplateId', options[0].id);
    else message.warning('还没有可用的标签版式，请先到「标签管理」里新建');
  };
  // 开关关闭时没有挂载版式下拉，字段未注册：用 shouldUpdate 的 Form.Item 直接读表单值，开关关闭 / 打开都能即时刷新
  return (
    <Form.Item noStyle shouldUpdate={(before, after) => before.labelTemplateId !== after.labelTemplateId}>
      {({ getFieldValue }) => {
        const current = getFieldValue('labelTemplateId');
        const on = Boolean(current);
        return (
          <div className="overview-label-picker">
            <span className="overview-label-picker-label">展示标签</span>
            <Tooltip title="打开后，扫码打开的公开档案会在「信息总览」上方显示一张按本产品信息渲染的标签图片（产品型号、批次号、企业信息等自动填入）。版式在「标签管理」里维护，改版式后所有选用它的产品同步生效；保存后实时生效，不需要重新发布。">
              <InfoCircleOutlined className="overview-label-picker-info" />
            </Tooltip>
            <Switch size="small" checked={on} onChange={toggle} aria-label="在信息总览展示标签" />
            {on && (
              <Form.Item name="labelTemplateId" className="overview-label-picker-select" rules={[{ required: true, message: '请选择标签版式' }]}>
                <Select
                  aria-label="标签版式" showSearch optionFilterProp="search" placeholder="请选择标签版式"
                  loading={!options.length} options={options.map((item) => ({
                    value: item.id,
                    label: `${item.name}（${item.widthMm} × ${item.heightMm} mm）`,
                    search: `${item.name} ${item.widthMm} ${item.heightMm}`.toLowerCase(),
                  }))}
                />
              </Form.Item>
            )}
          </div>
        );
      }}
    </Form.Item>
  );
}

export default function ProductFields({ requireIdentity = true, attachmentsTab = null, productId, attachments = [], onAttachmentsTranslated, onTranslationsSynced, initialTab, autoTranslateReady = false, translationSaveSignal = NO_SAVE_SIGNAL, companyCompliance = null, onCustomize = null, onCompanyComplianceChange = null, companyBrand = '', onLanguageChange = null, savedDocSignatureId = null }) {
  const [language, setLanguage] = useState('zh');
  // 内容语言变化时通知外部（右侧实时预览跟随显示对应语言）
  useEffect(() => { onLanguageChange?.(language); }, [language, onLanguageChange]);
  // 支持从外部（如报告预警跳转）直接定位到指定页签
  const [activeTab, setActiveTab] = useState(initialTab || 'identity');
  const current = LANGUAGE_OPTIONS.find((item) => item.code === language);
  const form = Form.useFormInstance();
  // 合规认证 ↔ 符合性声明：只在声明仍是系统内置的逐项输入内容时比对（两边内容对不上时在两处标红提示，只提示，不阻止保存）。
  // 本产品「自定义内容」的声明，或企业在统一配置里改过文字、换成自由编排 / 轮播的声明，都视为企业已按实际情况核对过，不再提示。
  const watchedCertifications = Form.useWatch('certifications', form);
  const watchedInherited = Form.useWatch('inheritedFields', form) || [];
  const statementInherited = watchedInherited.includes('complianceStatement')
    && sectionHasContent(companyCompliance?.fields?.complianceStatement);
  // 引用的仍是系统预置的声明（从未保存过，或文字仍与预置逐字相同）：
  // 预置文案只是模板，需提醒企业核对是否真的取得了声明里的认证 / 标准
  const statementIsPreset = statementInherited && isPresetComplianceStatement(companyCompliance);
  const certConflicts = useMemo(() => (statementIsPreset ? findCertificationConflicts({
    certifications: watchedCertifications,
    statement: companyCompliance.fields.complianceStatement,
  }) : { checked: false, missing: [], unexpected: [] }), [watchedCertifications, statementIsPreset, companyCompliance]);
  const certConflictCount = certConflicts.missing.length + certConflicts.unexpected.length;
  // 快捷修改企业统一配置的某个板块：在弹窗里改中文内容并保存，全企业引用它的产品同步生效
  const { company } = useApp();
  const [companyEditorField, setCompanyEditorField] = useState(null);
  const [companyEditorSaving, setCompanyEditorSaving] = useState(false);
  // 弹窗里正在编辑的内容（下次打开时重置为企业配置里的当前内容）
  const [companyDraft, setCompanyDraft] = useState(null);
  const canEditCompany = Boolean(company?.id) && can(company, 'edit');
  const openCompanyEditor = (field) => {
    setCompanyDraft(companyCompliance.fields[field] ?? null);
    setCompanyEditorField(field);
  };
  const saveCompanySection = async () => {
    const field = companyEditorField;
    const label = COMPLIANCE_FIELD_LABELS[field];
    if (field === 'complianceStatement' && !sectionHasContent(companyDraft)) {
      message.warning(`${label}不能为空`);
      return;
    }
    setCompanyEditorSaving(true);
    try {
      const data = await api.put(`/companies/${company.id}/compliance`, { [field]: companyDraft, lockVersion: companyCompliance.lockVersion }, { silent: true });
      onCompanyComplianceChange?.(data);
      setCompanyEditorField(null);
      message.success(data.message || '已保存，全部产品的公开页已更新');
    } catch (error) {
      if (error?.response?.status === 409) {
        // 企业统一配置刚被他人更新：换成服务器上的最新内容，核对后再保存
        api.get(`/companies/${company.id}/compliance`, { silent: true }).then((latest) => {
          onCompanyComplianceChange?.(latest);
          setCompanyDraft(latest.fields?.[field] ?? null);
        }).catch(() => { /* 请求失败已由接口封装提示 */ });
        message.warning('企业统一配置刚被他人更新，已载入最新内容，请核对后再保存');
        return;
      }
      message.error(error?.friendlyMessage || '保存失败，请重试');
    } finally {
      setCompanyEditorSaving(false);
    }
  };
  const statementEditorButton = canEditCompany && (
    <Button size="small" type="primary" onClick={() => openCompanyEditor('complianceStatement')}>修改企业统一配置</Button>
  );
  // 额定能量自动计算：填好标称电压和额定容量后按 电压 × 容量 ÷ 1000 填入。
  // 只在额定能量为空、或仍是上次自动算出的值时覆盖；用户手动改过的不动。
  const voltageValue = Form.useWatch('nominalVoltage', form);
  const capacityValue = Form.useWatch('capacityMah', form);
  const energyValue = Form.useWatch('energyWh', form);
  const autoEnergyRef = useRef(null);
  useEffect(() => {
    const computed = computeRatedEnergy(voltageValue, capacityValue);
    if (computed === null) return;
    const current = String(energyValue ?? '').trim();
    const next = String(computed);
    if (current === next) { autoEnergyRef.current = next; return; }
    if (current !== '' && current !== autoEnergyRef.current) return;
    autoEnergyRef.current = next;
    form.setFieldValue('energyWh', next);
    // energyValue 只用来判断是否可以覆盖，不作为依赖：用户主动清空额定能量后，不在这次改动里又填回去
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voltageValue, capacityValue, form]);
  // 板块自定义图标：产品级共享，所有语言通用
  const hazardousIcon = Form.useWatch(['sectionIcons', 'hazardousSubstances'], form);
  const otherHazardousIcon = Form.useWatch(['sectionIcons', 'otherHazardousSubstances'], form);
  const rawMaterialsIcon = Form.useWatch(['sectionIcons', 'rawMaterials'], form);
  // 品牌显示方式：决定是否展示「自定义品牌」输入框与企业品牌提示
  const watchBrandMode = Form.useWatch('brandMode', form) || DEFAULT_BRAND_MODE;
  const setSectionIcon = (section, icon) => {
    const current = form.getFieldValue('sectionIcons') || {};
    const next = { ...current };
    if (icon) next[section] = icon; else delete next[section];
    form.setFieldValue('sectionIcons', next);
  };
  // 化学体系（中文主数据）→ 有害物质 / 关键原材料自动填充：只在列表为空时写入，不覆盖手动调整。
  const chemistryValue = Form.useWatch('chemistry', form);
  // 生产批次：普通批次号各语言通用；只有写成含中文的说明文字时，其它语言才出现单独的批次译文输入框
  // 以下几个字段的条件命名 watch 必须带 preserve 从完整表单数据取值：切到其它语言后 Form.Item 挪到 translations 路径，
  // 默认 watch 只回传已注册字段，会把字段读成 undefined，导致「名称路径 → 未注册 → 又切回」无限振荡（React #185）
  const batchNoValue = Form.useWatch('batchNo', { form, preserve: true });
  // 制造日期：具体日期各语言通用；写成说明文字（如「详见实物」）时，其它语言才出现单独的译文输入框
  const manufacturingDateValue = Form.useWatch('manufacturingDate', { form, preserve: true });
  const manufacturingDateIsText = isAutoTranslatableField('manufacturingDate', manufacturingDateValue);
  // 订单号、序列号：与生产批次相同，普通编号各语言共用，写成说明文字（中文超过 2 个字）时其它语言才出现单独的译文输入框
  const orderNoIsText = isAutoTranslatableField('customerOrderNo', Form.useWatch('customerOrderNo', { form, preserve: true }));
  const serialNoIsText = isAutoTranslatableField('serialNo', Form.useWatch('serialNo', { form, preserve: true }));
  const lastFilledChemistry = useRef(null);
  // 只在新建/模板场景自动推断：编辑已有产品时，用户刻意清空的有害物质不能被重新填充后被保存写回
  const autoFillMaterials = !productId;
  useEffect(() => {
    if (!autoFillMaterials) return;
    const source = String(chemistryValue || '').trim();
    if (!source || source === lastFilledChemistry.current) return;
    lastFilledChemistry.current = source;
    const { hazardous, rawMaterials } = suggestChemistryMaterials(source);
    if (!hazardous.length && !rawMaterials.length) return;
    const patch = {};
    if (!(form.getFieldValue('hazardousSubstances') || []).length) patch.hazardousSubstances = hazardous;
    if (!(form.getFieldValue('rawMaterials') || []).length) patch.rawMaterials = rawMaterials;
    if (Object.keys(patch).length) form.setFieldsValue(patch);
  }, [autoFillMaterials, chemistryValue, form]);
  const applyChemistryMaterials = (source, hazardous, rawMaterials, hadContent) => {
    const hazardousBefore = (form.getFieldValue('hazardousSubstances') || []).length;
    const rawBefore = (form.getFieldValue('rawMaterials') || []).length;
    form.setFieldsValue({ hazardousSubstances: hazardous, rawMaterials });
    reportClientEvent('client.fill_materials', '按化学体系填充材料', {
      chemistry: source,
      hadContent,
      hazardousBefore,
      rawBefore,
      hazardousAfter: hazardous.length,
      rawAfter: rawMaterials.length,
    });
    message.success(hadContent ? '已按化学体系填充并覆盖原有内容，可在保存前逐项恢复' : '已按化学体系填充，可继续手动调整');
  };
  const fillMaterialsFromChemistry = () => {
    const source = String(form.getFieldValue('chemistry') || '').trim();
    if (!source) { message.warning('请先填写化学体系'); return; }
    const { hazardous, rawMaterials } = suggestChemistryMaterials(source);
    if (!hazardous.length && !rawMaterials.length) { message.warning('未能从化学体系推断出材料，请手动填写'); return; }
    const hazardousBefore = form.getFieldValue('hazardousSubstances') || [];
    const rawBefore = form.getFieldValue('rawMaterials') || [];
    if (hazardousBefore.length || rawBefore.length) {
      Modal.confirm({
        title: '按化学体系重新填充材料？',
        content: `将用「${source}」推断的结果覆盖已填写的 ${hazardousBefore.length} 项有害物质、${rawBefore.length} 项关键原材料。覆盖后可在保存前的改动确认弹窗中逐项恢复，或直接关闭填写页放弃本次修改。`,
        okText: '覆盖并填充',
        cancelText: '取消',
        onOk: () => applyChemistryMaterials(source, hazardous, rawMaterials, true),
      });
      return;
    }
    applyChemistryMaterials(source, hazardous, rawMaterials, false);
  };
  const name = (key) => language === 'zh' || SHARED_SPEC_FIELDS.has(key) ? [key] : ['translations', language, key];
  const required = requireIdentity ? [{ required: true, message: '此项为必填项' }] : [];
  const languageRequired = requireIdentity && language === 'zh' ? required : [];
  const items = [
    { key: 'identity', label: '识别与制造', children: <>
      <div className="form-section-title form-section-title-icon">
        <span>信息总览（{current.label}）</span>
        {/* 展示在信息总览的标签是产品级设置（保存后实时生效，不进发布快照），产品模板不涉及 */}
        {requireIdentity && <OverviewLabelPicker />}
      </div>
      <p className="form-hint">展示在公开档案型号卡与制造商之间：默认「逐项输入」，一行一条（写「标签：值」即按键值对排版），也可切换为「自由编排」富文本。</p>
      <Form.Item name={name('overview')} label="信息总览" extra="图片、图标与排版所有语言共享，文字按语言维护；支持自由编排、逐项输入或轮播图+文案"><SectionContentInput structureReadOnly={language !== 'zh'} richPlaceholder="可自由编排信息总览，支持图文混排" itemPlaceholder="例如：标称电压：3.7V" /></Form.Item>
      <div className="form-grid two">
        <Form.Item name="internalName" label="对内命名（仅内部可见）" extra="用于区分同一产品下不同客户的子产品，不会出现在公开页、二维码或任何对外内容中；主产品默认「主产品」">{text('例如：客户 A · 欧盟版')}</Form.Item>
        <Form.Item name="customerName" label="客户名称（仅内部可见）" extra="同一客户的不同批次子产品填写相同客户名称，可在产品展开面板里按客户收起并下钻；不会出现在公开页、二维码或任何对外内容中">{text('例如：客户 A')}</Form.Item>
      </div>
      <div className="form-grid two">
        <Form.Item name={name('productName')} label={`产品名称（${current.label}）`} rules={languageRequired}>{text('例如：聚合物锂离子电池')}</Form.Item>
        <Form.Item name="model" label="产品型号（共享）" rules={required}>{text('与检测报告保持一致', 120)}</Form.Item>
        <Form.Item name={name('category')} label="电池类别"><CategorySelect /></Form.Item>
        <Form.Item name={name('productType')} label="产品类型" extra="展示在公开档案型号卡下方，与「化学体系」相互独立">{text('例如：锂离子电芯 / 便携式电源')}</Form.Item>
        <Form.Item name={isAutoTranslatableField('batchNo', batchNoValue) ? name('batchNo') : 'batchNo'} label={isAutoTranslatableField('batchNo', batchNoValue) ? `生产批次（${current.label}）` : '生产批次（各语言通用）'} extra={isAutoTranslatableField('batchNo', batchNoValue) ? '批次栏写的是说明文字：各语言可分别填写；未填写的语言依次显示英文、中文' : '产品默认批次；生成二维码时可直接填写其他批次，覆盖此默认批次号'}>{text('例如：20261005-001', 120)}</Form.Item>
        <Form.Item name={orderNoIsText ? name('customerOrderNo') : 'customerOrderNo'} label={orderNoIsText ? `订单号（${current.label}）` : '订单号（各语言通用）'} extra={orderNoIsText ? '订单号栏写的是说明文字：各语言可分别填写；未填写的语言依次显示英文、中文。生成二维码时仍请填写具体订单号' : '填写订单号或合同编号时各语言共用；填写说明文字（中文超过 2 个字）时按语言翻译。生成二维码时可填写其他订单号，覆盖此默认订单号'}>{text('客户订单号或合同编号', 120)}</Form.Item>
        <Form.Item name={serialNoIsText ? name('serialNo') : 'serialNo'} label={serialNoIsText ? `序列号（${current.label}）` : '序列号（各语言通用）'} extra={serialNoIsText ? '序列号栏写的是说明文字：各语言可分别填写；未填写的语言依次显示英文、中文' : '填写序列号时各语言共用；填写说明文字（中文超过 2 个字）时按语言翻译'}>{text('选填', 120)}</Form.Item>
        <Form.Item name="version" label="法规信息版本（共享）" extra="所有语言共用同一版本号，默认 (EU) 2023/1542">{text('例如：(EU) 2023/1542', 80)}</Form.Item>
        <Form.Item name={manufacturingDateIsText ? name('manufacturingDate') : 'manufacturingDate'} label={manufacturingDateIsText ? `制造日期（${current.label}）` : '制造日期（各语言通用）'} extra={manufacturingDateIsText ? '制造日期栏写的是说明文字：各语言可分别填写；未填写的语言依次显示英文、中文' : '填写具体日期（如 2026-10-05）时各语言共用；填写说明文字（如「详见实物」）时按语言翻译'}>{text('例如：2026/10、2026-10-05 或 详见实物', 120)}</Form.Item>
        <Form.Item name={name('manufacturePlace')} label="制造地点">{text('实际生产地点')}</Form.Item>
      </div>
      <div className="form-section-title">产品图片（选填，公开档案展示，所有语言共享）</div>
      <Form.Item label="产品图片（最多 5 张，PNG/JPG/WEBP，单张不超过 5MB）"><ProductImageUploader key={`images-${productId || 'new'}`} productId={productId} /></Form.Item>
      {/* 品牌显示是产品级设置（实时生效，不进发布快照），产品模板不涉及 */}
      {requireIdentity && <>
        <div className="form-section-title">品牌显示（公开页「制造商」信息里的品牌一项，保存后实时生效，无需重新发布）</div>
        <Form.Item name="brandMode" label="品牌显示方式" extra={watchBrandMode === 'company' ? (companyBrand ? `当前企业品牌：${companyBrand}` : '企业资料里还没有填写品牌，公开页将不显示品牌') : undefined}>
          <Radio.Group options={BRAND_MODES} />
        </Form.Item>
        {watchBrandMode === 'custom' && <Form.Item name="brandCustom" label="自定义品牌" rules={[{ required: true, whitespace: true, message: '请填写自定义品牌名称' }]} extra="适用于下游客户希望露出自己品牌的场景；所有语言版公开页显示同一名称，不参与自动翻译。">
          <Input maxLength={MAX_BRAND_CUSTOM_LENGTH} placeholder="例如：客户品牌名" />
        </Form.Item>}
      </>}
    </> },
    { key: 'specs', label: '规格与运行', children: <>
      <div className="form-grid three">
        <Form.Item name="weightG" label="重量（共享）"><Input addonAfter="g" maxLength={80} placeholder="支持公差，如 60±5" /></Form.Item>
        <Form.Item name="nominalVoltage" label="标称电压（共享）"><Input addonAfter="V" maxLength={80} placeholder="支持公差，如 3.7±0.2" /></Form.Item>
        <Form.Item name="capacityMah" label="额定容量（共享）"><Input addonAfter="mAh" maxLength={80} placeholder="支持公差，如 4000（+5/-10）" /></Form.Item>
        <Form.Item name="energyWh" label="额定能量（共享）" extra="填写标称电压和额定容量后自动计算（电压 × 容量 ÷ 1000），可手动修改"><Input addonAfter="Wh" maxLength={80} placeholder="自动计算；也支持公差，如 14.8±0.4" /></Form.Item>
        <Form.Item name="dimensions" label="尺寸（共享）">{text('厚 × 宽 × 长', 120)}</Form.Item>
        <Form.Item name="inpNo" label="INP 编号（共享）">{text('', 120)}</Form.Item>
        <Form.Item name="reportNo" label="主报告编号（共享）">{text('', 190)}</Form.Item>
        <Form.Item name={name('cycleLife')} label="循环寿命" extra="包含文字说明，按语言分别维护">{text('≥300 次，容量保持率 80%')}</Form.Item>
        <Form.Item name="chargeCurrent" label="标准充电电流（共享）"><SpecNumberInput field="chargeCurrent" placeholder="0.2" /></Form.Item>
        <Form.Item name="dischargeCurrent" label="标准放电电流（共享）"><SpecNumberInput field="dischargeCurrent" placeholder="0.2" /></Form.Item>
        <Form.Item name="maxChargeCurrent" label="最大充电电流（共享）"><SpecNumberInput field="maxChargeCurrent" placeholder="1.0" /></Form.Item>
        <Form.Item name="maxDischargeCurrent" label="最大放电电流（共享）"><SpecNumberInput field="maxDischargeCurrent" placeholder="1.5" /></Form.Item>
        <Form.Item name="chargeCutoffVoltage" label="充电截止电压（共享）"><SpecNumberInput field="chargeCutoffVoltage" placeholder="4.2" /></Form.Item>
        <Form.Item name="dischargeCutoffVoltage" label="放电截止电压（共享）"><SpecNumberInput field="dischargeCutoffVoltage" placeholder="2.75" /></Form.Item>
        <Form.Item name="thicknessExpansion" label="厚度膨胀（共享）"><SpecNumberInput field="thicknessExpansion" placeholder="8" /></Form.Item>
        <Form.Item name="chargeTemp" label="充电温度范围（共享）"><SpecRangeInput field="chargeTemp" placeholder="起始" /></Form.Item>
        <Form.Item name="dischargeTemp" label="放电温度范围（共享）"><SpecRangeInput field="dischargeTemp" placeholder="起始" /></Form.Item>
        <Form.Item name="storageTemp" label="储存温度范围（共享）"><SpecRangeInput field="storageTemp" placeholder="起始" /></Form.Item>
      </div>
      <div className="form-section-title">自定义规格（{current.nativeName}）</div>
      <p className="form-hint">按当前内容语言添加系统内置字段之外的参数，例如“防水等级 / IP67”；公开页会同步展示。</p>
      <ObjectList name="customSpecifications" language={language} addLabel="添加自定义规格" fields={[{ name: 'name', label: '规格名称', required: true, placeholder: '例如：防水等级', placeholderEn: 'e.g. Water resistance' }, { name: 'value', label: '规格值', required: true, placeholder: '例如：IP67', placeholderEn: 'e.g. IP67' }]} />
    </> },
    { key: 'materials', label: '材料与环境', children: <>
      <div className="form-section-title form-section-title-icon">
        <span>化学体系</span>
        <Button size="small" icon={<SyncOutlined />} onClick={fillMaterialsFromChemistry}>根据化学体系填充材料</Button>
      </div>
      <div className="form-grid two">
        <Form.Item name="chemistry" label="化学体系（共享）" extra="所有语言共用同一份化学式，不参与翻译；可直接输入，数字自动转下标（LiFePO4 → LiFePO₄），系数与电荷按行业写法保留，也可选内置预设。输入后自动填充下方的有害物质与关键原材料（仅填充空白列表）；手动调整后可点标题右侧按钮按当前化学体系重新生成并覆盖（覆盖前会确认，保存前可在改动确认弹窗逐项恢复）"><PresetChemInput presets={CHEMISTRY_PRESETS} placeholder="例如：LiCoO₂ / C" /></Form.Item>
      </div>
      <div className="form-section-title form-section-title-icon"><span>{company?.hazardExclusionNote === false ? '有害物质' : '有害物质（除镉铅汞外）'}</span><SectionIconPicker value={hazardousIcon} onChange={(icon) => setSectionIcon('hazardousSubstances', icon)} defaultKey="hazard" title="有害物质板块图标" /></div>
      <ObjectList name="hazardousSubstances" language={language} addLabel="添加有害物质" fields={[{ name: 'name', label: '物质名称', required: true, placeholderEn: 'e.g. Lead' }, { name: 'formula', label: '化学式（共享）', shared: true, preset: CHEMICAL_FORMULA_PRESETS, placeholder: '例如 LiPF6 或反应式（数字自动转下标）', placeholderEn: 'e.g. LiPF6 or reaction' }, { name: 'result', label: '检测结果/说明', placeholderEn: 'e.g. Present / Not detected' }]} />
      {company?.hazardExclusionNote === false && <>
        <div className="form-section-title form-section-title-icon"><span>有害物质（除铅镉汞以外）</span><SectionIconPicker value={otherHazardousIcon} onChange={(icon) => setSectionIcon('otherHazardousSubstances', icon)} defaultKey="hazard" title="有害物质（除铅镉汞以外）板块图标" /></div>
        <ObjectList name="otherHazardousSubstances" language={language} addLabel="添加有害物质" fields={[{ name: 'name', label: '物质名称', required: true, placeholderEn: 'e.g. Lead' }, { name: 'formula', label: '化学式（共享）', shared: true, preset: CHEMICAL_FORMULA_PRESETS, placeholder: '例如 LiPF6 或反应式（数字自动转下标）', placeholderEn: 'e.g. LiPF6 or reaction' }, { name: 'result', label: '检测结果/说明', placeholderEn: 'e.g. Present / Not detected' }]} />
      </>}
      <div className="form-section-title form-section-title-icon"><span>关键原材料（含量大于 0.1%）</span><SectionIconPicker value={rawMaterialsIcon} onChange={(icon) => setSectionIcon('rawMaterials', icon)} defaultKey="materials" title="关键原材料板块图标" /></div>
      <ObjectList name="rawMaterials" language={language} addLabel="添加关键原材料" fields={[{ name: 'name', label: '材料名称', required: true, placeholderEn: 'e.g. Lithium' }, { name: 'percentage', label: '质量占比（共享）', percentage: true, shared: true }]} />
      <div className="form-section-title">再生材料含量</div>
      <ObjectList name="recycledContent" language={language} addLabel="添加再生材料" fields={[{ name: 'name', label: '材料名称', required: true, placeholderEn: 'e.g. Recycled aluminum' }, { name: 'percentage', label: '再生含量（共享）', percentage: true, shared: true }]} />
      <div className="form-grid two">
        <Form.Item name={name('extinguishingAgents')} label="适用灭火剂">{tagSelect('输入后回车，例如：水、干砂')}</Form.Item>
        <Form.Item name="carbonFootprintKgCo2e" label="碳足迹（共享）"><InputNumber min={0} addonAfter="kg CO₂e" style={{ width: '100%' }} /></Form.Item>
      </div>
      <div className="form-grid two">
        <Form.Item name="carbonFootprintMethodology" label="碳足迹核算方法学（共享）" extra="电池护照要求声明核算所依据的方法学；选「其他」时请在下方核算说明中注明">
          <Select allowClear placeholder="选择方法学" options={CARBON_METHODOLOGIES.map((item) => ({ value: item.value, label: item.label }))} />
        </Form.Item>
        <Form.Item name="carbonFootprintDeclarationVersion" label="碳足迹声明版本（共享）"><Input maxLength={60} placeholder="例如：v1.2" /></Form.Item>
      </div>
      <Form.Item name="carbonFootprintDeclarationDate" label="碳足迹声明日期（共享）" extra="格式 YYYY-MM-DD"><Input maxLength={10} placeholder="例如：2026-11-01" /></Form.Item>
      <div className="form-section-title">钴锂镍铅再生料比例（共享）</div>
      <p className="muted" style={{ margin: '0 0 12px' }}>欧盟电池法规第 8 条按钴、锂、镍、铅四种金属考核再生料比例，单位为质量百分比（0 至 100）。未申报的金属留空即可。</p>
      <div className="form-grid two">
        {RECYCLED_METALS.map((metal) => (
          <Form.Item key={metal.key} name={['recycledMetals', metal.key]} label={`${metal.label} ${metal.symbol} 再生料比例`}>
            <InputNumber min={0} max={100} precision={2} addonAfter="%" style={{ width: '100%' }} />
          </Form.Item>
        ))}
      </div>
    </> },
    { key: 'compliance', label: '安全与合规', children: <>
      <div className="form-section-title">安全与回收板块</div>
      {companyCompliance && <p className="form-hint compliance-inherit-note">下面五个板块默认使用企业统一配置（在「安全与合规」页面维护，全企业共用、只翻译一次、改一次全部产品生效）；需要产品专属内容时打开该板块的「自定义内容」开关，开启后会先用企业配置的内容填充。</p>}
      <InheritableSection field="safetyWarnings" label="安全警告" companyCompliance={companyCompliance} language={language} onCustomize={onCustomize} onQuickEdit={canEditCompany ? openCompanyEditor : null}><Form.Item name={name('safetyWarnings')} label="安全警告" extra="默认「自由编排」；也可切到「逐项输入」一行一条（可排序、可配警示图标）或「轮播图+文案」"><SectionContentInput structureReadOnly={language !== 'zh'} richPlaceholder="自由编排安全警告，可图文混排" itemPlaceholder="例如：⚠️ 禁止拆解、挤压或短路" /></Form.Item></InheritableSection>
      <InheritableSection field="wasteManagement" label="废旧电池预防与管理" companyCompliance={companyCompliance} language={language} onCustomize={onCustomize} onQuickEdit={canEditCompany ? openCompanyEditor : null}><Form.Item name={name('wasteManagement')} label="废旧电池预防与管理"><SectionContentInput structureReadOnly={language !== 'zh'} richPlaceholder="废物预防、单独收集、返还回收、安全处置等说明" itemPlaceholder="例如：♻️ 通过指定收集点单独回收" /></Form.Item></InheritableSection>
      <InheritableSection field="environmentalImpact" label="有害物质的环境与健康影响" companyCompliance={companyCompliance} language={language} onCustomize={onCustomize} onQuickEdit={canEditCompany ? openCompanyEditor : null}><Form.Item name={name('environmentalImpact')} label="有害物质的环境与健康影响"><SectionContentInput structureReadOnly={language !== 'zh'} richPlaceholder="说明环境影响、健康风险及正确回收的益处" itemPlaceholder="例如：避免投入火中或自然环境" /></Form.Item></InheritableSection>
      <InheritableSection field="carbonFootprintNote" label="碳足迹核算说明" companyCompliance={companyCompliance} language={language} onCustomize={onCustomize} onQuickEdit={canEditCompany ? openCompanyEditor : null}><Form.Item name={name('carbonFootprintNote')} label="碳足迹核算说明" extra="默认「自由编排」富文本；也可切到「逐项输入」一行一条（可配图标）或「轮播图+文案」"><SectionContentInput structureReadOnly={language !== 'zh'} richPlaceholder="生命周期边界、核算规则、第三方核查信息等" itemPlaceholder="例如：核算边界为原材料获取到产品出厂" /></Form.Item></InheritableSection>
      <div className="form-section-title">合规声明板块</div>
      {statementIsPreset && <Alert type="warning" showIcon className="cert-consistency" role="status"
        message="符合性声明当前使用系统预置的企业统一配置，请核对贵司是否真的取得了声明里的认证 / 标准"
        action={statementEditorButton}
        description={<>
          <div>系统预置文案只是写法模板，不代表贵司已取得 CE、RoHS、IEC 62133、UN 38.3 等认证或符合相关标准。没有取得的：在下方「合规认证」里删掉对应项，声明里对应的内容请点「修改企业统一配置」删除或修改。确认后再发布，避免公开页作出不实声明。</div>
          <Link className="cert-consistency-link" to="/compliance#section-complianceStatement" target="_blank" rel="noopener noreferrer">前往完整的安全与合规页面<RightOutlined /></Link>
        </>} />}
      <div className="form-grid two"><Form.Item name="certifications" label="合规认证（共享）"
        validateStatus={certConflictCount ? 'error' : undefined}
        help={certConflictCount ? <span role="alert">与下方「符合性声明」有 {certConflictCount} 处不一致，请调整到两边一致（详见声明下方的红色提示）</span> : undefined}
        extra="只保留贵司实际取得的认证或符合的标准，没有取得的请删掉。点输入框可在下拉里按说明勾选，也可以直接输入其它编号后回车。所有语言共用同一份标准编号，不参与翻译"><CertificationSelect placeholder="点击勾选，或直接输入认证编号" /></Form.Item></div>
      <Form.Item name="docEnabled" label="在线生成 DoC 声明文件" valuePropName="checked" extra="开启后按 EU 2023/1542 附件 IX 格式实时生成符合性声明：产品与企业资料自动填入，法规/标准条款取自企业「DoC 统一配置」，签名从下方选择。公开护照页会出现「查看声明文件」入口，支持多语言与打印。">
        <Switch />
      </Form.Item>
      <InheritableSection field="complianceStatement" label="符合性声明" companyCompliance={companyCompliance} language={language} onCustomize={onCustomize} onQuickEdit={canEditCompany ? openCompanyEditor : null}><Form.Item name={name('complianceStatement')} label="符合性声明" extra="默认「自由编排」；也可切到「逐项输入」一行一条（可配 CE、RoHS 等图标）或「轮播图+文案」"><SectionContentInput structureReadOnly={language !== 'zh'} richPlaceholder="欧盟电池法规及适用协调标准声明" itemPlaceholder="例如：符合 Regulation (EU) 2023/1542" /></Form.Item></InheritableSection>
      {certConflictCount > 0 && <Alert type="error" showIcon className="cert-consistency" role="alert"
        message={`合规认证与符合性声明有 ${certConflictCount} 处不一致，请调整`}
        action={statementEditorButton}
        description={<>
          <ul className="cert-consistency-list">
            {certConflicts.missing.map((name) => <li key={`missing-${name}`}>上方合规认证勾选了「{name}」，但符合性声明里没有对应内容：请在声明里补充「{name}」的说明，或取消勾选。</li>)}
            {certConflicts.unexpected.map((item, index) => <li key={`unexpected-${index}`}>符合性声明里的「{item.labels}」内容（{item.text.length > 40 ? `${item.text.slice(0, 40)}…` : item.text}），上方合规认证没有勾选：请在「合规认证」里勾选，或删除这条声明。</li>)}
          </ul>
          <div>符合性声明当前使用企业统一配置：可以调整上方「合规认证」的勾选，或点「修改企业统一配置」直接修改声明。</div>
        </>} />}
      <Modal title={`快捷修改企业统一配置的「${COMPLIANCE_FIELD_LABELS[companyEditorField] || ''}」`} open={Boolean(companyEditorField)} onCancel={() => setCompanyEditorField(null)} width={760} destroyOnHidden
        footer={[
          <Link key="page" className="cert-consistency-link" style={{ marginRight: 'auto' }} to={`/compliance#section-${companyEditorField || ''}`} target="_blank" rel="noopener noreferrer">打开完整的安全与合规页面<RightOutlined /></Link>,
          <Button key="cancel" onClick={() => setCompanyEditorField(null)}>取消</Button>,
          <Button key="save" type="primary" loading={companyEditorSaving} onClick={() => void saveCompanySection()}>保存</Button>,
        ]}>
        <p className="form-hint">这里修改的是企业统一配置，全企业所有引用它的产品会同步生效；保存后其它语言在后台自动重新翻译。</p>
        <div className="form-section-title">{COMPLIANCE_FIELD_LABELS[companyEditorField] || ''}</div>
        <SectionContentInput value={companyDraft} onChange={setCompanyDraft} {...COMPANY_SECTION_PLACEHOLDERS[companyEditorField]} />
      </Modal>
      <DocSignaturePicker productId={productId} savedSignatureId={savedDocSignatureId} />
      <Form.Item name="notes" label="内部备注（共享，不在公开页展示）"><Input.TextArea rows={3} /></Form.Item>
    </> },
  ];
  if (attachmentsTab) items.push({ key: 'attachments', label: '检测报告与合规附件', children: attachmentsTab });
  return <>
    <div className="template-picker product-language-picker">
      <div className="language-picker-main"><span className="picker-label">内容语言</span><SelectMenu value={language} onChange={setLanguage} searchable style={{ width: 260 }} options={LANGUAGE_OPTIONS.map((item) => ({ value: item.code, label: `${item.nativeName} · ${item.label}` }))} />{autoTranslateReady && <AutoTranslateSync ready productId={productId} saveSignal={translationSaveSignal} attachments={attachments} onAttachmentsTranslated={onAttachmentsTranslated} onSynced={onTranslationsSynced} />}</div>
      <p className="picker-note">切换语言不会清空已填写内容；未翻译字段在公开页优先回退为英文，英文也缺失时才显示中文。<b>「共享」</b>表示该字段全企业通用，所有语言版本共用同一份数据，无需按语言分别填写。</p>
    </div>
    <Form.Item name="sectionIcons" hidden><SectionIconsHolder /></Form.Item>
    <Form.Item name="images" hidden><SectionIconsHolder /></Form.Item>
    {/* 引用企业「安全与合规」统一配置的板块（数组），见 InheritableSection */}
    <Form.Item name="inheritedFields" hidden><SectionIconsHolder /></Form.Item>
    <Tabs activeKey={items.some((item) => item.key === activeTab) ? activeTab : 'identity'} onChange={setActiveTab} items={items} className="product-form-tabs" />
  </>;
}
