import { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, message } from 'antd';
import api from '../api';
import { iconToPngFile } from '../components/iconRaster.jsx';
import { LabelEditor } from './labelCanvas.js';
import {
  batchFileName, chunkList, downloadLabelPdf, fillPrintWindow, openPrintWindows, renderLabels, safeFileName,
} from './labelExport.js';
import { traceContextOf } from './labelRender.js';
import {
  LIMITS, createElementId, defaultElements, labelValues, layoutPresetOf, placeholderizeText, sampleValues, sanitizeElements, toPx,
} from '../../../shared/labelModel.js';

const DEFAULT_NAME = '未命名排版';
const DEFAULT_SIZE = { width: 60, height: 35 };
// 这类请求的失败由调用方按场景提示
const SILENT = { silent: true };
/** 地址栏参数只认正整数 id，其它一律当作未指定。 */
const idParam = (value) => {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};

const fileToDataUrl = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(new Error('读取图片失败'));
  reader.readAsDataURL(file);
});
/**
 * 预览产品 + 企业资料 + 追溯码 → 占位符取值、追溯链接映射与「追溯链接」二维码取哪个追溯码。
 * locked：只编码传入的这一张二维码，企业资料用这张二维码所属的产品对应的（接口随锁定二维码一并返回）。
 * language：标签的语言；product 需带有该语言的译文（/labels/products?language=），没有译文的字段回退英文、中文。
 */
const buildContext = (product, traces, locked = false, company = null, language = 'zh') => ({
  values: product ? labelValues(product, '', company, language) : sampleValues('', company, language),
  ...traceContextOf(traces, { locked }),
});
/** 画布上下文的标识：锁定二维码时只看锁定的那一张，否则看预览产品。 */
const ctxKeyOf = (productId, lock) => (lock ? `trace:${lock.trace.id}` : `product:${productId || ''}`);
const round = (value) => Math.round(value * 100) / 100;

/**
 * 标签排版页的全部状态与操作：排版管理、画布编辑、元素增删改、导出。
 * 标签只保存版式（占位符），不绑定产品或二维码；页面上选的产品、锁定的二维码仅用于预览和导出，不会随标签保存。
 * @param initial 进入时要打开的排版 / 预览产品 / 锁定的二维码（来自地址栏 ?template=&product=&trace=，fresh 表示新建）
 * @param icons   内置合规符号（套用版式时用它生成 CE、带叉垃圾桶等符号图片）
 */
