import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRightOutlined, CheckOutlined, EnvironmentOutlined, GlobalOutlined, MailOutlined, PhoneOutlined } from '@ant-design/icons';
import { landingText } from '../i18n/landing';
import SelectMenu from './SelectMenu';
import alipayPaymentQr from '../assets/payment/alipay.jpg';
import wechatPaymentQr from '../assets/payment/wechat.jpg';
import wechatConsultQr from '../assets/payment/wechat-consult.jpg';
import wechatCustomerServiceQr from '../assets/payment/wechat-customer-service.png';
import { PLAN_DISPLAY } from '../../../shared/billing.js';

const assetUrl = (path) => /^https?:\/\//.test(String(path)) ? String(path) : `${import.meta.env.BASE_URL}${String(path).replace(/^\/+/, '')}`;
const alipayPaymentUrl = assetUrl(alipayPaymentQr);
const wechatPaymentUrl = assetUrl(wechatPaymentQr);
const wechatConsultUrl = assetUrl(wechatConsultQr);
const wechatCustomerServiceUrl = assetUrl(wechatCustomerServiceQr);

const plans = PLAN_DISPLAY;

export function Pricing({ onSelect, lang = 'zh' }) {
  const tt = (text) => landingText(lang, text);
  return <section className="landing-section landing-pricing" id="pricing"><div className="landing-container">
    <div className="landing-section-heading centered"><div><span className="landing-overline">SIMPLE PRICING</span><h2>{tt('先免费体验，')}<br />{tt('再选择适合的使用周期。')}</h2></div><p>{tt('新注册企业默认获得 7 天免费试用。付费提供包月、包年、三年和五年方案，功能清晰，无隐藏套餐。')}</p></div>
    <div className="landing-pricing-grid">{plans.map((plan) => <article className={`landing-price-card${plan.id === 'five_year' ? ' featured' : ''}${plan.id === 'trial' ? ' trial' : ''}`} key={plan.id}>
      {plan.badge && <span className="landing-price-badge">{tt(plan.badge)}</span>}<h3>{tt(plan.name)}</h3>
      <div className="landing-price">{plan.price !== '免费' && <small>¥</small>}<strong>{tt(plan.price)}</strong><span>{tt(plan.unit)}</span></div><p className="landing-price-note">{tt(plan.note)}</p>
      <ul>{plan.features.map((item) => <li key={item}><CheckOutlined />{tt(item)}</li>)}</ul>
      {plan.id === 'trial' ? <Link to="/login?mode=register" className="landing-price-button primary">{tt('立即试用')} <ArrowRightOutlined /></Link> : <a href="#contact" className={`landing-price-button${plan.id === 'five_year' ? ' primary' : ''}`} onClick={(event) => { event.preventDefault(); onSelect(plan.id); }}>{tt('立即开通')} <ArrowRightOutlined /></a>}
    </article>)}</div>
    <p className="landing-pricing-footer">{tt('试用用于功能体验，不构成产品合规认证。试用到期后已发布的公开档案、二维码与附件暂停访问，开通会员后自动恢复；开通会员的企业，会员到期后公开档案、二维码与附件仍可正常访问，您仍可登录查看产品，但产品信息转为只读，不能新增或修改产品，续费后自动恢复编辑。')}</p>
  </div></section>;
}

