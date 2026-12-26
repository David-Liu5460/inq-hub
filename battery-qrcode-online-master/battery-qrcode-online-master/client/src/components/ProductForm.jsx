import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Drawer, Form, Modal, Space, Spin, Switch, Tag, message } from 'antd';
import SelectMenu from './SelectMenu';
import { EyeOutlined, HistoryOutlined, SaveOutlined, UndoOutlined } from '@ant-design/icons';
import api, { reportClientEvent } from '../api';
import LivePreviewPane from './LivePreviewPane';
import { CATEGORY_OPTIONS, DEFAULT_BRAND_MODE, MAX_REPORT_ATTACHMENTS, PRODUCT_FIELD_LABELS } from '../../../shared/productOptions.js';
import ProductFields from './ProductFields';
import AttachmentManager from './AttachmentManager';
import ProductPreviewModal from './ProductPreviewModal';
import { diffTranslatableSource, hasTranslatableContent, pickProductTranslatableSource } from '../../../shared/autoTranslate.js';
import { applyCompanyCompliance, COMPLIANCE_FIELDS, defaultInheritedFields } from '../../../shared/companyCompliance.js';
import { sectionFieldSet, sectionHasContent } from '../../../shared/sectionContent.js';
import { DEMO_TEMPLATE_NAME } from '../../../shared/demoSeed.js';
import { diffProductValues } from '../../../shared/productDiff.js';
import { useApp } from '../store';

const listItems = (texts) => texts.map((text) => ({ icon: null, text }));
const listSection = (texts) => ({ mode: 'list', items: listItems(texts) });

/** 新建产品时记住「上次选的模板」：下次新建自动按它预填；按企业区分，只存在当前浏览器。 */
const DEFAULT_TEMPLATE_KEY = 'bp_product_default_template';
const readDefaultTemplateId = (companyId) => {
  try {
    const saved = JSON.parse(localStorage.getItem(DEFAULT_TEMPLATE_KEY) || 'null');
    // templateId 为 0 表示用户明确清空了模板：以后新建都从空白开始
    return saved && saved.companyId === companyId && Number.isInteger(saved.templateId) ? saved.templateId : null;
  } catch { return null; }
};
const rememberDefaultTemplateId = (companyId, templateId) => {
  try { localStorage.setItem(DEFAULT_TEMPLATE_KEY, JSON.stringify({ companyId, templateId: templateId || 0 })); } catch { /* 存储不可用时忽略 */ }
};

/**
 * 新建产品自动预填的模板：优先上次在这个企业选过的模板（含用户自己建的），
 * 其次是系统预置的示例模板（每家企业初始化时都会带一份）；都没有就不预填。
 */
const pickPresetTemplate = (list, companyId) => {
  const preferred = readDefaultTemplateId(companyId);
  if (preferred === 0) return null;
  if (preferred && list.some((item) => item.id === preferred)) return list.find((item) => item.id === preferred);
  return list.find((item) => item.name === DEMO_TEMPLATE_NAME) || null;
};

// 法规信息版本默认值：共享字段，所有语言共用同一版本号
const DEFAULT_VERSION = '(EU) 2023/1542';

/** 稳定的规范化序列化（键序无关），用于判断表单内容是否真的发生变化。 */
const stableStringify = (value) => {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value === undefined ? null : value);
};

const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/**
 * 字段级三方合并：本地没改的取远端、远端没改的取本地、双方都改以本地为准（用户正在编辑的内容优先）。
 * 这样他人同时编辑同一产品时，两边的改动都能保留，不再出现「本地草稿 vs 服务器」互相覆盖。
 */
const mergeValue = (base, local, remote) => {
  if (isPlainObject(base) && isPlainObject(local) && isPlainObject(remote)) {
    const merged = { ...remote };
    const keys = new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)]);
    for (const key of keys) merged[key] = mergeValue(base[key], local[key], remote[key]);
    return merged;
  }
  const localChanged = stableStringify(local) !== stableStringify(base);
  const remoteChanged = stableStringify(remote) !== stableStringify(base);
  if (!localChanged) return remote;
  if (!remoteChanged) return local;
  return local;
};

/** 顶层三方合并：忽略版本号与审计字段。 */
const mergeThreeWay = (baseline, local, remote) => {
  const merged = {};
  const keys = new Set([...Object.keys(baseline || {}), ...Object.keys(local || {}), ...Object.keys(remote || {})]);
  for (const key of keys) {
    if (key === 'lockVersion' || key === 'updatedAt' || key === 'updatedBy' || key === 'createdAt' || key === 'createdBy') continue;
    merged[key] = mergeValue(baseline?.[key], local?.[key], remote?.[key]);
  }
  return merged;
};

/** 编辑器与服务器译文比对间隔：后台翻译（列表主动翻译 / 首次发布 / 保存后补英文）完成后再同步到预览。 */
const SERVER_TRANSLATIONS_INTERVAL = 15000;

/** 右侧实时预览的开关记忆键；预览栏需要占一栏宽度，屏幕太窄时不显示。 */
const LIVE_PREVIEW_KEY = 'bp_product_live_preview';
const LIVE_PREVIEW_QUERY = '(min-width: 1280px)';
const LIVE_PREVIEW_INTERVAL = 500;

const readLivePreviewPreference = () => {
  try { return localStorage.getItem(LIVE_PREVIEW_KEY) !== '0'; } catch { return true; }
};

/** 窗口是否足够宽（左侧表单 + 右侧预览栏）。 */
function useWideEnough(query) {
  const [matched, setMatched] = useState(() => typeof window === 'undefined' || !window.matchMedia || window.matchMedia(query).matches);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const media = window.matchMedia(query);
    const onChange = (event) => setMatched(event.matches);
    setMatched(media.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [query]);
  return matched;
}

/**
 * 合并服务端完整多语言数据与表单当前值。
 * 表单只渲染当前语言与当前页签的字段，其余语言/字段不在表单 store 中；
 * 直接提交会把它们丢掉，因此这里以服务端完整数据为底，用表单值覆盖。
 */
const mergeFullTranslations = (full, current) => {
  const result = {};
  for (const [lang, fields] of Object.entries(full || {})) {
    if (!fields || typeof fields !== 'object' || Array.isArray(fields)) continue;
    result[lang] = { ...fields };
  }
  for (const [lang, fields] of Object.entries(current || {})) {
    if (!fields || typeof fields !== 'object' || Array.isArray(fields)) continue;
    result[lang] = { ...(result[lang] || {}), ...fields };
  }
  return result;
};

/** 译文里有内容的「语言 × 字段」数量：用来判断服务器新译文是不是后台补出来的内容。 */
const countTranslationEntries = (translations) => Object.values(translations || {})
  .reduce((sum, fields) => sum + Object.entries(fields || {})
    .filter(([key, value]) => (sectionFieldSet.has(key) ? sectionHasContent(value) : hasTranslatableContent(value))).length, 0);

/** 表单里是否还有未上传完成的 base64 图片（粘贴图片上传未完成时会被服务端丢弃） */
const hasPendingInlineImage = (value) => {
  if (typeof value === 'string') return value.includes('data:image/');
  if (Array.isArray(value)) return value.some(hasPendingInlineImage);
  if (value && typeof value === 'object') return Object.values(value).some(hasPendingInlineImage);
  return false;
};

