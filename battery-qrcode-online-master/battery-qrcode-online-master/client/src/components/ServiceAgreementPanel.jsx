import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, Checkbox, Form, Input, InputNumber, Modal, Radio, Select, Space, Tag, message } from 'antd';
import { CrownOutlined, FileProtectOutlined, PrinterOutlined, SafetyCertificateOutlined } from '@ant-design/icons';
import api from '../api';
import { useApp } from '../store';
import SignaturePad from './SignaturePad';
import PaymentProofPanel, { PaymentMethodsPanel } from './PaymentProofPanel';
import {
  AGREEMENT_REVIEW_STATUS_LABELS, CUSTOM_DURATION_UNITS, CUSTOM_PLAN_CODE, CUSTOM_PLAN_NAME,
  agreementDocument, agreementTitle, buildCustomPlan, buildServiceAgreement,
} from '../../../shared/serviceAgreement.js';
import './serviceAgreement.css';

const formatTime = (value) => (value ? String(value).replace('T', ' ').slice(0, 16) : '');
const money = (price) => (Number(price) > 0 ? `${Number(price).toLocaleString('zh-CN')} 元 / ` : '');
const REVIEW_TAG_COLOR = { pending: 'orange', approved: 'green', rejected: 'red' };
const CUSTOM_PRICE_MAX = 9999999.99;
const CUSTOM_DURATION_MAX = 999;
const EMPTY_CUSTOM = { price: null, durationValue: null, durationUnit: '个月' };
/** 已购买套餐的定价拆成「价格 + 期限数量 + 期限单位」，作为协议价格输入框的初始值（套餐 unit 形如「1 年」）。 */
const customFromPlan = (plan) => {
  const [durationValue, durationUnit] = String(plan?.unit || '').split(' ');
  return {
    price: Number(plan?.price) || 0,
    durationValue: CUSTOM_DURATION_UNITS.includes(durationUnit) ? Number(durationValue) : null,
    durationUnit: CUSTOM_DURATION_UNITS.includes(durationUnit) ? durationUnit : '个月',
  };
};

/**
 * 打开独立窗口打印协议；在打印对话框里选择「另存为 PDF」即可下载。
 * 网页标题就是另存时的默认文件名：未签署带当天日期，已签署带签署日期。
 */
export function printAgreement(html, signedAt) {
  const target = window.open('', '_blank');
  if (!target) { message.error('浏览器拦截了打印窗口，请允许本站弹出窗口后重试'); return; }
  target.document.open();
  target.document.write(agreementDocument(html, agreementTitle(signedAt)));
  target.document.close();
  target.focus();
  setTimeout(() => target.print(), 300);
}

/**
 * 已签署协议的正文（内嵌框架隔离样式，不执行任何脚本）。
 * active 为弹窗是否可见：iframe 在弹窗隐藏（display:none）期间，浏览器可能丢弃 srcdoc 文档；
 * 再次打开时如果正文没变，React 不会重写 srcDoc，内容区就会一直空白。
 * 每次从隐藏变为可见后显式重写一次 srcDoc，强制重新加载正文；正文变化仍由 srcDoc 属性即时生效。
 */
export function AgreementFrame({ html, height = '62vh', active = true }) {
  const frameRef = useRef(null);
  const htmlRef = useRef(html);
  htmlRef.current = html;
  const doc = useMemo(() => agreementDocument(html), [html]);
  useEffect(() => {
    if (!active) return undefined;
    // 等弹窗展开动画结束、iframe 真正进入布局树后再重写
    const timer = setTimeout(() => {
      const frame = frameRef.current;
      if (frame && htmlRef.current) frame.srcDoc = agreementDocument(htmlRef.current);
    }, 350);
    return () => clearTimeout(timer);
  }, [active]);
  return <iframe ref={frameRef} className="ag-frame" title="服务购买协议" sandbox="" srcDoc={doc} style={{ height }} />;
}

