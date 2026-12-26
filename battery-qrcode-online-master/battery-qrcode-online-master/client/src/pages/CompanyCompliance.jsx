import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Alert, Button, Card, Form, Modal, Progress, Space, Spin, Tag, Tooltip, message } from 'antd';
import { SaveOutlined, TranslationOutlined } from '@ant-design/icons';
import api from '../api';
import SelectMenu from '../components/SelectMenu';
import SectionContentInput from '../components/SectionContentInput';
import { isPresetComplianceStatement } from '../components/compliancePreset';
import { can, useApp } from '../store';
import { LANGUAGE_OPTIONS } from '../../../shared/languages.js';
import { AUTO_TRANSLATE_TARGETS } from '../../../shared/autoTranslate.js';
import { COMPLIANCE_FIELD_LABELS, COMPLIANCE_FIELDS } from '../../../shared/companyCompliance.js';

/** 各板块输入框的提示文案（与产品表单一致） */
const SECTION_INPUTS = {
  safetyWarnings: { extra: '可用「自由编排」「逐项输入」或「轮播图+文案」', richPlaceholder: '自由编排安全警告，可图文混排', itemPlaceholder: '例如：⚠️ 禁止拆解、挤压或短路' },
  wasteManagement: { richPlaceholder: '废物预防、单独收集、返还回收、安全处置等说明', itemPlaceholder: '例如：♻️ 通过指定收集点单独回收' },
  environmentalImpact: { richPlaceholder: '说明环境影响、健康风险及正确回收的益处', itemPlaceholder: '例如：避免投入火中或自然环境' },
  carbonFootprintNote: { extra: '默认「自由编排」富文本；也可切到「逐项输入」或「轮播图+文案」', richPlaceholder: '生命周期边界、核算规则、第三方核查信息等', itemPlaceholder: '例如：核算边界为原材料获取到产品出厂' },
  complianceStatement: { extra: '可用「自由编排」「逐项输入」或「轮播图+文案」', richPlaceholder: '欧盟电池法规及适用协调标准声明', itemPlaceholder: '例如：符合 Regulation (EU) 2023/1542' },
};

/** 后台翻译进行中时的轮询间隔（毫秒）。 */
const POLL_INTERVAL_MS = 3000;

const stableStringify = (value) => {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value === undefined ? null : value);
};

const languageLabels = Object.fromEntries(LANGUAGE_OPTIONS.map((item) => [item.code, item.label]));

/** 翻译进度展示：与产品列表「语言翻译」列同一套状态字段与判断逻辑。 */
function TranslationStatus({ compliance, busy, translating, onTranslate }) {
  const status = compliance?.translationStatus || 'idle';
  const done = Number(compliance?.translationDone || 0);
  const total = Number(compliance?.translationTotal || 0);
  const percent = total ? Math.min(100, Math.round(done / total * 100)) : 0;
  const codes = Array.isArray(compliance?.translatedLanguages) ? compliance.translatedLanguages : [];
  const names = codes.map((code) => languageLabels[code] || code.toUpperCase());
  const otherCount = codes.filter((code) => code !== 'en').length;
  const missingCount = Math.max(0, AUTO_TRANSLATE_TARGETS.length - codes.length);
  // 「翻译全部语言」实际会补译的语言数：语言齐全但每种语言只有几个字段时也算未译完
  const fillCount = Number(compliance?.incompleteLanguages ?? (AUTO_TRANSLATE_TARGETS.length - 1 - otherCount)) || 0;
  const incomplete = Boolean(compliance?.translationError || compliance?.untranslatedSections) || fillCount > 0;
  const hasContent = Boolean(compliance?.translatableContent);
  const button = <Tooltip title={!hasContent ? '暂无可翻译的中文内容'
    : missingCount ? `按当前中文内容翻译尚未翻译的 ${missingCount} 种语言，已有译文的语言不会重翻`
      : fillCount ? `有 ${fillCount} 种语言存在未译出的字段，将按当前中文内容补译，已有译文不会重翻`
        : '各语言译文已齐全，无需补译'}>
    <Button icon={<TranslationOutlined />} loading={translating} disabled={busy || translating || !hasContent} onClick={onTranslate}>翻译全部语言</Button>
  </Tooltip>;
  if (busy) {
    return <>
      <div style={{ width: 150 }}><Progress percent={percent} size="small" status={status === 'running' ? 'active' : 'normal'} /><span className="muted">{status === 'pending' ? '等待翻译' : '后台翻译'} {done}/{total}</span></div>
      {button}
    </>;
  }
  const label = status === 'failed' ? <Tag color="red">翻译失败</Tag>
    : otherCount > 0 ? <Tag color={incomplete ? 'orange' : 'green'}>{incomplete ? '部分未译出' : `已翻译 ${codes.length} 种语言`}</Tag>
      : codes.includes('en') ? <Tag color={incomplete ? 'orange' : 'green'}>{incomplete ? '英文部分未译出' : '英文已就绪'}</Tag>
        : null;
  const languageTip = <div style={{ maxWidth: 320, whiteSpace: 'normal', lineHeight: 1.7 }}>
    <div><b>已翻译语言（{names.length}）</b></div>
    <div>{names.length ? names.join('、') : '暂无已翻译语言'}</div>
    {!otherCount && <div style={{ marginTop: 4 }}>保存时自动翻译英文与已有语言；其余语言点「翻译全部语言」补齐。</div>}
    {compliance?.translationError && <div style={{ marginTop: 4 }}>翻译提示：{compliance.translationError}</div>}
  </div>;
  return <>
    {label && <Tooltip title={languageTip}>{label}</Tooltip>}
    {button}
  </>;
}

