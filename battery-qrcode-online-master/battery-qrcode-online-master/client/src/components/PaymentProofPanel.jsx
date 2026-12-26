import React, { useCallback, useEffect, useState } from 'react';
import { Button, Image, Input, InputNumber, Modal, Segmented, Select, Table, Tag, Typography, Upload, message } from 'antd';
import { UploadOutlined, WalletOutlined } from '@ant-design/icons';
import api from '../api';
import { useApp } from '../store';
import { hasBankAccount } from '../../../shared/serviceAgreement.js';
// 收款码与客服微信：和官网首页「联系我们」用的是同一批图片
import wechatPaymentQr from '../assets/payment/wechat.jpg';
import alipayPaymentQr from '../assets/payment/alipay.jpg';
import wechatCustomerServiceQr from '../assets/payment/wechat-customer-service.png';

// 平台联系方式，与官网首页一致
const PLATFORM_PHONE = '13533164369';
const PLATFORM_EMAIL = '441929786@qq.com';

/**
 * 对公收款账户：三项都可一键复制。
 * bankAccount 来自服务端（系统管理员在「系统管理 → 企业管理」里为该企业开启后才会下发）；未开启时企业看不到，账户信息也不在前端代码里。
 */
export function BankAccountInfo({ bankAccount }) {
  if (!hasBankAccount(bankAccount)) return null;
  const rows = [['账户名称', bankAccount.accountName], ['账户号码', bankAccount.accountNumber], ['开户银行', bankAccount.bankName]];
  return <dl className="proof-bank">
    <dt>对公收款账户</dt>
    {rows.map(([label, value]) => (
      <div key={label}><dt>{label}</dt><dd><Typography.Text copyable={{ text: value, tooltips: ['复制', '已复制'] }}>{value}</Typography.Text></dd></div>
    ))}
  </dl>;
}

const MAX_SCREENSHOTS = 3;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/**
 * 「套餐与服务协议」里的付款方式：与官网首页一致，先切换付款方式，再显示对应的收款码或对公转账信息。
 * 对公收款账户默认不对外公开，系统管理员为企业开启后（随企业信息下发 bankAccount）才显示；未开启时说明怎么向平台申请。
 */
const SCAN_PAYMENTS = {
  wechat: { name: '微信支付', image: wechatPaymentQr, hint: '打开微信「扫一扫」付款' },
  alipay: { name: '支付宝', image: alipayPaymentQr, hint: '打开支付宝「扫一扫」付款' },
};
const BANK_TRANSFER = 'transfer';

export function PaymentMethodsPanel({ canUploadProof = false }) {
  const { company } = useApp();
  const [method, setMethod] = useState('wechat');
  const bankAccount = company?.bankAccount || null;
  const afterPayment = canUploadProof
    ? '付款后请在下方「付费凭证」上传付款截图并提交审核，系统管理员核对通过后自动开通或续费所选套餐。'
    : '付款后请联系企业创建人在「付费凭证」里上传付款截图并提交审核。';

  let detail;
  if (method !== BANK_TRANSFER) {
    const scan = SCAN_PAYMENTS[method];
    detail = (
      <div className="pay-detail">
        <div>
          <strong>请务必在付款备注中填写公司名称</strong>
          <p>付款备注：<b>{company?.name || '您的公司名称'}</b></p>
          <p>使用{scan.name}扫码付款。{afterPayment}静态收款码不会自动变更服务状态。</p>
        </div>
        <figure>
          <img src={scan.image} alt={`${scan.name}收款码`} decoding="async" />
          <figcaption>{scan.hint}</figcaption>
        </figure>
      </div>
    );
  } else if (bankAccount) {
    detail = (
      <div className="pay-detail pay-detail-single">
        <div>
          <strong>向以下对公账户付款</strong>
          <p>转账时请在附言里填写企业名称。{afterPayment}</p>
          <BankAccountInfo bankAccount={bankAccount} />
        </div>
      </div>
    );
  } else {
    detail = (
      <div className="pay-detail">
        <div>
          <strong>申请公开对公账户</strong>
          <p>对公收款账户默认不对外公开，需要向平台申请，开通后才会在这里显示。</p>
          <p>微信扫码添加平台客服，或拨打 <a href={`tel:${PLATFORM_PHONE}`}>{PLATFORM_PHONE}</a>、发邮件至 <a href={`mailto:${PLATFORM_EMAIL}`}>{PLATFORM_EMAIL}</a>，注明企业名称并说明「申请公开对公账户」。</p>
          <p>平台核实后为{company?.name ? `「${company.name}」` : '贵企业'}开通，刷新本页即可看到收款账户。</p>
        </div>
        <figure>
          <img src={wechatCustomerServiceQr} alt="平台客服微信二维码" decoding="async" />
          <figcaption>微信扫码，添加客服申请</figcaption>
        </figure>
      </div>
    );
  }

  return (
    <div className="panel company-profile pay-panel">
      <div className="panel-heading">
        <div><h2><WalletOutlined /> 付款方式</h2><p>开通或续费付费套餐时，可以用微信、支付宝扫码付款，也可以对公转账。</p></div>
      </div>
      <Segmented
        className="pay-switch" value={method} onChange={setMethod}
        options={[{ label: '微信支付', value: 'wechat' }, { label: '支付宝', value: 'alipay' }, { label: '对公转账', value: BANK_TRANSFER }]}
      />
      {detail}
    </div>
  );
}