/** 「成员与企业」里的套餐与服务协议：查看当前套餐，在线签署服务购买协议，打印 / 下载已签协议。 */
export default function ServiceAgreementPanel() {
  const { company, user } = useApp();
  const [data, setData] = useState(null);
  const [signForm] = Form.useForm();
  const [signOpen, setSignOpen] = useState(false);
  const [signing, setSigning] = useState(false);
  const agreed = Form.useWatch('agreed', signForm);
  const [viewing, setViewing] = useState(null);
  const [selectedPlan, setSelectedPlan] = useState(null);
  // 自定义套餐（未购买套餐时可选）：签署人自填价格与服务期限
  const [custom, setCustom] = useState(EMPTY_CUSTOM);
  const [signerName, setSignerName] = useState('');
  // 甲方在线手写的电子签名（PNG data URL），没有书写时为空
  const [signature, setSignature] = useState('');
  // 每次打开签署弹窗都换一把钥匙，强制正文框架重新挂载，避免复用隐藏过的 iframe
  const [signFrameKey, setSignFrameKey] = useState(0);

  const load = useCallback(async () => {
    if (!company?.id) return;
    try { setData(await api.get(`/companies/${company.id}/agreement`)); } catch { /* 请求失败已由接口封装提示 */ }
  }, [company?.id]);
  useEffect(() => { load(); }, [load]);
  // 弹窗关闭即销毁表单，每次重新打开都需要重新勾选「已阅读并同意」
  useEffect(() => { if (signOpen) signForm.resetFields(); }, [signOpen, signForm]);

  // 价格、在线签约与付费凭证仅企业创建人可见可操作（后端按角色裁剪并下发，前端仅按此口径渲染）
  const canViewPrice = Boolean(data?.canViewPrice);
  const canSign = Boolean(data?.canSign);

  // 已购买套餐、但该套餐还没签过协议（套餐先于协议开通）：协议里的价格与服务期限可按实际成交调整
  const purchasedEditable = Boolean(data?.plan?.purchased)
    && !data?.agreements?.some((item) => item.planCode === data.plan.code);

  const openSign = () => {
    const plan = data?.plan || {};
    const first = plan.purchased ? plan : (data?.plans?.[0] || null);
    setSelectedPlan(first);
    setCustom(plan.purchased && purchasedEditable ? customFromPlan(plan) : EMPTY_CUSTOM);
    setSignerName(user?.name || '');
    setSignature('');
    setSignFrameKey((value) => value + 1);
    setSignOpen(true);
  };

  const isCustom = selectedPlan?.code === CUSTOM_PLAN_CODE;
  const pickPlan = (code) => {
    if (code === CUSTOM_PLAN_CODE) setSelectedPlan({ code: CUSTOM_PLAN_CODE, name: CUSTOM_PLAN_NAME });
    else setSelectedPlan(data?.plans?.find((item) => item.code === code) || null);
  };

  // 签署前的协议预览：与服务器使用同一份模板，内容随所选套餐、填写的信息和手写签名变化；
  // 同时生成一份线下签署打印版（签名与日期留空，供打印后手工签署）
  // 协议价格输入框：未购买套餐选「自定义」，或已购买套餐但尚未签过协议时显示
  const priceEditable = isCustom || (Boolean(selectedPlan?.purchased) && purchasedEditable);

  // edited：输入框里的价格与服务期限，填得不合法时为 null
  const { previewHtml, offlineHtml, edited } = useMemo(() => {
    const edited = priceEditable ? buildCustomPlan(custom) : null;
    // 价格可调时要等价格与服务期限都填合法后才能生成协议
    const plan = !priceEditable ? selectedPlan
      : isCustom ? edited
        // 已购买套餐只调价格与服务期限，套餐代码、名称保持不变
        : (edited ? { code: selectedPlan.code, name: selectedPlan.name, price: edited.price, unit: edited.unit } : null);
    if (!plan) return { previewHtml: '', offlineHtml: '', edited: null };
    const base = {
      customer: {
        name: company?.name, address: company?.address, contactPerson: company?.contact_person, phone: company?.phone, email: company?.email,
      },
      plan,
      // 对公收款账户：该企业被允许查看时才出现在协议里
      bankAccount: company?.bankAccount || null,
    };
    return {
      previewHtml: buildServiceAgreement({ ...base, signing: { signerName, signature, signedAt: new Date() } }).html,
      offlineHtml: buildServiceAgreement({ ...base, signing: { offline: true } }).html,
      edited,
    };
  }, [priceEditable, isCustom, selectedPlan, custom, signerName, signature, company?.name, company?.address, company?.contact_person, company?.phone, company?.email, company?.bankAccount]);

  const sign = async () => {
    if (!selectedPlan) { message.warning('请选择套餐'); return; }
    if (priceEditable && !edited) { message.warning('请填写正确的协议价格与服务期限'); return; }
    if (!signerName.trim()) { message.warning('请填写签署人姓名'); return; }
    if (!signature) { message.warning('请在线手写签名'); return; }
    setSigning(true);
    try {
      await api.post(`/companies/${company.id}/agreement`, {
        planCode: selectedPlan.code, custom: priceEditable ? custom : undefined, signerName: signerName.trim(), signature,
      });
      message.success('协议已提交，待后台审核；审核通过后加盖电子章');
      setSignOpen(false);
      await load();
    } catch { /* 请求失败已由接口封装提示 */ } finally { setSigning(false); }
  };

  const fetchAgreement = (id) => api.get(`/companies/${company.id}/agreement/${id}`, { silent: true });
  const view = async (item) => {
    try { setViewing(await fetchAgreement(item.id)); } catch { message.error('协议读取失败，请重试'); }
  };
  const printItem = async (item) => {
    if (item.reviewStatus !== 'approved') { message.warning('协议尚未审核通过，暂不能打印盖章版'); return; }
    try {
      const detail = await fetchAgreement(item.id);
      if (detail.reviewStatus !== 'approved') { message.warning('协议尚未审核通过，暂不能打印盖章版'); return; }
      printAgreement(detail.html, item.signedAt);
    } catch { message.error('协议读取失败，请重试'); }
  };

  if (!company) return null;
  const plan = data?.plan || {};
  const statusTag = plan.purchased
    ? <Tag color="green">生效中</Tag>
    : (plan.code ? <Tag color={plan.active ? 'blue' : 'red'}>{plan.active ? '当前套餐' : '已到期'}</Tag> : <Tag>未购买套餐</Tag>);

  return (
    <div className="ag-panel">
      <div className="panel company-profile">
        <div className="panel-heading"><div><h2><CrownOutlined /> 当前套餐</h2><p>企业当前购买的服务套餐与有效期；服务协议签署后需后台审核，通过后才能查看和打印带电子章版本。</p></div></div>
        {data ? (
          <div className="ag-facts">
            <div className="ag-fact"><span>套餐</span><b>{plan.name}</b>{statusTag}</div>
            <div className="ag-fact"><span>到期时间</span><b>{plan.expiresAt ? formatTime(plan.expiresAt) : '长期有效'}</b></div>
            <div className="ag-fact">
              <span>高级功能加购</span>
              <b>{data.premium.active ? `生效中，${formatTime(data.premium.expiresAt)} 到期` : (data.premium.expiresAt ? `已到期（${formatTime(data.premium.expiresAt)}）` : '未加购')}</b>
            </div>
          </div>
        ) : <p className="muted">正在加载…</p>}
        {data?.planGroup && (
          <Alert
            type="info" showIcon className="ag-alert"
            message={data.planGroup.members.length > 1 ? '与其它公司共享套餐' : '已加入套餐共享组'}
            description={`本公司${data.planGroup.members.some((item) => item.isPrimary && item.id === company.id) ? '是主公司' : '不是主公司'}，共享组内公司：${data.planGroup.members.map((item) => `${item.name}${item.isPrimary ? '（主公司）' : ''}`).join('、')}。套餐、到期时间与高级功能在组内保持一致，改主公司套餐会同步到全部成员；共享组由系统管理员配置，如有调整请联系平台。`}
          />
        )}
      </div>

      <div className="panel company-profile">
        <div className="panel-heading">
          <div><h2><FileProtectOutlined /> 服务购买协议</h2><p>{canViewPrice
            ? '甲方在线手写签名后提交，平台审核通过才加盖乙方电子章；审核通过后可在下方查看、打印或下载，未通过的可按审核意见重新签署。签署弹窗里也提供线下签署打印版（签名与日期留空，不含电子章）。'
            : '服务购买协议、套餐价格与付费凭证仅企业创建人可见，请联系创建人签署或续费。'}</p></div>
          {canSign && <Button type="primary" icon={<SafetyCertificateOutlined />} onClick={openSign}>{data.latest ? '重新签署' : '在线签署协议'}</Button>}
        </div>
        {canViewPrice && !plan.purchased && !data?.latest && (
          <Alert
            type="info" showIcon className="ag-alert"
            message="当前没有购买套餐"
            description="可以先选择套餐并签署协议，协议里的套餐、费用与服务期限会按所选套餐生成。"
          />
        )}
        {canViewPrice && data?.latest && data.latest.reviewStatus !== 'approved' && (
          <Alert
            type="warning" showIcon className="ag-alert"
            message={data.latest.reviewStatus === 'rejected' ? '最近一份协议未通过审核' : '最近一份协议待后台审核'}
            description={data.latest.reviewStatus === 'rejected'
              ? `驳回原因：${data.latest.reviewRemark || '请核对协议信息后重新签署'}。审核未通过前不会加盖电子章。`
              : '签署记录已提交，管理员核对通过后才会加盖电子章；期间可查看协议内容，但不能打印盖章版。'}
          />
        )}
        {canViewPrice && data?.agreements?.length ? (
          <table className="ag-table">
            <thead><tr><th>协议编号</th><th>套餐</th><th>签署人</th><th>签署时间</th><th>审核状态</th><th>操作</th></tr></thead>
            <tbody>
              {data.agreements.map((item) => (
                <tr key={item.id}>
                  <td>{item.agreementNo}</td>
                  <td>{item.planCode === CUSTOM_PLAN_CODE ? `${item.planName}（${Number(item.planPrice) > 0 ? `${Number(item.planPrice).toLocaleString('zh-CN')} 元 / ` : '免费 / '}${item.planUnit}）` : item.planName}</td>
                  <td>{item.signerName}</td>
                  <td>{formatTime(item.signedAt)}</td>
                  <td><Tag color={REVIEW_TAG_COLOR[item.reviewStatus] || 'orange'}>{AGREEMENT_REVIEW_STATUS_LABELS[item.reviewStatus] || '待审核'}</Tag></td>
                  <td>
                    <Space>
                      <Button size="small" onClick={() => view(item)}>查看</Button>
                      <Button size="small" icon={<PrinterOutlined />} disabled={item.reviewStatus !== 'approved'} onClick={() => printItem(item)}>打印盖章版</Button>
                    </Space>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (data && canViewPrice && <p className="muted">尚未签署服务购买协议。</p>)}
        {!data && <p className="muted">正在加载…</p>}
      </div>

      {/* 付款方式：微信 / 支付宝收款码 + 对公转账（账户未公开时显示申请说明）。收款方式本身不含价格，企业内成员可查看 */}
      <PaymentMethodsPanel canUploadProof={canSign} />

      {/* 付费凭证：套餐定价与实付金额仅企业创建人可见可操作（接口同样限制） */}
      {canViewPrice && <PaymentProofPanel plans={data?.plans || []} />}

      <Modal
        title="在线签署服务购买协议" open={signOpen} onCancel={() => setSignOpen(false)} width={960} destroyOnHidden
        footer={(
          <div className="ag-modal-footer">
            <Button icon={<PrinterOutlined />} disabled={!offlineHtml} onClick={() => printAgreement(offlineHtml)}>
              打印 / 另存为 PDF（线下签署）
            </Button>
            <Space>
              <Button onClick={() => setSignOpen(false)}>取消</Button>
              <Button type="primary" loading={signing} disabled={!agreed} onClick={sign}>同意并签署</Button>
            </Space>
          </div>
        )}
      >
        <Form form={signForm} layout="vertical" initialValues={{ agreed: false }}>
          {!plan.purchased && (
            <Form.Item label="选择套餐" extra="当前没有购买套餐，请选择要购买的套餐，协议内容会按所选套餐生成；标准套餐都不合适时可选自定义，自行填写价格与服务期限。">
              <Radio.Group value={selectedPlan?.code} onChange={(event) => pickPlan(event.target.value)}>
                {(data?.plans || []).map((item) => (
                  <Radio key={item.code} value={item.code}>{item.name}（{money(item.price)}{item.unit}）</Radio>
                ))}
                <Radio value={CUSTOM_PLAN_CODE}>自定义（自填价格与服务期限）</Radio>
              </Radio.Group>
            </Form.Item>
          )}
          {priceEditable && (
            <Form.Item
              label={isCustom ? '自定义套餐' : '协议价格与服务期限'} required className="ag-custom-fields"
              extra={isCustom
                ? '价格单位为人民币元（含税）；服务期限按「数量 + 单位」写入协议第二、三条。'
                : `当前套餐「${plan.name}」已开通但尚未签署协议：套餐本身不变，协议里的价格与服务期限可按实际成交填写（已预填套餐定价）。`}
            >
              <Space wrap>
                <InputNumber
                  min={0} max={CUSTOM_PRICE_MAX} precision={2} value={custom.price} disabled={signing}
                  placeholder="价格（元）" style={{ width: 190 }} addonAfter="元（含税）"
                  onChange={(value) => setCustom((prev) => ({ ...prev, price: value }))}
                />
                <Space.Compact>
                  <InputNumber
                    min={1} max={CUSTOM_DURATION_MAX} precision={0} value={custom.durationValue} disabled={signing}
                    placeholder="服务期限" style={{ width: 130 }}
                    onChange={(value) => setCustom((prev) => ({ ...prev, durationValue: value }))}
                  />
                  <Select
                    value={custom.durationUnit} disabled={signing} style={{ width: 96 }}
                    options={CUSTOM_DURATION_UNITS.map((unit) => ({ value: unit, label: unit }))}
                    onChange={(value) => setCustom((prev) => ({ ...prev, durationUnit: value }))}
                  />
                </Space.Compact>
              </Space>
            </Form.Item>
          )}
          {plan.purchased && (
            <p className="form-hint">按当前套餐「{plan.name}」签署{purchasedEditable ? '' : '，价格与服务期限按套餐定价'}。</p>
          )}
          <Form.Item label="签署人姓名" required extra="仅用于平台内的签署记录；协议落款处只显示下方的手写签名。">
            <Input value={signerName} maxLength={80} onChange={(event) => setSignerName(event.target.value)} placeholder="请输入姓名" />
          </Form.Item>
          <Form.Item label="在线电子签名" required extra="用鼠标或手指在下方写出您的签名，签署后会显示在协议的甲方落款处。">
            <SignaturePad key={signOpen ? 'signing' : 'idle'} onChange={setSignature} disabled={signing} />
          </Form.Item>
          {priceEditable && !previewHtml
            ? <p className="form-hint">填写正确的价格与服务期限后，这里会生成对应的协议正文。</p>
            : <AgreementFrame key={signFrameKey} html={previewHtml} height="36vh" active={signOpen} />}
          <p className="form-hint">提交后由平台后台审核，审核通过才会加盖乙方电子章；预览与线下签署版不含电子章。</p>
          <Form.Item name="agreed" valuePropName="checked" style={{ marginTop: 12 }}>
            <Checkbox>我已阅读并同意以上《服务购买协议》，确认以电子方式签署。</Checkbox>
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={viewing ? `服务购买协议 · ${viewing.agreementNo || ''}` : ''} open={Boolean(viewing)} onCancel={() => setViewing(null)}
        width={960} footer={(
          <>
            <Button onClick={() => setViewing(null)}>关闭</Button>
            <Button icon={<PrinterOutlined />} disabled={viewing?.reviewStatus !== 'approved'} onClick={() => printAgreement(viewing?.html || '', viewing?.signedAt)}>打印 / 另存为 PDF</Button>
          </>
        )}
      >
        {viewing?.signerName && <p className="muted">签署人：{viewing.signerName}　签署时间：{formatTime(viewing.signedAt)}</p>}
        {viewing && <p className="muted">审核状态：<Tag color={REVIEW_TAG_COLOR[viewing.reviewStatus] || 'orange'}>{AGREEMENT_REVIEW_STATUS_LABELS[viewing.reviewStatus] || '待审核'}</Tag>{viewing.reviewStatus === 'rejected' && `　驳回原因：${viewing.reviewRemark || '请核对后重新签署'}`}</p>}
        {viewing?.reviewStatus !== 'approved' && <Alert type="warning" showIcon className="ag-alert" message="该协议尚未加盖乙方电子章，不能作为盖章版打印或下载。" />}
        {viewing?.html && <AgreementFrame key={viewing.id} html={viewing.html} active={Boolean(viewing)} />}
      </Modal>
    </div>
  );
}