export function Contact({ plan = 'trial', lang = 'zh' }) {
  const [form, setForm] = useState({ company: '', contact: '', message: '', website: '' });
  const [selectedPlan, setSelectedPlan] = useState(plan);
  const [paymentMethod, setPaymentMethod] = useState('wechat');
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);
  useEffect(() => setSelectedPlan(plan), [plan]);
  const tt = (text) => landingText(lang, text);
  const currentPlan = plans.find((item) => item.id === selectedPlan) || plans[0];
  const isPaidPlan = selectedPlan !== 'trial';
  const payment = {
    wechat: { name: '微信支付', url: wechatPaymentUrl, alt: '微信扫码付款收款码', width: 796, hint: '打开微信“扫一扫”付款' },
    alipay: { name: '支付宝', url: alipayPaymentUrl, alt: '支付宝扫码付款收款码', width: 720, hint: '打开支付宝“扫一扫”付款' },
    offline: { name: '线下对公付款', url: wechatConsultUrl, alt: '线下对公付款微信联系方式二维码', width: 850, hint: '微信扫码，添加好友咨询' },
  }[paymentMethod];
  const isOfflineConsult = paymentMethod === 'offline';
  const update = (key) => (event) => setForm((value) => ({ ...value, [key]: event.target.value }));
  const changePlan = (planId) => setSelectedPlan(planId);
  const submit = async (event) => {
    event.preventDefault(); setSubmitting(true); setResult(null);
    try {
      const response = await fetch('/api/public/contact', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...form, plan: selectedPlan, paymentMethod: isPaidPlan ? paymentMethod : '' }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(lang === 'en' ? tt('提交失败，请稍后重试或直接致电。') : data.message || tt('提交失败，请稍后重试或直接致电。'));
      setResult({ type: 'success', text: tt('提交成功，我们会尽快与您联系。') });
      setForm({ company: '', contact: '', message: '', website: '' });
    } catch (error) { setResult({ type: 'error', text: error.message || tt('网络异常，请稍后重试。') }); }
    finally { setSubmitting(false); }
  };
  return <section className="landing-section landing-contact" id="contact"><div className="landing-container">
    <div className="landing-section-heading centered"><div><span className="landing-overline">CONTACT US</span><h2>{tt('让我们一起建立可信的电池数字档案。')}</h2></div><p>{tt('预约演示、开通会员或咨询企业合作，留下信息即可联系硬蚂团队。')}</p></div>
    <div className="landing-contact-grid"><div className="landing-contact-info"><h3>{tt('联系我们')}</h3><p>{tt('无论是技术咨询、方案演示还是商务合作，都欢迎与我们联系。')}</p>
      <div className="landing-contact-items"><div><PhoneOutlined /><span><small>{tt('联系电话')}</small><a href="tel:13533164369">135-3316-4369</a></span></div><div><MailOutlined /><span><small>{tt('电子邮箱')}</small><a href="mailto:441929786@qq.com">441929786@qq.com</a></span></div><div><EnvironmentOutlined /><span><small>{tt('公司地址')}</small><b>{tt('深圳市宝安区西乡街道固兴社区固成一路38号固戍华庭')}</b></span></div><div><GlobalOutlined /><span><small>{tt('公司官网')}</small><a href="https://www.inmark-tech.com" target="_blank" rel="noreferrer">www.inmark-tech.com</a></span></div></div>
      <div className="landing-contact-company">{tt('硬蚂数字科技（深圳）有限公司')}</div>
      <figure className="landing-contact-service"><img src={wechatCustomerServiceUrl} alt={tt('硬蚂客服微信二维码')} width={738} height={744} decoding="async" /><figcaption><strong>{tt('客服微信')}</strong><span>{tt('扫码添加客服，咨询产品、方案开通与续期。')}</span></figcaption></figure>
    </div>
    <form className="landing-contact-form" onSubmit={submit}><div className="landing-contact-form-row"><label>{tt('公司名称')} *<input type="text" maxLength={190} placeholder={tt('您所在的公司')} value={form.company} onChange={update('company')} required /></label><label>{tt('电话 / 邮箱')} *<input type="text" maxLength={190} placeholder={tt('您的联系方式')} value={form.contact} onChange={update('contact')} required /></label></div>
      <label>{tt('意向方案')}<SelectMenu value={selectedPlan} onChange={changePlan} ariaLabel={tt('意向方案')} placeholder={tt('请选择意向方案')} options={[
        { value: 'trial', label: tt('免费试用 7 天') },
        { value: 'monthly', label: tt('包月会员 · 400 元/月') },
        { value: 'yearly', label: tt('包年会员 · 4,000 元/年') },
        { value: 'three_year', label: tt('三年会员 · 10,000 元/3 年') },
        { value: 'five_year', label: tt('五年会员 · 12,000 元/5 年') },
      ]} /></label>
      {isPaidPlan && <fieldset className="landing-contact-payment"><legend>{tt('开通方式（可选）')}</legend>
        <div className="landing-contact-payment-summary"><span>{tt(currentPlan.name)}</span><strong>¥{currentPlan.price}</strong></div>
        <div className="landing-contact-payment-options"><label className={paymentMethod === 'wechat' ? 'active' : ''}><input type="radio" name="paymentMethod" value="wechat" checked={paymentMethod === 'wechat'} onChange={(event) => setPaymentMethod(event.target.value)} />{tt('微信支付')}</label><label className={paymentMethod === 'alipay' ? 'active' : ''}><input type="radio" name="paymentMethod" value="alipay" checked={paymentMethod === 'alipay'} onChange={(event) => setPaymentMethod(event.target.value)} />{tt('支付宝')}</label><label className={paymentMethod === 'offline' ? 'active' : ''}><input type="radio" name="paymentMethod" value="offline" checked={paymentMethod === 'offline'} onChange={(event) => setPaymentMethod(event.target.value)} />{tt('线下对公付款')}</label></div>
        {payment ? <div className="landing-contact-payment-detail"><div><strong>{tt(isOfflineConsult ? '微信扫码，添加好友咨询开通' : '请务必在付款备注中填写公司名称')}</strong><p>{isOfflineConsult ? tt('请备注公司名称和意向方案，我们将协助确认方案及开通流程。') : lang === 'en' ? `Payment note: ${form.company || 'your company name'}` : `付款备注：${form.company || '您的公司名称'}`}</p><p>{isOfflineConsult ? tt('也可以直接提交本表单，留下联系方式后由硬蚂团队与您联系。') : lang === 'en' ? `After paying with ${tt(payment.name)}, submit this form. Our administrator will verify your company and payment before activation or renewal. Static QR codes do not change service status automatically.` : `使用${payment.name}扫码付款后，请提交本表单。管理员核实公司名称和付款凭证后开通或续期，静态收款码不会自动变更服务状态。`}</p></div><figure><img src={payment.url} alt={tt(payment.alt)} width={payment.width} height={1080} decoding="async" /><figcaption>{tt(payment.hint)}</figcaption></figure></div> : <p className="landing-contact-payment-hint">{lang === 'en' ? 'Choose WeChat Pay, Alipay or offline bank transfer.' : '请选择微信支付、支付宝或线下对公付款。'}</p>}
      </fieldset>}
      <label>{tt('需求说明')}<textarea rows={4} maxLength={5000} placeholder={tt('简单描述您的需求；如已付款，可注明付款时间和金额')} value={form.message} onChange={update('message')} /></label>
      <label className="landing-contact-hp" aria-hidden="true">{tt('网站')}<input tabIndex={-1} autoComplete="off" value={form.website} onChange={update('website')} /></label>
      <button type="submit" className="landing-contact-submit" disabled={submitting}>{submitting ? tt('提交中…') : tt('提交咨询')}{!submitting && <ArrowRightOutlined />}</button>
      {result && <p className={`landing-contact-result ${result.type}`} role="status">{result.text}</p>}
    </form></div>
  </div></section>;
}