const DATA_IMAGE_PATTERN = /data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+/g;

/** 收集表单值里所有 base64 图片（历史草稿或旧数据里遗留的粘贴图） */
const collectInlineImages = (value, path = [], found = []) => {
  if (typeof value === 'string') {
    const matches = value.match(DATA_IMAGE_PATTERN);
    if (matches) matches.forEach((src) => found.push({ path, src }));
    return found;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => collectInlineImages(item, path.concat(index), found));
    return found;
  }
  if (value && typeof value === 'object') {
    Object.entries(value).forEach(([key, item]) => collectInlineImages(item, path.concat(key), found));
  }
  return found;
};

const defaults = {
  category: CATEGORY_OPTIONS[0].value, chemistry: 'Li-ion', version: DEFAULT_VERSION,
  internalName: '主产品', customerName: '', translations: {},
  // 合规认证不预填：系统不知道企业实际取得了哪些认证，默认带入会让公开页显示不实的认证信息
  extinguishingAgents: ['水', '干砂'], certifications: [],
  hazardousSubstances: [{ name: '六氟磷酸锂', formula: 'LiPF₆', result: '含有' }],
  otherHazardousSubstances: [],
  rawMaterials: [], recycledContent: [],
  safetyWarnings: listSection([
    '远离高温、火源与阳光直射。',
    '不得拆卸、挤压、刺穿、短路或焚烧电池。',
    '如电池鼓胀、漏液、损坏或异常发热，请立即停止使用。',
  ]),
  wasteManagement: listSection([
    '不得将废旧电池与生活垃圾混合处置。',
    '请按照当地法规，通过指定收集点或授权回收设施单独回收。',
    '长期存放时保持约 50% 电量，置于阴凉干燥处。',
    '处置前使用绝缘胶带覆盖裸露端子，避免短路、挤压、刺穿和高温。',
  ]),
  environmentalImpact: listSection([
    '电池中的化学物质在不当处理时可能对人体健康与环境造成风险。',
    '正确收集和回收有助于防止环境污染、降低安全风险，并回收有价值的材料。',
  ]),
  complianceStatement: listSection([
    '特此声明，本产品符合欧盟电池法规 Regulation (EU) 2023/1542 及其他适用法规与协调标准的要求。',
  ]),
  // 在线 DoC 默认关闭，由产品在「安全与合规」页签的符合性声明区块开启
  docEnabled: false,
  docSignatureId: null,
  // 企业上传电子章后声明文件默认盖章，产品可以单独关闭
  docStampEnabled: true,
  // 公开档案「信息总览」默认不展示标签，在「识别与制造」页签里打开开关并选择版式
  labelTemplateId: null,
  // 新建产品默认全部引用企业「安全与合规」统一配置；需要产品专属内容时在表单里点「单独配置」
  inheritedFields: defaultInheritedFields(),
  // 新建产品默认沿用企业品牌；下游客户要露出自己品牌时改为自定义或不显示
  brandMode: DEFAULT_BRAND_MODE,
};

/** 多语言字段按语言深合并：保留各语言已有内容，缺失的语言补空对象。 */
const mergeTranslations = (base, incoming) => {
  const result = { ...base };
  for (const [lang, fields] of Object.entries(incoming || {})) {
    if (!fields || typeof fields !== 'object' || Array.isArray(fields)) continue;
    result[lang] = { ...(base[lang] || {}), ...fields };
  }
  return result;
};

/** 表单初始值：叠加默认值，多语言字段深合并（避免整块 translations 覆盖默认值）。 */
const withDefaults = (values) => ({
  ...defaults,
  ...(values || {}),
  // 服务端为 NULL 时沿用主产品默认命名，避免编辑一次又变回空值
  internalName: values?.internalName || defaults.internalName,
  customerName: values?.customerName || '',
  // 旧模板会把该字段存成 null，不能覆盖表单默认值
  docEnabled: values?.docEnabled == null ? defaults.docEnabled : Boolean(values.docEnabled),
  docSignatureId: Number(values?.docSignatureId) > 0 ? Number(values.docSignatureId) : null,
  docStampEnabled: values?.docStampEnabled == null ? defaults.docStampEnabled : Boolean(values.docStampEnabled),
  // 信息总览展示的标签版式：不展示为 null
  labelTemplateId: Number(values?.labelTemplateId) > 0 ? Number(values.labelTemplateId) : null,
  translations: mergeTranslations(defaults.translations, values?.translations),
});