/** 付费凭证状态：标签文字与颜色。企业端列表与系统管理的审核页共用。 */
export const PROOF_STATUS = {
  pending: { label: '待审核', color: 'gold' },
  approved: { label: '已通过', color: 'green' },
  rejected: { label: '已驳回', color: 'red' },
};
export const proofTime = (value) => (value ? String(value).replace('T', ' ').slice(0, 16) : '—');
export const proofMoney = (value) => `${Number(value || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} 元`;

/** 付费截图：缩略图 + 点击大图预览（不用新窗口打开）。 */
export function ProofScreenshots({ urls, size = 48 }) {
  const list = Array.isArray(urls) ? urls : [];
  if (!list.length) return <span className="muted">无截图</span>;
  return <div className="proof-shots">
    {list.map((url, index) => (
      <Image key={url} src={url} width={size} height={size * 1.4} style={{ objectFit: 'cover', borderRadius: 6 }} alt={`付费截图 ${index + 1}`} preview={{ mask: '查看' }} />
    ))}
  </div>;
}

/**
 * 「成员与企业」里的付费凭证：企业管理员上传付款截图并提交审核，系统管理员通过后自动开通或续费所选套餐。
 * plans 为可购买的付费套餐列表（与签署协议共用）。
 */
export default function PaymentProofPanel({ plans = [] }) {
  const { company } = useApp();
  // 该企业是否被允许查看对公收款账户（系统管理员开启后，随企业信息下发）
  const bankAccount = company?.bankAccount || null;
  const [items, setItems] = useState(null);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [planCode, setPlanCode] = useState('');
  const [amount, setAmount] = useState(null);
  const [note, setNote] = useState('');
  // 截图自己维护状态（上传中 / 已完成），不依赖 Upload 的文件列表
  const [shots, setShots] = useState([]);

  const load = useCallback(async () => {
    if (!company?.id) return;
    try { setItems((await api.get(`/companies/${company.id}/payment-proofs`, { silent: true })).items); } catch { setItems([]); }
  }, [company?.id]);
  useEffect(() => { load(); }, [load]);

  const options = plans.map((item) => ({ value: item.code, label: `${item.name}（${proofMoney(item.price)} / ${item.unit}）` }));
  const openModal = () => {
    const first = plans[0];
    setPlanCode(first?.code || '');
    // 实付金额默认带出套餐定价，可改成实际成交价，由系统管理员人工核对
    setAmount(first?.price ?? null);
    setNote('');
    setShots([]);
    setOpen(true);
  };

  const uploadShot = async (file) => {
    if (shots.length >= MAX_SCREENSHOTS) { message.warning(`最多上传 ${MAX_SCREENSHOTS} 张截图`); return; }
    if (!/\.(png|jpe?g|webp)$/i.test(file.name || '')) { message.error('截图仅支持 PNG、JPG、JPEG、WEBP 图片'); return; }
    if (file.size > MAX_IMAGE_BYTES) { message.error('截图大小不能超过 5MB'); return; }
    const uid = `shot-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setShots((prev) => [...prev, { uid, name: file.name, url: '', status: 'uploading' }]);
    try {
      const body = new FormData();
      body.append('file', file);
      const result = await api.post('/uploads/product-image', body, { silent: true });
      setShots((prev) => prev.map((item) => (item.uid === uid ? { ...item, url: result.url, status: 'done' } : item)));
    } catch {
      message.error(`「${file.name}」上传失败，请重试`);
      setShots((prev) => prev.filter((item) => item.uid !== uid));
    }
  };

  const submit = async () => {
    if (!planCode) { message.warning('请选择要购买的套餐'); return; }
    if (!(Number(amount) > 0)) { message.warning('请填写实付金额'); return; }
    const uploading = shots.some((item) => item.status !== 'done');
    if (uploading) { message.warning('截图还在上传，请稍候'); return; }
    const urls = shots.map((item) => item.url).filter(Boolean);
    if (!urls.length) { message.warning('请至少上传 1 张付费截图'); return; }
    setSaving(true);
    try {
      const result = await api.post(`/companies/${company.id}/payment-proofs`, { planCode, amount, screenshots: urls, note: note.trim() });
      message.success(result.message || '付费凭证已提交');
      setOpen(false);
      await load();
    } catch { /* 请求失败已由接口封装提示 */ } finally { setSaving(false); }
  };

  const columns = [
    { title: '套餐', dataIndex: 'planName', width: 120 },
    { title: '实付金额', dataIndex: 'amount', width: 120, render: (value) => proofMoney(value) },
    { title: '付费截图', dataIndex: 'screenshots', width: 200, render: (urls) => <ProofScreenshots urls={urls} /> },
    { title: '备注', dataIndex: 'note', ellipsis: true, render: (value) => value || '—' },
    { title: '提交时间', dataIndex: 'createdAt', width: 150, render: proofTime },
    {
      title: '状态', key: 'status', width: 110,
      render: (_, row) => <Tag color={(PROOF_STATUS[row.status] || PROOF_STATUS.pending).color}>{(PROOF_STATUS[row.status] || PROOF_STATUS.pending).label}</Tag>,
    },
    {
      title: '审核结果', key: 'review', ellipsis: true,
      render: (_, row) => {
        if (row.status === 'approved') return <span>已开通至 {proofTime(row.planExpiresAt)}{row.reviewRemark ? `（${row.reviewRemark}）` : ''}</span>;
        if (row.status === 'rejected') return <span>{row.reviewRemark || '—'}</span>;
        return <span className="muted">等待系统管理员审核</span>;
      },
    },
  ];

  return (
    <div className="panel company-profile">
      <div className="panel-heading">
        <div><h2><WalletOutlined /> 付费凭证</h2><p>{bankAccount ? '向对公账户付款后上传付费截图并提交审核' : '扫码付款或对公转账后上传付费截图并提交审核'}，系统管理员核对通过后自动开通或续费所选套餐；审核结果通过站内通知告知。</p></div>
        <Button type="primary" icon={<UploadOutlined />} onClick={openModal}>上传付费凭证</Button>
      </div>
      <BankAccountInfo bankAccount={bankAccount} />
      <Table rowKey="id" size="small" loading={items == null} columns={columns} dataSource={items || []} pagination={false} scroll={{ x: 900 }} locale={{ emptyText: '还没有提交过付费凭证' }} />

      <Modal
        title="上传付费凭证" open={open} onCancel={() => setOpen(false)} onOk={submit} confirmLoading={saving}
        okText="提交审核" cancelText="取消" destroyOnHidden
      >
        <p className="modal-intro">{bankAccount ? '请先向下方对公账户付款，再上传付款截图。' : '请先完成付款（微信、支付宝收款码见上方「付款方式」；对公转账需先向平台申请公开收款账户），再上传付款截图。'}提交后由系统管理员核对，通过后自动开通或续费所选套餐。</p>
        <BankAccountInfo bankAccount={bankAccount} />
        <div className="form-field"><label>购买套餐</label>
          <Select
            style={{ width: '100%' }} value={planCode || undefined} options={options} placeholder="请选择套餐"
            // 切换套餐时把实付金额带成新套餐的定价，仍可手动修改
            onChange={(code) => { setPlanCode(code); const picked = plans.find((item) => item.code === code); if (picked) setAmount(picked.price); }}
          />
          <div className="form-hint">同套餐未到期时在现有到期时间上顺延一个周期；换了套餐或已过期，从审核通过当天起算。</div>
        </div>
        <div className="form-field"><label>实付金额（元）</label>
          <InputNumber min={0.01} max={99999999.99} precision={2} style={{ width: '100%' }} value={amount} addonAfter="元" onChange={setAmount} placeholder="默认为套餐定价，可改成实际成交价" />
          <div className="form-hint">可以和套餐定价不一样，以实际付款金额为准，由系统管理员核对。</div>
        </div>
        <div className="form-field"><label>付费截图（1~{MAX_SCREENSHOTS} 张）</label>
          <div className="proof-shots-edit">
            {shots.map((item) => (
              <div key={item.uid} className="proof-shot">
                {item.url
                  ? <Image src={item.url} width={72} height={100} style={{ objectFit: 'cover', borderRadius: 6 }} alt={item.name} preview={{ mask: '查看' }} />
                  : <div className="proof-shot-pending">上传中…</div>}
                <Button type="link" size="small" danger onClick={() => setShots((prev) => prev.filter((shot) => shot.uid !== item.uid))}>移除</Button>
              </div>
            ))}
            {shots.length < MAX_SCREENSHOTS && (
              <Upload accept=".png,.jpg,.jpeg,.webp" showUploadList={false} beforeUpload={(file) => { uploadShot(file); return Upload.LIST_IGNORE; }}>
                <Button icon={<UploadOutlined />}>选择截图</Button>
              </Upload>
            )}
          </div>
          <div className="form-hint">支持 PNG、JPG、JPEG、WEBP，单张不超过 5MB。</div>
        </div>
        <div className="form-field"><label>备注（选填）</label>
          <Input.TextArea rows={3} maxLength={500} showCount value={note} onChange={(event) => setNote(event.target.value)} placeholder="例如付款方式、付款时间、对方账户等，方便管理员核对" />
        </div>
      </Modal>
    </div>
  );
}
