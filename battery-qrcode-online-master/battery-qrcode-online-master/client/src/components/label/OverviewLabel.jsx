import React, { useEffect, useState } from 'react';
import api from '../../api';
import { labelLanguageOf, labelValues } from '../../../../shared/labelModel.js';

// 实时预览里每次输入都会换一份数据：稍等片刻再渲染，避免连续重画标签
const PREVIEW_DEBOUNCE = 200;

/**
 * 公开档案「信息总览」里的产品标签：标签打开了「展示在信息总览」时，由浏览器按该产品的信息渲染成图片。
 * 渲染依赖 fabric 画布库（约 300KB），只在真正需要展示时才加载；取不到就不显示，不影响页面其它内容。
 *
 * 公开页只传 token：版式和占位符取值都由公开接口下发（只含已发布的内容）。
 * 后台预览另传 templateId（表单当前选的版式，可能还没保存）、product、company：
 * 版式按这个 id 取，占位符取值按预览里正在编辑的产品信息计算，所以不保存也能看到效果。
 *
 * language：标签的语言。公开页跟随页面当前语言，后台预览跟随预览的语言选择：
 * 占位符按当前页面手里的产品资料（已带该语言的译文）和企业资料计算，切换语言时标签随之重新渲染。
 * 标签只支持中文和英文：页面切到其它语言时标签显示中文。
 *
 * fill：标签铺满所在卡片的宽度（卡片主题用）；不传时按标签的实际尺寸显示。
 * 重新渲染期间先保留上一张图片，避免输入时标签一闪一闪。
 */
export default function OverviewLabel({ token, templateId = null, product = null, company = null, language = 'zh', fill = false }) {
  const [rendered, setRendered] = useState({ src: '', widthMm: 60 });
  const lang = labelLanguageOf(language);

  useEffect(() => {
    let cancelled = false;
    let timer = null;
    const render = async () => {
      try {
        const data = templateId
          ? await api.get(`/products/preview/label?templateId=${templateId}${Number(product?.id) > 0 ? `&productId=${product.id}` : ''}`, { silent: true })
          : await api.get(`/public/trace/${token}/label`, { silent: true });
        // 公开接口下发的 values 是中文取值，只在没有产品资料可用时兜底；否则按标签的语言重新计算
        const values = templateId || product ? labelValues(product, '', company, lang) : data.values;
        const { renderLabelPng } = await import('../../label/labelCanvas.js');
        const png = await renderLabelPng(data.elements, { ...data, values, dpi: 300 });
        if (!cancelled) setRendered({ src: png, widthMm: data.widthMm });
      } catch { /* 没有可展示的标签，或渲染失败：不显示 */ }
    };
    if (templateId) timer = setTimeout(() => { void render(); }, PREVIEW_DEBOUNCE);
    else void render();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [token, templateId, product, company, lang]);

  if (!rendered.src) return null;
  return (
    <figure className={`trace-overview-label${fill ? ' trace-overview-label-fill' : ''}`}>
      <img src={rendered.src} alt="产品标签" style={fill ? undefined : { width: `${rendered.widthMm}mm`, maxWidth: '100%', height: 'auto' }} />
    </figure>
  );
}