export default function ProductForm({ open, productId, onClose, onSaved, initialTab, highlightAttachmentId }) {
  const [form] = Form.useForm();
  const { company, setFocusLayout } = useApp();
  // 产品编辑是整页抽屉：打开时让后台布局收起主菜单，把宽度让给编辑区；关闭时恢复
  useEffect(() => {
    setFocusLayout(Boolean(open));
    return () => setFocusLayout(false);
  }, [open, setFocusLayout]);
  // 企业「安全与合规」统一配置：产品默认引用，表单里可逐个板块改为单独配置
  const [compliance, setCompliance] = useState(null);
  const [previewData, setPreviewData] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  // 右侧实时预览：企业公开资料 / 附件 / 二维码维度取自服务端（与「预览发布效果」同一接口），产品内容用表单值覆盖
  const [livePreviewPreferred, setLivePreviewPreferred] = useState(readLivePreviewPreference);
  const wideEnough = useWideEnough(LIVE_PREVIEW_QUERY);
  const livePreviewOn = livePreviewPreferred && wideEnough;
  const [previewBase, setPreviewBase] = useState(null);
  const [livePreviewData, setLivePreviewData] = useState(null);
  const [previewLang, setPreviewLang] = useState('zh');
  const [templates, setTemplates] = useState([]);
  const [product, setProduct] = useState(null);
  const [attachments, setAttachments] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [templateId, setTemplateId] = useState();
  // 保存状态：idle 空闲 / saving 保存中 / saved 已保存 / error 保存失败 / pending 等待图片上传完成
  const [syncState, setSyncState] = useState({ status: 'idle', at: 0, message: '' });
  // 只有点击「保存产品」才发出翻译信号；编辑过程中的内容变化不触发翻译
  const [translationSaveSignal, setTranslationSaveSignal] = useState({ id: 0, fields: {}, changed: [] });
  const [revisionsOpen, setRevisionsOpen] = useState(false);
  const [revisionItems, setRevisionItems] = useState([]);
  const [revisionLoading, setRevisionLoading] = useState(false);
  const [revisionMax, setRevisionMax] = useState(20);
  const baseVersion = useRef(null);
  const attachmentRef = useRef(null);
  // 服务端返回的完整多语言数据（表单只渲染当前语言，需以此为底避免丢字段）
  const fullTranslationsRef = useRef({});
  // 上一次与服务器同步成功的表单内容，作为三方合并的基线
  const baselineRef = useRef(null);
  // 上次发起翻译时的中文内容：手动保存只翻译真正改过的字段，没改的不重复调用翻译
  const translatedSourceRef = useRef(null);
  const baselineReadyRef = useRef(false);
  const savingRef = useRef(false);
  // 后台翻译同步：列表「主动翻译」、首次发布的自动翻译、保存后的英文补齐都在服务器后台运行，
  // 本编辑器打开期间收不到结果。serverTranslationsKeyRef 记下「上次确认过的服务器译文」，定期比对
  const serverTranslationsKeyRef = useRef('');
  const syncingTranslationsRef = useRef(false);
  const staleTranslationPollsRef = useRef(0);
  const updatedTranslationNoticeRef = useRef('');
  // 预览区的翻译 / 发布状态提示：{ text, warn }
  const [previewNotice, setPreviewNotice] = useState(null);
  // 未保存修改确认弹窗：{ mode: 'close' | 'save', diff } 或 null
  const [unsavedConfirm, setUnsavedConfirm] = useState(null);
  // 基线快照（含合并后的完整译文与附件）：与当前表单比对得出未保存修改的 diff
  const diffBaselineRef = useRef(null);
  const attachmentsRef = useRef([]);

  /** 记录已与服务器同步的内容，作为三方合并的基线。 */
  const markSynced = useCallback((values) => {
    baselineRef.current = values;
  }, []);

  // 同步附件 ref，供基线快照 / diff 比对读取最新附件列表
  useEffect(() => { attachmentsRef.current = attachments; }, [attachments]);

  /** 抓取当前表单 + 附件的完整快照（含服务端完整译文），作为「未保存修改」比对基线。 */
  const captureBaseline = useCallback((attachmentsSnapshot) => {
    const raw = form.getFieldsValue(true);
    const snapshot = withDefaults({ ...raw, translations: mergeFullTranslations(fullTranslationsRef.current, raw.translations), attachments: attachmentsSnapshot || attachmentsRef.current || [] });
    diffBaselineRef.current = snapshot;
    return snapshot;
  }, [form]);

  /** 当前表单 + 附件与基线之间的差异列表；基线未就绪时视为无修改（避免加载/预填期误拦截）。 */
  const getUnsavedDiff = useCallback(() => {
    if (!diffBaselineRef.current || !open) return [];
    const raw = form.getFieldsValue(true);
    const current = withDefaults({ ...raw, translations: mergeFullTranslations(fullTranslationsRef.current, raw.translations), attachments: attachmentsRef.current || [] });
    return diffProductValues(diffBaselineRef.current, current);
  }, [form, open]);

  /** 附件即时落库后的轻量刷新：只更新附件列表，不重置表单内容与 diff 基线（避免冲掉未保存的表单改动）。 */
  const refreshAttachments = useCallback(async () => {
    if (!productId) return;
    try {
      const data = await api.get(`/products/${productId}`, { silent: true });
      const next = data.attachments || [];
      attachmentsRef.current = next;
      setAttachments(next);
      setProduct((current) => (current ? { ...current, ...data } : data));
    } catch { /* 保持现有附件列表 */ }
  }, [productId]);

  const [restoringField, setRestoringField] = useState(null);

  /** 把附件列表反向还原到基线：附件即时落库，需调用服务端接口撤销新增/删除/信息变更。 */
  const restoreAttachmentsToBaseline = useCallback(async () => {
    const base = diffBaselineRef.current?.attachments || [];
    const cur = attachmentsRef.current || [];
    if (!productId) {
      attachmentsRef.current = [...base];
      setAttachments([...base]);
      return;
    }
    const keyOf = (a) => (Number(a?.id) > 0 ? `id:${a.id}` : `tmp:${stableStringify(a)}`);
    const bMap = new Map(base.map((a) => [keyOf(a), a]));
    const cMap = new Map(cur.map((a) => [keyOf(a), a]));
    const fields = ['displayName', 'displayNameEn', 'reportType', 'standardType', 'reportNo', 'validUntil', 'downloadable', 'shareEnabled'];
    for (const [k, a] of cMap) if (!bMap.has(k) && Number(a?.id) > 0) await api.delete(`/products/${productId}/attachments/${a.id}`);
    for (const [k, b] of bMap) if (!cMap.has(k) && Number(b?.id) > 0) await api.post(`/products/${productId}/attachments/${b.id}/restore`);
    for (const [k, b] of bMap) {
      const c = cMap.get(k);
      if (!c) continue;
      const patch = {};
      for (const f of fields) if (stableStringify(b[f]) !== stableStringify(c[f])) patch[f] = b[f];
      const shareChanged = Object.prototype.hasOwnProperty.call(patch, 'shareEnabled');
      delete patch.shareEnabled;
      if (Object.keys(patch).length) await api.put(`/products/${productId}/attachments/${b.id}`, patch);
      if (shareChanged) await api.put(`/products/${productId}/attachments/${b.id}/share`, { enabled: Boolean(b.shareEnabled || b.sharePath) });
    }
    await refreshAttachments();
  }, [productId, refreshAttachments]);

  /** 恢复单个 diff 项到改前（基线）值，并刷新确认弹窗里的剩余改动列表。 */
  const restoreDiffItem = async (item) => {
    if (restoringField) return;
    setRestoringField(item.field);
    reportClientEvent('client.diff_restore', '恢复单项改动', {
      mode: unsavedConfirm?.mode || '',
      field: item.field,
      label: item.label,
    });
    try {
      const base = diffBaselineRef.current;
      if (item.field === 'attachments') {
        await restoreAttachmentsToBaseline();
      } else {
        form.setFieldValue(item.field, base?.[item.field]);
      }
      const next = getUnsavedDiff();
      if (!next.length) {
        setUnsavedConfirm(null);
        message.success('所有改动已恢复');
      } else {
        setUnsavedConfirm((prev) => (prev ? { ...prev, diff: next } : null));
      }
    } catch (error) {
      message.error(error?.friendlyMessage || '恢复失败，请重试');
    } finally {
      setRestoringField(null);
    }
  };

  const loadProduct = useCallback(async () => {
    if (!productId) return;
    setLoading(true);
    try {
      const data = await api.get(`/products/${productId}`);
      setProduct(data); setAttachments(data.attachments || []); attachmentsRef.current = data.attachments || []; form.setFieldsValue(withDefaults(data));
      // 记录打开时的乐观锁版本号，保存时带回用于冲突检测
      baseVersion.current = Number(data.lockVersion || 1);
      // 以服务器内容作为三方合并与译文同步的基线
      fullTranslationsRef.current = data.translations || {};
      serverTranslationsKeyRef.current = stableStringify(data.translations || {});
      staleTranslationPollsRef.current = 0;
      baselineReadyRef.current = true;
      const raw = form.getFieldsValue(true);
      // 翻译基线优先用服务端记录的「译文对应的中文源」：复制产品带来的旧译文、
      // 上次保存时未完成翻译的改动，都能在下次保存时被对比出来并重翻；
      // 没有基线记录（旧数据 / 未翻译过的新品）时退回旧行为：打开时的内容视为已翻译
      translatedSourceRef.current = (data.translatedSource && typeof data.translatedSource === 'object' && !Array.isArray(data.translatedSource))
        ? data.translatedSource
        : pickProductTranslatableSource(raw);
      markSynced({ ...raw, translations: mergeFullTranslations(fullTranslationsRef.current, raw.translations) });
      captureBaseline();
      return data;
    } finally { setLoading(false); }
  }, [productId, form, captureBaseline]);

  /**
   * 把模板内容填进表单。
   * @param options.auto 新建产品时自动预填：只填模板里有的内容，并提示用户核对
   */
  const applyTemplate = async (templateId, { auto } = {}) => {
    if (!templateId) return;
    const data = await api.get(`/templates/${templateId}`);
    const { inheritedFields, ...payload } = data.payload || {};
    // 模板没写引用方式时保持表单默认（使用企业统一配置），不要被 null 覆盖成「本产品自定义」
    let patch = Array.isArray(inheritedFields) ? { ...payload, inheritedFields } : payload;
    if (auto) {
      // 自动预填只填模板里有的内容：模板留空的字段（名称、型号、批次等身份信息）保持表单现状，
      // 既保留对内命名等默认值，也不会抹掉用户在加载期间已经输入的内容
      patch = Object.fromEntries(Object.entries(patch).filter(([, value]) => value != null));
      // 模板里的合规认证不自动带入：那是模板作者的认证，未必是这家企业取得的，留给用户按「勾选已取得的认证」自己选
      delete patch.certifications;
    }
    // 旧模板会把 docEnabled / docStampEnabled 存成 null，应用时保持表单默认（关闭 / 盖章），不要被覆盖
    const keepDefaults = Object.fromEntries(['docEnabled', 'docStampEnabled'].filter((key) => patch[key] == null).map((key) => [key, form.getFieldValue(key)]));
    form.setFieldsValue({ ...patch, ...keepDefaults, templateId });
    setTemplateId(templateId);
    if (auto) message.info(`已按模板「${data.name}」预填内容，请改成实际产品的名称、型号与规格`);
    else message.success(`已应用模板「${data.name}」，请填写批次等关键内容`);
  };

  const chooseTemplate = (id) => {
    setTemplateId(id);
    // 记住这次的选择：下次新建产品自动按同一个模板预填；清空则表示以后都从空白开始
    if (company?.id) rememberDefaultTemplateId(company.id, id);
    if (!id) { form.setFieldsValue({ templateId: undefined }); return; }
    applyTemplate(id);
  };

  // 打开抽屉：加载服务器上的产品内容作为初始值（不再有本地草稿，内容始终以服务器为准）
  useEffect(() => {
    if (!open) return;
    form.resetFields(); setProduct(null); setTemplateId(undefined);
    setSyncState({ status: 'idle', at: 0, message: '' });
    setTranslationSaveSignal({ id: 0, fields: {}, changed: [], cleared: [] });
    form.setFieldsValue(defaults);
    baselineReadyRef.current = false;
    baselineRef.current = null;
    diffBaselineRef.current = null;
    setAttachments([]); attachmentsRef.current = [];
    translatedSourceRef.current = null;
    updatedTranslationNoticeRef.current = '';
    setPreviewNotice(null);
    const presetsReady = api.get('/templates/options').then(async (list) => {
      setTemplates(list);
      // 新建产品：自动套用模板预填规格、材料与合规内容，用户只需改成实际产品的名称、型号与规格
      if (productId) return;
      const preset = pickPresetTemplate(list, company?.id);
      if (preset) await applyTemplate(preset.id, { auto: true }).catch(() => { /* 模板已被删除等情况按空白表单处理 */ });
    }).catch(() => setTemplates([]));
    // 企业统一配置：表单里「使用企业统一配置」的板块预览它；新建产品默认引用
    setCompliance(null);
    const complianceReady = company?.id
      ? api.get(`/companies/${company.id}/compliance`, { silent: true }).then((data) => {
        setCompliance(data);
        if (productId) return;
        // 新建产品：这五个板块自己的内容以企业配置为起点，点「单独配置」后可直接在企业内容上修改。
        // 只替换仍是系统默认值的板块，不覆盖用户已经开始填写的内容。
        const patch = {};
        for (const field of COMPLIANCE_FIELDS) {
          if (sectionHasContent(data.fields?.[field]) && stableStringify(form.getFieldValue(field)) === stableStringify(defaults[field])) patch[field] = data.fields[field];
        }
        if (Object.keys(patch).length) form.setFieldsValue(patch);
      }).catch(() => { /* 没有企业配置时按普通字段处理 */ })
      : Promise.resolve();
    (async () => {
      await Promise.all([presetsReady, complianceReady, loadProduct()]);
      // 新建产品没有服务器基线：等模板与企业配置预填完成后把初始内容记为基线，避免刚打开就提示有修改
      if (!productId) captureBaseline();
      await uploadInlineImages();
    })();
  }, [open, productId, form, loadProduct, captureBaseline, company?.id]);

  /** 把一份内容写入服务器（现有产品走 PUT，新建走 POST），成功后同步基线与版本号。 */
  const writeToServer = useCallback(async (values, { version, source, requestTranslation, translationFields } = {}) => {
    // 提交前用服务端完整多语言数据补齐表单未渲染的字段，避免切换语言后保存丢内容
    const merged = { ...values, translations: mergeFullTranslations(fullTranslationsRef.current, values.translations) };
    // 编辑器只维护 translations.en.productName（「产品名称（英语）」输入框）；
    // 表单里的 productNameEn 是打开抽屉时从服务端带出来的旧值（没有输入框绑定，不会随编辑更新），
    // 原样回传会被服务端当成「显式写了英文产品名」而覆盖回译文里 —— 表现为清空英文名保存、刷新后又变回旧值。
    // 这里删掉它：英文名的新增 / 修改 / 清空一律走译文，product_name_en 列由服务端按译文同步。
    delete merged.productNameEn;
    // 翻译基线（译文对应的中文源）随保存落库：保存时带上最新基线
    const translatedSource = translatedSourceRef.current && typeof translatedSourceRef.current === 'object'
      ? { ...translatedSourceRef.current }
      : null;
    const payload = productId
      ? {
        ...merged, lockVersion: version ?? baseVersion.current,
        ...(source ? { source } : {}),
        ...(requestTranslation ? { requestTranslation: true } : {}),
        ...(translationFields?.length ? { translationFields } : {}),
        ...(translatedSource ? { translatedSource } : {}),
      }
      : merged;
    const data = productId
      ? await api.put(`/products/${productId}`, payload, { silent: true })
      : await api.post('/products', merged, { silent: true });
    if (Number(data.lockVersion)) baseVersion.current = Number(data.lockVersion);
    fullTranslationsRef.current = merged.translations || {};
    markSynced(merged);
    captureBaseline();
    // 这次保存把 merged.translations 写到了服务器，记为「已确认的服务器译文」
    serverTranslationsKeyRef.current = stableStringify(merged.translations || {});
    return data;
  }, [productId, markSynced, captureBaseline]);

  /**
   * 保存到服务器；遇到并发修改（409）时做字段级三方合并：
   * 本地未改的字段取服务器新值、服务器未改的字段保留本地值，双方都改的以本地为准。
   */
  const persist = useCallback(async (values, { silent = false, requestTranslation = false, translationFields } = {}) => {
    try {
      const data = await writeToServer(values, { requestTranslation, translationFields });
      setSyncState({ status: 'saved', at: Date.now(), message: '' });
      onSaved(data?.id);
      if (!silent) message.success(data.message);
      return { ok: true, data };
    } catch (error) {
      const remote = error?.details?.latest;
      if (error?.response?.status === 409 && remote) {
        const merged = withDefaults(mergeThreeWay(baselineRef.current, values, remote));
        const mergedKey = stableStringify(merged);
        if (mergedKey === stableStringify(withDefaults(remote))) {
          // 合并后与服务器一致：本地改动已被他人覆盖，直接对齐服务器内容
          form.setFieldsValue(merged);
          baselineReadyRef.current = true;
          markSynced(merged);
          captureBaseline();
          baseVersion.current = Number(remote.lockVersion || baseVersion.current);
          setSyncState({ status: 'saved', at: Date.now(), message: '已同步为服务器最新内容' });
          onSaved();
          return { ok: true, data: null };
        }
        // 合并后仍有本地独有改动：以合并结果覆盖保存（服务器版本号已更新，不会再冲突）
        form.setFieldsValue(merged);
        const data = await writeToServer(merged, {
          version: Number(remote.lockVersion || baseVersion.current), source: 'conflict', requestTranslation, translationFields,
        });
        setSyncState({ status: 'saved', at: Date.now(), message: '已合并他人改动并保存' });
        onSaved();
        return { ok: true, data };
      }
      const duplicate = error?.details?.duplicateModel;
      if (error?.response?.status === 409 && duplicate) {
        setSyncState({ status: 'error', at: Date.now(), message: '型号重复，未创建产品' });
        if (!silent) Modal.error({
          title: '型号重复，未创建产品',
          content: <div>
            <p>型号「{duplicate.model}」已存在主产品「{duplicate.productName}」，同型号不能重复新建或复制主产品。</p>
            <p>如需为不同客户展示不同的公开内容，请在产品信息列表展开该产品，使用「添加子产品」创建独立档案与二维码。</p>
          </div>,
          okText: '我知道了',
        });
        return { ok: false, error };
      }
      setSyncState({ status: 'error', at: Date.now(), message: error?.friendlyMessage || '保存失败' });
      if (!silent) message.error(error?.friendlyMessage || '保存失败，请重试');
      return { ok: false, error };
    }
  }, [writeToServer, form, onSaved, markSynced, captureBaseline]);

  /**
   * 后台翻译同步：服务器上的译文可能在本编辑器打开期间被后台任务更新（列表「主动翻译」、首次发布的自动翻译、
   * 保存后的英文补齐），编辑器收不到结果，预览会一直显示旧译文，保存时还会把旧译文写回去覆盖新译文。
   * 定期比对服务器译文：本地译文没改过 → 换成服务器的新译文，预览随之更新；
   * 本地改过 → 不覆盖，在预览区提示用户。
   */
  const syncServerTranslations = useCallback(async () => {
    if (!open || !productId || syncingTranslationsRef.current || savingRef.current || !baselineReadyRef.current) return;
    syncingTranslationsRef.current = true;
    try {
      const data = await api.get(`/products/${productId}`, { silent: true });
      if (!open) return;
      // 列表「主动翻译」会把附件的中文文件名译成英文展示名：编辑器打开期间也同步过来，预览立即显示翻译后的文件名
      const translatedNames = new Map((data.attachments || [])
        .filter((item) => Number(item?.id) > 0 && String(item.displayNameEn || '').trim())
        .map((item) => [Number(item.id), item.displayNameEn]));
      if (translatedNames.size) {
        const current = attachmentsRef.current || [];
        const next = current.map((item) => (!String(item.displayNameEn || '').trim() && translatedNames.has(Number(item.id))
          ? { ...item, displayNameEn: translatedNames.get(Number(item.id)) } : item));
        if (!next.every((item, index) => item === current[index])) {
          attachmentsRef.current = next;
          setAttachments(next);
          // 后台翻译回填是系统行为，基线同步这些英文名，避免被当成用户的未保存改动
          if (diffBaselineRef.current?.attachments) {
            diffBaselineRef.current = {
              ...diffBaselineRef.current,
              attachments: diffBaselineRef.current.attachments.map((item) => (!String(item.displayNameEn || '').trim() && translatedNames.has(Number(item.id))
                ? { ...item, displayNameEn: translatedNames.get(Number(item.id)) } : item)),
            };
          }
        }
      }
      const serverTranslations = data.translations || {};
      const serverKey = stableStringify(serverTranslations);
      const remoteBusy = ['pending', 'running'].includes(data.translationStatus);
      // 已发布产品有未发布修改时，预览显示的是未发布的内容，公开页要重新发布才更新
      const needsRepublish = data.status === 'published' && data.reviewStatus !== 'approved';
      const republishText = needsRepublish ? '该产品已发布且有未发布修改：预览显示的是未发布的内容，公开页要重新发布后才更新。' : '';
      if (serverKey === serverTranslationsKeyRef.current) {
        setPreviewNotice(remoteBusy
          ? { text: '服务器上正在后台翻译，完成后预览会自动更新。', warn: false }
          : updatedTranslationNoticeRef.current
            ? { text: `${updatedTranslationNoticeRef.current}${republishText}`, warn: false }
            : (republishText ? { text: republishText, warn: false } : null));
        return;
      }
      const raw = form.getFieldsValue(true);
      const local = mergeFullTranslations(fullTranslationsRef.current, raw.translations);
      const touched = stableStringify(local) !== stableStringify(baselineRef.current?.translations || {});
      if (touched) {
        staleTranslationPollsRef.current += 1;
        // 连续两轮都发现本地改动与服务器新译文并存才提示：编辑器自己的英文翻译回填后有几秒处于「已改未存」，属正常
        if (staleTranslationPollsRef.current >= 2) {
          setPreviewNotice({ text: '服务器上的译文刚被后台翻译更新，但你在这里改过其它语言的内容，没有自动替换。要使用最新译文，请先记下未保存的修改，再关闭并重新打开编辑器。', warn: true });
        }
        return;
      }
      staleTranslationPollsRef.current = 0;
      // 新译文比本地多出内容（补齐了语言或字段）才提示「已更新」，只是服务器清洗格式时静默对齐
      const grew = countTranslationEntries(serverTranslations) > countTranslationEntries(local);
      fullTranslationsRef.current = serverTranslations;
      form.setFieldsValue({ translations: serverTranslations });
      // 基线只换译文部分：其它字段的未保存修改仍停留在表单，等用户点「保存产品」时写回
      markSynced({ ...baselineRef.current, translations: serverTranslations });
      if (diffBaselineRef.current) diffBaselineRef.current = { ...diffBaselineRef.current, translations: mergeFullTranslations(fullTranslationsRef.current, serverTranslations) };
      serverTranslationsKeyRef.current = serverKey;
      updatedTranslationNoticeRef.current = grew ? '后台翻译已完成，预览已更新为最新译文。' : '';
      setPreviewNotice(grew
        ? { text: `后台翻译已完成，预览已更新为最新译文。${republishText}`, warn: false }
        : (republishText ? { text: republishText, warn: false } : null));
    } catch { /* 下一轮重试 */ } finally {
      syncingTranslationsRef.current = false;
    }
  }, [open, productId, form, markSynced]);

  // 每 15 秒比对一次服务器译文；点「预览发布效果」前也先同步一次，保证大窗口预览用的是最新译文
  useEffect(() => {
    if (!open) return undefined;
    const timer = setInterval(() => { void syncServerTranslations(); }, SERVER_TRANSLATIONS_INTERVAL);
    return () => clearInterval(timer);
  }, [open, syncServerTranslations]);

  /** 手动保存（新建产品必须手动保存一次，已存在产品点按钮可立即落库） */
  // 在产品里打开某板块的「自定义内容」开关：先用企业统一配置的中文内容和各语言译文填进来，再在此基础上修改；
  // 翻译基线同步更新，保存后不会为「和企业配置一样的内容」再翻译一遍
  const customizeFromCompany = useCallback((field) => {
    if (!compliance?.fields?.[field] || !sectionHasContent(compliance.fields[field])) return;
    const translations = { ...(form.getFieldValue('translations') || {}) };
    for (const [lang, fields] of Object.entries(compliance.translations || {})) {
      if (fields?.[field]) translations[lang] = { ...translations[lang], [field]: fields[field] };
    }
    form.setFieldsValue({ [field]: compliance.fields[field], translations });
    if (translatedSourceRef.current && typeof translatedSourceRef.current === 'object') {
      translatedSourceRef.current = { ...translatedSourceRef.current, [field]: compliance.fields[field] };
    }
  }, [compliance, form]);

  const save = async () => {
    await form.validateFields();
    const values = form.getFieldsValue(true);
    if (hasPendingInlineImage(values)) {
      message.warning('正文中的粘贴图片正在上传，请等待上传完成后再保存');
      return;
    }
    // 编辑过程中不翻译；点保存时按当前中文内容发出一次翻译信号。
    // 只翻译与上次翻译时相比真正改过的字段：没改的不调用翻译，改几个字段就翻几个字段；
    // 英文译文回填后由 onSynced 落库，其余语言由后台增量任务按同样字段补齐。
    const source = pickProductTranslatableSource(values);
    const baseline = translatedSourceRef.current;
    const { changed, cleared } = baseline
      ? diffTranslatableSource(baseline, source)
      : { changed: Object.keys(source), cleared: [] };
    setTranslationSaveSignal((current) => ({
      id: current.id + 1,
      fields: source,
      changed,
      cleared,
    }));
    setSaving(true);
    savingRef.current = true;
    try {
      const result = await persist(values, { requestTranslation: true, translationFields: changed });
      if (!result.ok) return false;
      // 翻译只对保存成功的内容生效；翻译失败时后台任务会按这次内容兜底
      translatedSourceRef.current = source;
      if (!productId) {
        let uploaded = 0;
        try {
          uploaded = await attachmentRef.current?.uploadPending(result.data.id) || 0;
          if (uploaded) message.success(`已同步上传 ${uploaded} 份检测报告 / 合规附件`);
        } catch { message.warning('产品已保存，但部分附件上传失败，请在编辑产品中重新上传'); }
        // 首版快照生成于附件上传之前，补一次发布让新建时上传的报告进入公开档案；二维码不变
        if (uploaded) {
          try {
            await api.post(`/products/${result.data.id}/publish`, { description: '同步新建附件', createModelQrcode: false }, { silent: true });
            onSaved(result.data.id);
          } catch { /* 无发布权限或服务到期时，用户可稍后手动发布 */ }
        }
        onClose();
      }
      return true;
    } finally { setSaving(false); savingRef.current = false; }
  };

  /** 修订历史：列出历次保存前的快照，可回滚 */
  const loadRevisions = async () => {
    if (!productId) return;
    setRevisionLoading(true);
    try {
      const result = await api.get(`/products/${productId}/revisions`);
      setRevisionItems(result.items || []);
      setRevisionMax(result.maxCount || 20);
    } catch (error) {
      message.error(error?.friendlyMessage || '修订历史加载失败');
    } finally { setRevisionLoading(false); }
  };

  const restoreRevision = (item) => {
    Modal.confirm({
      title: `回退到版本 ${item.versionNo}？`,
      content: `将用 ${new Date(item.createdAt).toLocaleString()} 的版本内容覆盖当前产品（当前内容会保留为一个新版本，可再次回退）。`,
      okText: '确认回退',
      cancelText: '取消',
      onOk: async () => {
        try {
          const data = await api.post(`/products/${productId}/revisions/${item.id}/restore`, {}, { silent: true });
          message.success(data.message || '已回退');
          setRevisionsOpen(false);
          onSaved();
          await loadProduct();
        } catch (error) {
          message.error(error?.friendlyMessage || '回退失败，请重试');
        }
      },
    });
  };

  /**
   * 兜底处理遗留的 base64 图片：历史草稿或旧数据里的粘贴图以 base64 内联，
   * 服务端只接受自家存储/HTTPS 地址，直接保存会被丢弃，这里先上传再换成正式地址。
   */
  const uploadInlineImages = useCallback(async () => {
    const values = form.getFieldsValue(true);
    const found = collectInlineImages(values);
    if (!found.length) return;
    const key = 'inline-image-upload';
    message.loading({ content: `正在上传 ${found.length} 张内嵌图片…`, key, duration: 0 });
    const replaced = new Map();
    let failed = 0;
    for (const item of found) {
      if (replaced.has(item.src)) continue;
      try {
        const binary = atob(item.src.split(',')[1] || '');
        const bytes = new Uint8Array(binary.length);
        for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
        const body = new FormData();
        body.append('file', new File([bytes], `inline-${Date.now()}.png`, { type: 'image/png' }));
        const result = await api.post('/uploads/product-image', body);
        if (result?.url) replaced.set(item.src, result.url);
        else failed += 1;
      } catch {
        failed += 1;
      }
    }
    message.destroy(key);
    if (!replaced.size) {
      if (failed) message.error(`有 ${failed} 张内嵌图片上传失败，保存后这些图片会丢失，请改用「插入图片」重新上传`);
      return;
    }
    // 用替换后的内容回填表单
    const walk = (value) => {
      if (typeof value === 'string') {
        let result = value;
        replaced.forEach((url, src) => { result = result.split(src).join(url); });
        return result;
      }
      if (Array.isArray(value)) return value.map(walk);
      if (value && typeof value === 'object') {
        const result = {};
        Object.entries(value).forEach(([key, item]) => { result[key] = walk(item); });
        return result;
      }
      return value;
    };
    form.setFieldsValue(walk(values));
    captureBaseline();
    if (failed) message.warning(`已上传 ${replaced.size} 张内嵌图片，另有 ${failed} 张失败，保存后失败的图片会丢失`);
    else message.success(`已上传 ${replaced.size} 张内嵌图片，可正常保存`);
  }, [form, captureBaseline]);

  /** 预览的服务端数据基座：企业公开资料、附件、二维码维度。新建产品只返回企业公开资料。 */
  const loadPreviewBase = useCallback(async () => {
    if (!open) return null;
    try {
      const base = await api.get(`/products/preview${productId ? `?productId=${productId}` : ''}`, { silent: true });
      setPreviewBase(base);
      return base;
    } catch { return null; }
  }, [open, productId]);

  // 打开抽屉时取一次；手动保存成功后重新取，刚上传的附件保存后才进入预览
  useEffect(() => { void loadPreviewBase(); }, [loadPreviewBase]);
  useEffect(() => {
    if (syncState.status !== 'saved') return;
    void loadPreviewBase();
  }, [syncState.status, syncState.at, loadPreviewBase]);

  /** 预览里的产品 = 服务端基座 + 表单当前值；引用企业配置的板块换成企业配置的内容与译文。 */
  const buildPreviewProduct = useCallback((raw) => {
    if (!previewBase) return null;
    // 表单只渲染当前语言的字段，译文以服务端完整数据为底补齐
    const values = { ...raw, translations: mergeFullTranslations(fullTranslationsRef.current, raw.translations) };
    // 接口返回的企业配置把板块放在 fields 下，与公开页服务端一样展开到顶层再套用
    const product = compliance
      ? applyCompanyCompliance({ ...previewBase.product, ...values }, { ...compliance.fields, translations: compliance.translations })
      : { ...previewBase.product, ...values };
    delete product.inheritedFields;
    return { ...previewBase, product };
  }, [previewBase, compliance]);

  // 实时预览：定期读取表单值（含程序写入的值），内容有变化才重新生成预览，不请求服务器
  const liveKeyRef = useRef('');
  useEffect(() => {
    liveKeyRef.current = '';
    if (!open || !livePreviewOn) { setLivePreviewData(null); return undefined; }
    const refresh = () => {
      if (!previewBase) return;
      const raw = form.getFieldsValue(true);
      const key = stableStringify(raw) + stableStringify(previewBase.attachments || []);
      if (key === liveKeyRef.current) return;
      liveKeyRef.current = key;
      setLivePreviewData(buildPreviewProduct(raw));
    };
    refresh();
    const timer = setInterval(refresh, LIVE_PREVIEW_INTERVAL);
    return () => clearInterval(timer);
  }, [open, livePreviewOn, previewBase, compliance, buildPreviewProduct, form]);

  const toggleLivePreview = (checked) => {
    setLivePreviewPreferred(checked);
    try { localStorage.setItem(LIVE_PREVIEW_KEY, checked ? '1' : '0'); } catch { /* 无法记忆时只影响本次 */ }
  };

  const openPreview = async () => {
    await syncServerTranslations();
    const raw = form.getFieldsValue(true);
    // 预览同样要带上服务端完整多语言数据，避免预览缺字段
    const values = { ...raw, translations: mergeFullTranslations(fullTranslationsRef.current, raw.translations) };
    setPreviewLoading(true);
    try {
      // company / attachments / trace 复用公开页的服务端数据，只覆盖编辑中未保存的表单值
      const base = await api.get(`/products/preview${productId ? `?productId=${productId}` : ''}`);
      // 引用企业统一配置的板块：预览与公开页一致，换成企业配置的内容与译文
      // （接口返回的企业配置把板块放在 fields 下，与公开页服务端一样展开到顶层再套用）
      const product = compliance
        ? applyCompanyCompliance({ ...base.product, ...values }, { ...compliance.fields, translations: compliance.translations })
        : { ...base.product, ...values };
      delete product.inheritedFields;
      setPreviewData({ ...base, product });
    } finally { setPreviewLoading(false); }
  };

  // 保存时翻译出的附件英文展示名：立即保存到附件记录（不依赖附件页签是否已渲染）
  const handleAttachmentTranslations = async (names) => {
    const items = Object.entries(names || {})
      .map(([id, displayNameEn]) => ({ id: Number(id), displayNameEn: String(displayNameEn || '').trim() }))
      .filter((item) => item.id > 0 && item.displayNameEn);
    if (!items.length) return 0;
    await api.put(`/products/${productId}/attachments/display-names`, { items });
    const translatedNames = new Map(items.map((item) => [item.id, item.displayNameEn]));
    setAttachments((current) => current.map((item) => translatedNames.has(item.id) ? { ...item, displayNameEn: translatedNames.get(item.id) } : item));
    return items.length;
  };

  // 关闭网页/刷新时：有未保存修改则交由浏览器原生确认框拦截（浏览器不允许自定义文案）
  useEffect(() => {
    if (!open) return undefined;
    const handler = (event) => {
      if (!getUnsavedDiff().length) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [open, getUnsavedDiff]);

  const closeDrawer = () => {
    const diff = getUnsavedDiff();
    if (!diff.length) { onClose(); return; }
    setUnsavedConfirm({ mode: 'close', diff });
    reportClientEvent('client.diff_prompt', '关闭前弹出未保存改动确认', { mode: 'close', fields: diff.map((item) => item.field) });
  };

  /** 点「保存产品」：有改动先弹 diff 确认，无改动直接保存 */
  const requestSave = () => {
    const diff = getUnsavedDiff();
    if (!diff.length) { void save().catch(() => {}); return; }
    setUnsavedConfirm({ mode: 'save', diff });
    reportClientEvent('client.diff_prompt', '保存前弹出改动确认', { mode: 'save', fields: diff.map((item) => item.field) });
  };

  const confirmSave = async () => {
    const isClosing = unsavedConfirm?.mode === 'close';
    reportClientEvent('client.diff_confirm', '确认保存改动', {
      mode: unsavedConfirm?.mode || '',
      fields: (unsavedConfirm?.diff || []).map((item) => item.field),
    });
    setUnsavedConfirm(null);
    const ok = await save().catch(() => false);
    // 新建产品 save() 成功后已自行 onClose；编辑已有产品仅在「保存并关闭」时关闭
    if (ok && isClosing && productId) onClose();
  };

  return (
    <Drawer className="product-drawer" title={productId ? `编辑产品${product?.model ? ` · ${product.model}` : ''}` : '新建产品信息'} open={open} onClose={closeDrawer} width={livePreviewOn ? 'min(1560px, 100vw)' : 'min(1080px, 100vw)'} destroyOnHidden={false} styles={livePreviewOn ? { body: { padding: 0 } } : undefined} extra={<Space>{wideEnough && <span className="live-preview-toggle"><span>实时预览</span><Switch size="small" aria-label="实时预览" checked={livePreviewPreferred} onChange={toggleLivePreview} /></span>}<Button icon={<HistoryOutlined />} onClick={() => { setRevisionsOpen(true); loadRevisions(); }}>版本历史</Button><Button icon={<EyeOutlined />} loading={previewLoading} onClick={openPreview}>预览发布效果</Button><Button onClick={closeDrawer}>取消</Button><Button type="primary" icon={<SaveOutlined />} loading={saving} onClick={requestSave}>保存产品</Button></Space>}>
      <div className={livePreviewOn ? 'product-editor is-live' : 'product-editor'}>
      <div className="product-editor-main">
      <Spin spinning={loading}>
        {product?.parentProductId && <div className="template-picker"><span>子产品 · 对内命名「{product.internalName || '未命名'}」</span><span className="muted">该档案独立发布，修改不会影响主产品或其它子产品。</span></div>}
        {syncState.status !== 'idle' && <div className={`sync-hint is-${syncState.status}`}>
          <span>
            {syncState.status === 'saved' && `已保存到服务器 · ${syncState.at ? new Date(syncState.at).toLocaleTimeString() : ''}`}
            {syncState.status === 'error' && `保存失败：${syncState.message || '请稍后重试'}`}
          </span>
          {syncState.status === 'saved' && syncState.message && <b>{syncState.message}</b>}
        </div>}
        {!productId && <div className="template-picker"><span>从产品模板快速开始</span><SelectMenu allowClear searchable placeholder="选择模板，自动填写大部分内容" style={{ width: 360 }} value={templateId} onChange={chooseTemplate} options={templates.map((item) => ({ value: item.id, label: item.name, description: item.description }))} /><span className="muted">{templateId ? '已按模板预填通用参数，请核对并改成实际产品的信息' : '当前为空白表单，选择模板可自动填写大部分内容'}</span></div>}
        <Form
          form={form}
          layout="vertical"
          initialValues={defaults}
          scrollToFirstError
        >
          <Form.Item name="templateId" hidden><InputHidden /></Form.Item>
          <ProductFields productId={productId} attachments={attachments} onAttachmentsTranslated={handleAttachmentTranslations} autoTranslateReady={!productId || Boolean(product)} translationSaveSignal={translationSaveSignal} companyCompliance={compliance} onCustomize={customizeFromCompany} onCompanyComplianceChange={setCompliance} companyBrand={company?.brand || ''} initialTab={initialTab} onLanguageChange={setPreviewLang} savedDocSignatureId={product?.docSignatureId ?? null} attachmentsTab={<div className="attachment-tab-panel"><p className="form-hint">{productId ? `每份报告独立上传（可一次选择多个 PDF），最多 ${MAX_REPORT_ATTACHMENTS} 份；展示名称默认取文件名，附件类型默认检测报告，有效期默认长期有效，默认不允许下载。` : `新建产品也可以直接添加报告：每份独立填写信息并可一次选择多个 PDF，保存产品时自动上传，最多 ${MAX_REPORT_ATTACHMENTS} 份。`}</p><AttachmentManager key={`${productId || 'new'}-${open}`} ref={attachmentRef} productId={productId} productStatus={product?.status} attachments={attachments} onChange={refreshAttachments} highlightId={highlightAttachmentId} /></div>} />
        </Form>
      </Spin>
      </div>
      {livePreviewOn && <LivePreviewPane data={livePreviewData} lang={previewLang} syncStatus={syncState.status} notice={previewNotice} onClose={() => toggleLivePreview(false)} />}
      </div>
      <ProductPreviewModal data={previewData} notice={previewNotice} onClose={() => setPreviewData(null)} />

      {/* 关闭抽屉 / 手动保存时：列出逐项改动，由用户确认 */}
      <Modal
        title={unsavedConfirm?.mode === 'save' ? '确认保存修改' : '有未保存的修改'}
        open={Boolean(unsavedConfirm)}
        onCancel={() => {
          reportClientEvent('client.diff_cancel', '取消改动确认弹窗', { mode: unsavedConfirm?.mode || '' });
          setUnsavedConfirm(null);
        }}
        width={640}
        footer={[
          <Button key="continue" onClick={() => {
            reportClientEvent('client.diff_cancel', '继续编辑', { mode: unsavedConfirm?.mode || '' });
            setUnsavedConfirm(null);
          }}>继续编辑</Button>,
          ...(unsavedConfirm?.mode === 'close'
            ? [<Button key="discard" danger onClick={() => {
              reportClientEvent('client.diff_discard', '放弃修改并关闭', { fields: (unsavedConfirm?.diff || []).map((item) => item.field) });
              setUnsavedConfirm(null);
              onClose();
            }}>放弃修改并关闭</Button>]
            : []),
          <Button key="save" type="primary" loading={saving} onClick={confirmSave}>{unsavedConfirm?.mode === 'close' ? '保存并关闭' : '确认保存'}</Button>,
        ]}
      >
        <p className="unsaved-diff-intro">{unsavedConfirm?.mode === 'save'
          ? '请核对以下改动，确认后保存表单内容（检测报告 / 证书为即时保存，已同步到服务器）；可点击单项「恢复」撤销该改动：'
          : '本次编辑有以下改动（表单内容尚未保存，关闭会丢失；检测报告 / 证书为即时保存，不受关闭影响）；可点击单项「恢复」撤销该改动：'}</p>
        <div className="unsaved-diff-list">
          {(unsavedConfirm?.diff || []).map((item) => (
            <div className="unsaved-diff-item" key={item.field}>
              <div className="unsaved-diff-head">
                <div className="unsaved-diff-label">{item.label}</div>
                <Button type="link" size="small" icon={<UndoOutlined />} loading={restoringField === item.field} onClick={() => void restoreDiffItem(item)}>恢复</Button>
              </div>
              <div className="unsaved-diff-change"><span className="unsaved-diff-old">{item.before}</span><span className="unsaved-diff-arrow">→</span><span className="unsaved-diff-new">{item.after}</span></div>
            </div>
          ))}
        </div>
      </Modal>

      {/* 版本历史：服务器端保留最近若干个版本快照（数量以接口 maxCount 为准），可一键回退 */}
      <Drawer
        title="版本历史"
        open={revisionsOpen}
        onClose={() => setRevisionsOpen(false)}
        width={480}
      >
        <Spin spinning={revisionLoading}>
          {!revisionItems.length && !revisionLoading && <p className="muted">暂无历史版本，点击「保存产品」后会生成版本快照（最多保留 {revisionMax} 个）。</p>}
          {revisionItems.length > 0 && (
            <div className="revision-current-bar">
              <div>当前版本：<b>版本 {revisionItems[0].versionNo}</b>（最新一次保存的内容）</div>
              <div className="revision-current-hint">版本号越大越新。标有「版本回退」的版本，表示它的内容是从更早的版本恢复过来的，并会写明来源版本。</div>
            </div>
          )}
          {revisionItems.map((item) => (
            <div className={`revision-item${item.isCurrent ? ' is-current' : ''}`} key={item.id}>
              <div className="revision-item-head">
                <span>版本 {item.versionNo}</span>
                {item.isCurrent && <Tag color="green">当前版本</Tag>}
                <span className="revision-item-time">{new Date(item.createdAt).toLocaleString()}</span>
                <Tag color={item.source === 'restore' ? 'blue' : item.source === 'conflict' ? 'orange' : item.source === 'repair' || item.source === 'batch-edit' ? 'purple' : 'default'}>
                  {item.source === 'restore' ? '版本回退' : item.source === 'conflict' ? '冲突合并' : item.source === 'repair' ? '批量纠错' : item.source === 'batch-edit' ? '批量修改' : '手动保存'}
                </Tag>
              </div>
              {item.source === 'restore' && (
                <div className="revision-item-meta revision-restore-from">
                  {item.restoredFromVersion ? `此版本的内容回退自「版本 ${item.restoredFromVersion}」` : '此版本由更早的版本回退而来（来源版本未记录）'}
                </div>
              )}
              <div className="revision-item-meta">操作人：{item.operatorName || '—'}</div>
              {item.changedFields?.length > 0 && (
                <div className="revision-item-meta">涉及字段：{item.changedFields.map((key) => PRODUCT_FIELD_LABELS[key] || key).join('、')}</div>
              )}
              {!item.isCurrent && <Button size="small" onClick={() => restoreRevision(item)}>回退到此版本</Button>}
            </div>
          ))}
        </Spin>
      </Drawer>
    </Drawer>
  );
}

function InputHidden() { return <input type="hidden" />; }