export function useLabelStudio({ editable, initial = {}, icons = [] }) {
  const [templates, setTemplates] = useState({ items: [], total: 0, limit: LIMITS.maxTemplates });
  const [products, setProducts] = useState([]);
  const [currentId, setCurrentId] = useState(null);
  const [name, setName] = useState(DEFAULT_NAME);
  const [productId, setProductId] = useState(null);
  const [size, setSize] = useState(DEFAULT_SIZE);
  const [traces, setTraces] = useState([]);
  // 锁定的二维码（从二维码列表的「标签」进入）：{ product 占位符来源, trace 这一张二维码, title 维度名 + 值 }
  const [lock, setLock] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [dirty, setDirty] = useState(false);
  // 标签的语言：画布预览与打印 / 导出都按它填充产品信息、企业名称与地址；只是页面临时状态，不随标签保存
  const [language, setLanguage] = useState('zh');
  const languageRef = useRef('zh');
  languageRef.current = language;
  // 预览产品资料当前是按哪种语言取的：与 language 不一致时由语言 effect 重新取数
  const productsLangRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [busyText, setBusyText] = useState('');
  const [batchOpen, setBatchOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [view, setView] = useState({ zoom: 1 });
  const [fitMode, setFitMode] = useState(true);
  // 预览模式：编辑时画布上的文字原样显示（占位符不替换），点「预览」后才显示所选产品与语言下的实际内容；
  // 没有编辑权限的账号打开排版只是为了看效果，直接按预览显示
  const [preview, setPreview] = useState(!editable);
  // 首次进入是否已按地址栏打开排版；之前不改写地址栏，避免冲掉要打开的排版参数
  const [ready, setReady] = useState(false);
  const [, setTick] = useState(0);

  // 画布操作异步且高频：元素列表与上下文放在 ref 里，避免闭包读到旧值
  const elementsRef = useRef([]);
  const ctxRef = useRef(buildContext(null, []));
  const productsRef = useRef([]);
  const tracesRef = useRef([]);
  const lockRef = useRef(null);
  // 当前企业的公开资料：企业信息、联系方式类占位符的取值来源（未载入时用示例值）
  const companyRef = useRef(null);
  // 画布当前上下文对应的标识：打开排版时已直接装载的上下文，不再被上下文 effect 重复加载
  const ctxKeyRef = useRef('');
  const templatesRef = useRef({ items: [] });
  const editorRef = useRef(null);
  const stageRef = useRef(null);
  const fitModeRef = useRef(true);
  const actionsRef = useRef({});
  const stateRef = useRef({});
  stateRef.current = { currentId, name, productId, size, dirty, editable };

  const bump = useCallback(() => setTick((tick) => tick + 1), []);
  const loadCanvas = useCallback((context = ctxRef.current) => {
    editorRef.current?.load(elementsRef.current, context).catch(() => message.error('画布渲染失败，请刷新页面重试'));
  }, []);

  /** 进入 / 退出预览：切换画布的显示方式并重画，版式本身没有变化。 */
  const changePreview = useCallback((next) => {
    setPreview(next);
    editorRef.current?.setPreview(next);
    loadCanvas();
  }, [loadCanvas]);
  const enterFit = useCallback(() => {
    setFitMode(true);
    fitModeRef.current = true;
    editorRef.current?.fit();
  }, []);
  const leaveFit = useCallback(() => { setFitMode(false); fitModeRef.current = false; }, []);

  const refreshTemplates = useCallback(async () => {
    // 本企业的排版最多 30 个，接口一次返回全部
    const data = await api.get('/labels');
    templatesRef.current = { items: data.items };
    setTemplates({ items: data.items, total: data.total, limit: data.limit });
    return data.items;
  }, []);

  /** 来自面板 / 按钮的元素修改都走这里：更新列表并重建画布。 */
  const applyElements = useCallback((next) => {
    elementsRef.current = sanitizeElements(next);
    bump();
    setDirty(true);
    loadCanvas();
  }, [bump, loadCanvas]);

  const resizeStage = useCallback((width, height) => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.setSize(toPx(width), toPx(height));
    enterFit();
  }, [enterFit]);

  const applySize = useCallback((next) => {
    const width = Number(next.width);
    const height = Number(next.height);
    if (!width || !height || width < LIMITS.minMm || width > LIMITS.maxMm || height < LIMITS.minMm || height > LIMITS.maxMm) return;
    setSize({ width, height });
    setDirty(true);
    resizeStage(width, height);
  }, [resizeStage]);

  /** 切换排版前确认：未保存的修改会丢失。 */
  const switchTo = useCallback(async (action) => {
    if (stateRef.current.dirty) {
      const proceed = await new Promise((resolve) => Modal.confirm({
        title: '当前排版还没有保存',
        content: '切换后将丢失未保存的修改，是否继续？',
        okText: '不保存，继续',
        cancelText: '取消',
        onOk: () => resolve(true),
        onCancel: () => resolve(false),
      }));
      if (!proceed) return;
    }
    try { await action(); } catch { /* 请求失败已由接口封装提示 */ }
  }, []);

  /**
   * 打开已保存的排版。
   * @param productId 指定预览产品（从产品页进入时传入）；不传时默认用第一个在信息总览里使用这个版式的产品，都没有就用示例值
   */
  const openTemplate = useCallback(async (id, { productId: override } = {}) => {
    const detail = await api.get(`/labels/${id}`);
    const referrer = templatesRef.current.items.find((item) => item.id === id)?.usedBy?.[0]?.id ?? null;
    // 锁定了二维码时，预览产品固定为这张二维码所属的产品，追溯链接只用它自己的
    const locked = lockRef.current;
    const productId = locked ? locked.product.id : (override ?? referrer);
    const product = locked ? locked.product : productsRef.current.find((item) => item.id === productId) || null;
    // 同一产品的追溯码不变，沿用当前已加载的列表，避免「追溯链接」二维码在切换排版后短暂空白
    const traces = locked ? [locked.trace] : (productId === stateRef.current.productId ? tracesRef.current : []);
    const context = buildContext(product, traces, Boolean(locked), locked?.company || companyRef.current, languageRef.current);
    elementsRef.current = sanitizeElements(detail.elements);
    ctxRef.current = context;
    // 只有锁定时追溯码才是完整的；未锁定时换了一个预览产品，留给上下文 effect 去加载它的追溯码
    if (locked) ctxKeyRef.current = ctxKeyOf(productId, locked);
    setCurrentId(detail.id);
    setName(detail.name);
    setProductId(productId);
    setSize({ width: detail.widthMm, height: detail.heightMm });
    setSelectedId(null);
    setDirty(false);
    bump();
    resizeStage(detail.widthMm, detail.heightMm);
    await editorRef.current?.load(elementsRef.current, context);
  }, [bump, resizeStage]);

  const newTemplate = useCallback(async (productId = null) => {
    const { size: currentSize } = stateRef.current;
    // 新建排版时同样保持锁定的二维码：打印出来的就是这张二维码的标签
    const locked = lockRef.current;
    const targetProductId = locked ? locked.product.id : productId;
    elementsRef.current = defaultElements(currentSize.width, currentSize.height);
    ctxRef.current = buildContext(locked?.product || null, locked ? [locked.trace] : [], Boolean(locked), locked?.company || companyRef.current, languageRef.current);
    if (locked) ctxKeyRef.current = ctxKeyOf(targetProductId, locked);
    setCurrentId(null);
    setName(DEFAULT_NAME);
    setProductId(targetProductId);
    setSelectedId(null);
    setDirty(true);
    bump();
    resizeStage(currentSize.width, currentSize.height);
    await editorRef.current?.load(elementsRef.current, ctxRef.current);
  }, [bump, resizeStage]);

  /**
   * 套用版式：用整套示例元素替换画布，版式自带尺寸时（如多信息标签 60 × 45 mm）同时调整标签尺寸。
   * 示例文字需要改成自己的产品信息后再保存。
   */
  const applyLayout = useCallback(async (key) => {
    const preset = layoutPresetOf(key);
    if (!preset || !stateRef.current.editable) return;
    const proceed = await new Promise((resolve) => Modal.confirm({
      title: `套用「${preset.label}」？`,
      content: `画布上现有的元素会被整套示例内容替换${preset.size ? `，标签尺寸改为 ${preset.size.width} × ${preset.size.height} mm` : ''}。示例文字请在保存前改成自己的产品信息。`,
      okText: '套用版式',
      cancelText: '取消',
      onOk: () => resolve(true),
      onCancel: () => resolve(false),
    }));
    if (!proceed) return;
    setBusy(true);
    setBusyText('正在生成版式…');
    try {
      // 版式里的合规符号要先转成图片（与「符号图标」面板同一份数据）；个别符号取不到时跳过，不打断套用
      const sources = {};
      for (const symbol of ['ce', 'weee']) {
        const item = icons.find((icon) => icon.key === symbol);
        // 两个 await 分开写：iconToPngFile 失败时要落到同一个 catch，不能让异常跳过它
        sources[symbol] = item
          ? await iconToPngFile(item).then(fileToDataUrl).catch(() => '')
          : '';
      }
      const nextSize = preset.size || stateRef.current.size;
      elementsRef.current = sanitizeElements(preset.build(nextSize.width, nextSize.height, sources));
      setSize(nextSize);
      setSelectedId(null);
      setDirty(true);
      bump();
      resizeStage(nextSize.width, nextSize.height);
      await editorRef.current?.load(elementsRef.current, ctxRef.current);
      if (!sources.ce || !sources.weee) message.warning('部分合规符号未能载入，可从左侧「符号图标」手动插入');
    } catch {
      message.error('版式套用失败，请重试');
    } finally {
      setBusy(false);
      setBusyText('');
    }
  }, [bump, icons, resizeStage]);

  // ---- 生命周期 ----
  useEffect(() => {
    const editor = new LabelEditor(stageRef.current, {
      onChange: (model) => {
        if (!stateRef.current.editable) return;
        elementsRef.current = sanitizeElements(model);
        bump();
        setDirty(true);
      },
      onSelect: (id) => setSelectedId(id),
      onDelete: (id) => actionsRef.current.removeElement?.(id),
      onView: (next) => setView(next),
      onManualZoom: leaveFit,
    });
    editorRef.current = editor;
    editor.setSize(toPx(DEFAULT_SIZE.width), toPx(DEFAULT_SIZE.height));
    editor.setReadonly(!stateRef.current.editable);
    editor.setPreview(!stateRef.current.editable);
    return () => { editor.destroy(); editorRef.current = null; };
  }, [bump, leaveFit]);

  useEffect(() => { editorRef.current?.setReadonly(!editable); }, [editable]);

  useEffect(() => {
    const target = stageRef.current?.parentElement;
    if (!target) return undefined;
    const observer = new ResizeObserver(() => { if (fitModeRef.current) editorRef.current?.fit(); });
    observer.observe(target);
    return () => observer.disconnect();
  }, []);

  // 首次进入：按地址栏打开指定排版 / 产品（new=1 为新建）；没有指定时打开最近编辑的一个，否则给一个可以直接编辑的默认版式
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [list, productList, company] = await Promise.all([
          refreshTemplates(), api.get('/labels/products', { ...SILENT, params: { language: languageRef.current } }).catch(() => []), api.get('/labels/company', SILENT).catch(() => null),
        ]);
        if (cancelled) return;
        productsLangRef.current = languageRef.current;
        productsRef.current = productList;
        companyRef.current = company || null;
        setProducts(productList);
        // 从二维码列表进入（?trace=）：锁定这张二维码，占位符与追溯链接都按它来
        let locked = null;
        if (initial.traceId) {
          locked = await api.get(`/labels/traces/${initial.traceId}`, SILENT).catch(() => null);
          if (cancelled) return;
          if (!locked) message.info('指定的二维码不存在，已按普通方式打开排版');
        }
        lockRef.current = locked;
        setLock(locked);
        const wanted = initial.templateId && list.some((item) => item.id === initial.templateId)
          ? initial.templateId
          : (!initial.fresh ? list[0]?.id : null);
        if (wanted) await openTemplate(wanted, { productId: initial.productId }); else await newTemplate(initial.productId);
      } catch { /* 请求失败已由接口封装提示 */ } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // 地址栏跟随当前排版与产品：刷新页面或复制链接都能回到同一状态
  useEffect(() => {
    if (!ready) return;
    const params = new URLSearchParams();
    if (currentId) params.set('template', String(currentId)); else params.set('new', '1');
    if (productId) params.set('product', String(productId));
    if (lock) params.set('trace', String(lock.trace.id));
    const search = params.toString();
    if (search !== window.location.search.slice(1)) {
      window.history.replaceState(window.history.state, '', `${window.location.pathname}${search ? `?${search}` : ''}`);
    }
  }, [ready, currentId, productId, lock]);

  useEffect(() => {
    const warn = (event) => { if (stateRef.current.dirty) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  useEffect(() => { productsRef.current = products; }, [products]);

  // 预览产品或锁定的二维码变化：重新取占位符取值与追溯链接。
  // 锁定：占位符按这张二维码填充，「产品追溯链接」固定编码它的链接；未锁定：按维度取当前产品已签发的二维码。
  useEffect(() => {
    const key = ctxKeyOf(productId, lock);
    // 打开 / 新建排版时已经按同一标识直接装载过上下文，不重复加载（否则画布会闪一下）
    if (ctxKeyRef.current === key) return undefined;
    let cancelled = false;
    (async () => {
      const list = lock ? [lock.trace] : (productId ? await api.get(`/labels/products/${productId}/traces`, SILENT).catch(() => []) : []);
      if (cancelled) return;
      ctxRef.current = buildContext(
        lock?.product || productsRef.current.find((item) => item.id === productId) || null, list, Boolean(lock), lock?.company || companyRef.current,
        languageRef.current,
      );
      ctxKeyRef.current = key;
      tracesRef.current = list;
      setTraces(list);
      bump();
      loadCanvas(ctxRef.current);
    })();
    return () => { cancelled = true; };
  }, [productId, lock, bump, loadCanvas]);

  // 切换标签语言：重新取带该语言译文的产品资料（锁定二维码时连同它所属的产品一起重取），
  // 按新语言重算占位符取值并重画画布。版式本身没有变化，不算未保存的改动。
  useEffect(() => {
    // 首次进入时初始化流程已按默认语言取过数
    if (productsLangRef.current === language) return undefined;
    productsLangRef.current = language;
    let cancelled = false;
    (async () => {
      const locked = lockRef.current;
      const [list, source] = await Promise.all([
        api.get('/labels/products', { ...SILENT, params: { language } }).catch(() => null),
        locked ? api.get(`/labels/traces/${locked.trace.id}`, { ...SILENT, params: { language } }).catch(() => null) : null,
      ]);
      // 取数失败时沿用手上的资料：占位符按新语言重算，没有译文的字段回退英文、中文
      const currentLock = locked ? (source || locked) : null;
      if (cancelled) return;
      if (list) { productsRef.current = list; setProducts(list); }
      lockRef.current = currentLock;
      setLock(currentLock);
      const traces = currentLock ? [currentLock.trace] : tracesRef.current;
      ctxRef.current = buildContext(
        currentLock?.product || productsRef.current.find((item) => item.id === stateRef.current.productId) || null,
        traces, Boolean(currentLock), currentLock?.company || companyRef.current, language,
      );
      bump();
      loadCanvas();
    })();
    return () => { cancelled = true; };
  }, [language, bump, loadCanvas]);

  // ---- 排版管理 ----
  const payload = () => {
    const { name: labelName, size: labelSize } = stateRef.current;
    return {
      name: (labelName.trim() || DEFAULT_NAME).slice(0, 120),
      widthMm: labelSize.width,
      heightMm: labelSize.height,
      elements: sanitizeElements(elementsRef.current),
    };
  };

  const save = async () => {
    setBusy(true);
    try {
      const body = payload();
      if (currentId) await api.put(`/labels/${currentId}`, body);
      else setCurrentId((await api.post('/labels', body)).id);
      setDirty(false);
      setName(body.name);
      message.success('排版已保存');
      await refreshTemplates();
    } catch { /* 请求失败已由接口封装提示 */ } finally { setBusy(false); }
  };

  const copyTemplate = async () => {
    setBusy(true);
    try {
      const body = payload();
      const result = await api.post('/labels', { ...body, name: `${body.name} 副本`.slice(0, 120), elements: body.elements.map((item) => ({ ...item, id: createElementId() })) });
      await refreshTemplates();
      await openTemplate(result.id);
      message.success('已复制为新排版');
    } catch { /* 请求失败已由接口封装提示 */ } finally { setBusy(false); }
  };

  const renameTemplate = async () => {
    const labelName = renameValue.trim();
    if (!labelName) { message.warning('请输入排版名称'); return; }
    try {
      await api.put(`/labels/${currentId}`, { name: labelName });
      setName(labelName);
      setRenameOpen(false);
      await refreshTemplates();
    } catch { /* 请求失败已由接口封装提示 */ }
  };

  const removeTemplate = () => {
    Modal.confirm({
      title: '把排版移入回收站',
      content: `确定把「${name}」移入回收站吗？选用这份版式的产品在信息总览里暂时不显示标签，可在标签管理的「已删除」筛选中恢复。`,
      okText: '移入回收站', okButtonProps: { danger: true }, cancelText: '取消',
      onOk: async () => {
        try {
          await api.delete(`/labels/${currentId}`);
          message.success('排版已移入回收站');
          const list = await refreshTemplates();
          if (list.length) await openTemplate(list[0].id); else await newTemplate();
        } catch { /* 请求失败已由接口封装提示 */ }
      },
    });
  };

  // 预览产品只是页面临时状态，不算标签的改动
  const changeProduct = (value) => setProductId(value ?? null);

  /**
   * 把版式里写死的说明文字和示例内容改成占位符（识别「说明文字: 内容」的写法，如「Extinguishing agent: Water-based」）。
   * 转换后说明文字随标签语言显示，内容取当前产品与企业资料。
   * @returns 换掉的文字元素个数；0 表示版式里没有可以转换的固定文字
   */
  const placeholderizeTexts = () => {
    if (!stateRef.current.editable) return 0;
    let captions = 0;
    const changed = editorRef.current?.transformTexts((source) => {
      const result = placeholderizeText(source);
      captions += result.captions;
      return result.text;
    }) || 0;
    return { changed, captions };
  };
  // 解除锁定：回到按维度取当前产品已签发的二维码，预览产品仍是这张二维码所属的产品
  const releaseTrace = () => { lockRef.current = null; setLock(null); };

  // ---- 元素操作 ----
  const findSpot = (width, height) => {
    const offset = (elementsRef.current.length % 8) * 12 - 28;
    return {
      x: round(Math.max(0, (toPx(stateRef.current.size.width) - width) / 2 + offset)),
      y: round(Math.max(0, (toPx(stateRef.current.size.height) - height) / 2 + offset)),
    };
  };
  const addElement = (element) => {
    applyElements([...elementsRef.current, element]);
    setSelectedId(element.id);
  };
  const addText = () => {
    const width = toPx(40);
    addElement({ id: createElementId(), type: 'text', ...findSpot(width, 16), width, text: '文字', fontSize: 12, bold: false, align: 'left', color: '#000000' });
  };
  const addQrcode = () => {
    const side = toPx(15);
    // 预览产品已签发二维码（或已锁定一张二维码）时，默认让新二维码编码它的追溯链接，否则编码流水号
    addElement({ id: createElementId(), type: 'qrcode', ...findSpot(side, side), width: side, height: side, qrMode: (traces.length || lock) ? 'trace' : 'text', traceType: 'model', qrText: '{SN}' });
  };
  const addBox = () => {
    const width = toPx(20);
    const height = toPx(14);
    addElement({ id: createElementId(), type: 'box', ...findSpot(width, height), width, height, strokeWidth: 1 });
  };
  const addIcon = async (item) => {
    try {
      // 内置图标导出为 300dpi PNG，印刷足够清晰；按原始宽高比插入，宽度 10mm（图形本身不小于 6mm）
      const src = await fileToDataUrl(await iconToPngFile(item));
      const image = await new Promise((resolve, reject) => { const node = new Image(); node.onload = () => resolve(node); node.onerror = reject; node.src = src; });
      const width = toPx(10);
      const height = round((width * image.naturalHeight) / image.naturalWidth);
      // symbol 记录内置符号标识，用于限制最小尺寸
      addElement({ id: createElementId(), type: 'image', ...findSpot(width, height), width, height, src, name: item.label, symbol: item.key });
    } catch { message.error('图标插入失败，请重试'); }
  };
  const upload = async (file) => {
    const body = new FormData();
    body.append('file', file);
    try { return (await api.post('/uploads/product-image', body)).url; } catch { return null; }
  };
  const uploadImage = async (file) => {
    const url = await upload(file);
    if (!url) return;
    const side = toPx(12);
    addElement({ id: createElementId(), type: 'image', ...findSpot(side, side), width: side, height: side, src: url, name: file.name.slice(0, 80) });
  };

  const updateElement = useCallback((id, patch) => {
    applyElements(elementsRef.current.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }, [applyElements]);
  const removeElement = useCallback((id) => {
    if (!stateRef.current.editable) return;
    applyElements(elementsRef.current.filter((item) => item.id !== id));
    setSelectedId((current) => (current === id ? null : current));
  }, [applyElements]);
  const copyElement = useCallback((id) => {
    const source = elementsRef.current.find((item) => item.id === id);
    if (!source) return;
    const copy = { ...source, id: createElementId(), x: source.x + 8, y: source.y + 8 };
    applyElements([...elementsRef.current, copy]);
    setSelectedId(copy.id);
  }, [applyElements]);
  const moveLayer = useCallback((id, direction) => {
    const index = elementsRef.current.findIndex((item) => item.id === id);
    const target = direction === 'up' ? index + 1 : index - 1;
    if (index < 0 || target < 0 || target >= elementsRef.current.length) return;
    const next = [...elementsRef.current];
    [next[index], next[target]] = [next[target], next[index]];
    applyElements(next);
  }, [applyElements]);
  const selectElement = useCallback((id) => {
    setSelectedId(id);
    if (stateRef.current.editable) editorRef.current?.select(id);
  }, []);
  const replaceImage = async (id, file) => {
    const url = await upload(file);
    if (url) updateElement(id, { src: url, name: file.name.slice(0, 80) });
  };
  actionsRef.current = { removeElement };

  // ---- 视图缩放 ----
  const zoomSteps = [0.5, 0.75, 1, 1.5, 2, 3, 4];
  const zoomValue = fitMode ? 'fit' : String(zoomSteps.reduce((best, step) => (Math.abs(step - view.zoom) < Math.abs(best - view.zoom) ? step : best), zoomSteps[0]));
  const changeZoom = (value) => { if (value === 'fit') enterFit(); else editorRef.current?.zoomCentered(Number(value)); };
  const stepZoom = (factor) => editorRef.current?.zoomCentered(view.zoom * factor);

  // ---- 导出 ----
  // 大批量按 LIMITS.pdfPagesPerFile 张一段：内存里同时只放一段的图片
  const runExport = async (serials, mode) => {
    const { name: labelName, size: labelSize } = stateRef.current;
    const baseValues = ctxRef.current.values;
    const rows = serials.length ? serials.map((sn) => ({ ...baseValues, '{SN}': sn })) : [baseValues];
    const page = { widthMm: labelSize.width, heightMm: labelSize.height };
    const scope = { ...page, elements: elementsRef.current, traceUrlById: ctxRef.current.traceUrlById, traceIdByType: ctxRef.current.traceIdByType };
    const chunks = chunkList(rows);
    // 打印窗口必须在点击事件里同步打开（见 openPrintWindows），所以先开窗、后生成
    let targets = null;
    if (mode === 'print') {
      try { targets = openPrintWindows(chunks.length, page); } catch (error) { message.error(error?.message || '无法打开打印窗口'); return; }
    }
    setBusy(true);
    setBusyText(`正在生成 0 / ${rows.length}`);
    try {
      let done = 0;
      for (const [index, chunk] of chunks.entries()) {
        const part = chunks.length > 1 ? `第 ${index + 1}/${chunks.length} 部分，` : '';
        const images = await renderLabels({
          ...scope, rows: chunk,
          onProgress: (count, total) => setBusyText(`正在生成 ${part}${done + count} / ${rows.length}`),
        });
        if (mode === 'print') {
          fillPrintWindow(targets[index], images, page);
        } else {
          // 文件名带首尾流水号，方便核对有没有漏印
          const filename = serials.length
            ? batchFileName(labelName, serials[done], serials[done + images.length - 1], chunks.length > 1 ? index + 1 : null)
            : `${safeFileName(labelName)}.pdf`;
          await downloadLabelPdf(images, { ...page, filename });
          // 连续多个下载之间留点间隔，否则容易被浏览器当成恶意下载拦掉
          if (index < chunks.length - 1) await new Promise((resolve) => setTimeout(resolve, 500));
        }
        done += images.length;
      }
      if (mode !== 'print') message.success(`已导出 ${done} 张标签`);
      setBatchOpen(false);
    } catch (error) {
      targets?.forEach((target) => target.close());
      message.error(error?.message || '导出失败，请重试');
    } finally {
      setBusy(false);
      setBusyText('');
    }
  };

  const elements = elementsRef.current;
  return {
    templates, products, currentId, name, productId, size, traces, lock, releaseTrace, selectedId, dirty, busy, busyText,
    batchOpen, setBatchOpen, renameOpen, setRenameOpen, renameValue, setRenameValue,
    view, fitMode, zoomValue, changeZoom, stepZoom,
    language, setLanguage, placeholderizeTexts, preview, changePreview,
    elements, editable, ctx: ctxRef.current, stageRef,
    usesSn: elements.some((item) => (item.type === 'text' && item.text.includes('{SN}'))
      || (item.type === 'qrcode' && item.qrMode === 'text' && item.qrText.includes('{SN}'))),
    save, copyTemplate, renameTemplate, removeTemplate, changeProduct,
    switchTo, openTemplate, newTemplate, applySize, applyLayout,
    addText, addQrcode, addBox, addIcon, uploadImage,
    updateElement, removeElement, copyElement, moveLayer, selectElement, replaceImage,
    runExport,
  };
}