/**
 * 企业级「安全与合规」统一配置。
 * 全企业共用一份内容、只翻译一次；产品默认引用这份配置，需要产品专属内容时再到产品表单里「单独配置」。
 */
export default function CompanyCompliance() {
  const { company } = useApp();
  // 查看与保存都需要「编辑信息」权限（接口同样限制）
  const canEdit = can(company, 'edit');
  const [form] = Form.useForm();
  const [language, setLanguage] = useState('zh');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [compliance, setCompliance] = useState(null);
  // 已加载到表单的内容签名：用来判断表单是否有未保存的修改
  const syncedRef = useRef('');
  const dirty = () => stableStringify(form.getFieldsValue(true)) !== syncedRef.current;

  const apply = useCallback((data) => {
    setCompliance(data);
    const values = { ...data.fields, translations: data.translations || {} };
    form.resetFields();
    form.setFieldsValue(values);
    syncedRef.current = stableStringify(values);
  }, [form]);

  const load = useCallback(async () => {
    if (!company?.id || !canEdit) return null;
    const data = await api.get(`/companies/${company.id}/compliance`, { silent: true });
    apply(data);
    return data;
  }, [company?.id, apply, canEdit]);

  useEffect(() => {
    form.resetFields();
    syncedRef.current = '';
    setCompliance(null);
    if (!company?.id || !canEdit) return undefined;
    setLoading(true);
    load().catch(() => { /* 请求失败已由接口封装提示 */ }).finally(() => setLoading(false));
    return undefined;
  }, [company?.id, load, form, canEdit]);

  // 后台翻译进行中：轮询进度；完成后把新译文写回表单（表单有未保存的修改时只更新状态，不覆盖输入）
  useEffect(() => {
    if (!company?.id || !['pending', 'running'].includes(compliance?.translationStatus)) return undefined;
    const timer = setInterval(async () => {
      try {
        const data = await api.get(`/companies/${company.id}/compliance`, { silent: true });
        if (dirty()) setCompliance((current) => ({ ...current, translationStatus: data.translationStatus, translationDone: data.translationDone, translationTotal: data.translationTotal, translationError: data.translationError, translatedLanguages: data.translatedLanguages, untranslatedSections: data.untranslatedSections, translatableContent: data.translatableContent }));
        else {
          apply(data);
          if (data.translationStatus === 'done') message.success('翻译完成，全部产品的公开页已更新');
        }
      } catch { /* 下一轮重试 */ }
    }, POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [company?.id, compliance?.translationStatus, apply]);

  const save = async () => {
    const values = form.getFieldsValue(true);
    setSaving(true);
    try {
      const data = await api.put(`/companies/${company.id}/compliance`, {
        ...Object.fromEntries(COMPLIANCE_FIELDS.map((field) => [field, values[field]])),
        translations: values.translations || {},
        lockVersion: compliance?.lockVersion,
      }, { silent: true });
      apply(data);
      message.success(data.message || '已保存');
    } catch (error) {
      if (error?.response?.status === 409) {
        Modal.confirm({
          title: '该配置已被他人更新',
          content: '需要重新加载最新内容后才能保存，你当前未保存的修改会丢失。',
          okText: '重新加载',
          cancelText: '取消',
          onOk: () => load(),
        });
        return;
      }
      message.error(error?.friendlyMessage || '保存失败，请重试');
    } finally {
      setSaving(false);
    }
  };

  const translateAll = async () => {
    if (dirty()) {
      message.warning('请先保存修改，再翻译全部语言');
      return;
    }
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

  const busy = saving || ['pending', 'running'].includes(compliance?.translationStatus);
  // 声明仍是系统预置文案时，提醒企业核对是否真的取得了声明里的认证 / 标准（与产品表单同一判断）
  const statementIsPreset = isPresetComplianceStatement(compliance);

  // 带 #板块名 打开本页时（如产品表单的预置声明提醒），滚动到对应板块并短暂高亮
  const location = useLocation();
  useEffect(() => {
    const field = String(location.hash || '').replace(/^#section-/, '');
    if (!COMPLIANCE_FIELDS.includes(field)) return;
    const target = document.getElementById(`section-${field}`);
    if (!target) return;
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    target.classList.remove('is-anchored');
    void target.offsetWidth;
    target.classList.add('is-anchored');
  }, [location.hash, loading]);

  // 查看与保存都需要「编辑信息」权限（接口同样限制）
  if (!can(company, 'edit')) return <div className="page-container company-compliance-page">
    <div className="page-heading">
      <div>
        <span className="eyebrow">SAFETY &amp; COMPLIANCE</span>
        <h1>安全与合规</h1>
      </div>
    </div>
    <Alert type="info" showIcon message="当前账号没有「编辑信息」权限"
      description="安全与合规的企业配置需要「编辑信息」权限才能查看和修改，请企业管理员在「成员与企业 → 成员与权限」里开通。" />
  </div>;

  return (
    <div className="page-container company-compliance-page">
      <div className="page-heading">
        <div>
          <span className="eyebrow">SAFETY &amp; COMPLIANCE</span>
          <h1>安全与合规</h1>
          <p>全企业共用一份内容，产品默认引用；改一次，全部产品的公开页立即生效，并且只翻译一次。</p>
        </div>
        <Space>
          <TranslationStatus compliance={compliance} busy={busy} translating={translating} onTranslate={translateAll} />
          <Button type="primary" icon={<SaveOutlined />} loading={saving} disabled={compliance && ['pending', 'running'].includes(compliance.translationStatus)} onClick={save}>保存</Button>
        </Space>
      </div>
      <Spin spinning={loading}>
        <Card>
          <div className="template-picker product-language-picker">
            <div className="language-picker-main">
              <span className="picker-label">内容语言</span>
              <SelectMenu value={language} onChange={setLanguage} searchable style={{ width: 260 }} options={LANGUAGE_OPTIONS.map((item) => ({ value: item.code, label: `${item.nativeName} · ${item.label}` }))} />
            </div>
            <p className="picker-note">中文内容维护好后点「保存」：改动过的板块自动翻译英文和已翻译的语言。需要全部 24 种语言时点「翻译全部语言」（只补未译内容）。个别产品需要专属内容时，在产品表单的「安全与合规」页签打开该板块的「自定义内容」开关，开启后会先用这里的内容填充。</p>
          </div>
          <Form form={form} layout="vertical">
            {COMPLIANCE_FIELDS.map((field) => (
              <div key={field} id={`section-${field}`} className="compliance-field-anchor">
                {field === 'complianceStatement' && statementIsPreset && <Alert type="warning" showIcon className="cert-consistency" role="status"
                  message="符合性声明当前是系统预置文案，请核对贵司是否真的取得了声明里的认证 / 标准"
                  description="系统预置文案只是写法模板，不代表贵司已取得 CE、RoHS、IEC 62133、UN 38.3 等认证或符合相关标准。没有取得的，请直接删除下方声明里对应的内容；各产品表单里「合规认证」的勾选也请同步核对。保存后全企业产品的公开页同步生效。" />}
                <Form.Item name={language === 'zh' ? [field] : ['translations', language, field]} label={COMPLIANCE_FIELD_LABELS[field]} extra={SECTION_INPUTS[field]?.extra}>
                  <SectionContentInput structureReadOnly={language !== 'zh'} richPlaceholder={SECTION_INPUTS[field]?.richPlaceholder} itemPlaceholder={SECTION_INPUTS[field]?.itemPlaceholder} />
                </Form.Item>
              </div>
            ))}
          </Form>
        </Card>
      </Spin>
    </div>
  );
}
