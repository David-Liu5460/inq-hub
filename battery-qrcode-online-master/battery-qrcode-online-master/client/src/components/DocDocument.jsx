import { useEffect, useState } from 'react';
import { LANGUAGE_OPTIONS } from '../../../shared/languages.js';
import { docLabels } from '../../../shared/docLabels.js';
import LanguageDropdown, { LanguageTrigger } from './LanguageDropdown';
import './docPrint.css';

const text = (value) => value || '—';
// 比较两句话的用词：连续汉字按相邻两字切分，其它文字按单词切分
const grams = (value) => {
  const parts = String(value || '').toLowerCase().match(/\p{Script=Han}+|[\p{L}\p{N}]+/gu) || [];
  const out = new Set();
  for (const part of parts) {
    if (!/^\p{Script=Han}+$/u.test(part)) out.add(part);
    else if (part.length === 1) out.add(part);
    else for (let i = 0; i < part.length - 1; i += 1) out.add(part.slice(i, i + 2));
  }
  return out;
};
/** 两句话用词重合度达到 60% 视为同一句话（机翻的措辞可能与标题略有出入）。 */
const sameSentence = (left, right) => {
  const a = grams(left);
  const b = grams(right);
  if (!a.size || !b.size) return false;
  let common = 0;
  for (const item of a) if (b.has(item)) common += 1;
  return common / (a.size + b.size - common) >= 0.6;
};

/** 带行标签的信息表：rows 为 [标签, 值]，空值的行不显示；group 是带底色的分组标题（制造商 / 授权代表）。 */
function InfoTable({ rows, group = null }) {
  const items = rows.filter(([, value]) => value);
  if (!items.length) return null;
  return (
    <table className="doc-kv">
      <tbody>
        {group && <tr className="doc-kv-group"><td colSpan={2}>{group}</td></tr>}
        {items.map(([label, value]) => <tr key={label}><th>{label}</th><td>{value}</td></tr>)}
      </tbody>
    </table>
  );
}

/**
 * DoC 声明文件的可打印视图，整份文件跟随所选语言：固定文案取词典，产品信息取产品译文，
 * 企业名称/地址非中文时优先英文资料，签署人职务/地点取签名的译文，欧盟授权代表与欧盟代理联系人分组显示。数据由服务端按当前数据实时组装。
 * 章节按 EU 2023/1542 附件 IX 的条目顺序：1 电池识别、2 制造商（及授权代表）、3 声明责任、
 * 4 声明对象、5 法规、6 标准、7 公告机构，最后是落款。
 * @param doc { docNo, product, names, manufacturer, euRepresentative, clauses, signature, stamp } stamp.image 为企业的电子章，没有时不显示
 * @param initialLanguage 首屏语言（公开页把它当前的语言带过来）
 * @param onLanguageChange 切换语言后通知页面外壳（标题、按钮跟随切换）
 * @param actions 放在语言按钮旁边的操作按钮（如打印的纯图标按钮），由页面外壳传入
 */
export default function DocDocument({ doc, initialLanguage = null, compact = false, onLanguageChange = null, actions = null }) {
  const codes = Object.keys(doc?.clauses || {});
  const first = codes.includes(initialLanguage) ? initialLanguage : (codes.includes('en') ? 'en' : codes[0]);
  const [language, setLanguage] = useState(first);
  if (!doc) return null;
  const code = codes.includes(language) ? language : codes[0];
  const L = docLabels(code);
  const currentLanguage = LANGUAGE_OPTIONS.find((item) => item.code === code);
  const product = doc.product || {};
  const manufacturer = doc.manufacturer || {};
  const rep = doc.euRepresentative || {};
  const sign = doc.signature || {};
  const names = doc.names || {};
  // 各语言下的取值：产品信息（含说明文字写法的批次、序列号）取产品译文，缺译文时先回退英文再回退中文，与公开档案一致；
  // 企业名称/地址非中文时优先英文资料；签署人职务/地点取签名的译文
  const productField = (field) => (code === 'zh' ? product[field] : (names[code]?.[field] || names.en?.[field] || product[field]));
  const manufacturerName = code === 'zh' ? manufacturer.name : (manufacturer.nameEn || manufacturer.name);
  const manufacturerAddress = code === 'zh' ? manufacturer.address : (manufacturer.addressEn || manufacturer.address);
  const manufacturerContact = code === 'zh' ? (manufacturer.contactPerson || manufacturer.contactPersonEn) : (manufacturer.contactPersonEn || manufacturer.contactPerson);
  const signerName = code === 'zh' ? sign.signerName : (sign.signerNameEn || sign.signerName);
  const signerTitle = sign.titleByLang?.[code] || sign.title;
  const signPlace = sign.placeByLang?.[code] || sign.place;
  const specs = [
    product.nominalVoltage && `${product.nominalVoltage} V`,
    product.capacityMah && `${product.capacityMah} mAh`,
    product.weightG && `${product.weightG} g`,
    // 化学体系在库里用尖括号记法存储（如 <Li-ion NMC>），展示时去掉括号
    text(product.chemistry).replace(/^<|>$/g, ''),
  ].filter(Boolean).join(' · ');
  const identity = [productField('category'), productField('productType')].filter(Boolean).join(' / ');
  const batchSerial = [productField('batchNo'), productField('serialNo')].filter(Boolean).join(' / ');
  const clause = (field) => doc.clauses?.[code]?.[field];
  // 第 3 节的标题就是「声明责任」这句话：条款正文与它相同（或只是措辞略有出入）时不再重复显示
  const responsibility = clause('docResponsibility');
  const restatesHeading = sameSentence(responsibility, L.resp);
  const change = (next) => { setLanguage(next); onLanguageChange?.(next); };
  // 链接带过来的语言不一定在文件的语言列表里：挂载时把实际采用的语言报给页面外壳
  useEffect(() => { onLanguageChange?.(first); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="doc-document" lang={code}>
      {/* 工具行：语言切换复用公开页的带国旗语言下拉，打印是同款胶囊按钮；同一行靠右，窄屏也不换行 */}
      <div className="doc-controls">
        {codes.length > 1 && (
          <LanguageDropdown value={code} onChange={change} label={L.lang}
            options={LANGUAGE_OPTIONS.filter((item) => codes.includes(item.code))}>
            <button type="button" className="floating-language-button" aria-label={L.lang} title={L.lang}>
              <LanguageTrigger flag={currentLanguage?.flag} code={code} nativeName={currentLanguage?.nativeName} />
            </button>
          </LanguageDropdown>
        )}
        {actions}
      </div>
      <article className={`doc-paper${compact ? ' is-compact' : ''}`}>
        <h2>{L.t}</h2>
        <p className="doc-subtitle">{L.s}</p>
        <p className="doc-no">{L.no}: {doc.docNo}</p>

        <h3>1. {L.ident}</h3>
        <InfoTable rows={[
          [L.lblModel, text(product.model)],
          [L.lblProduct, productField('productName')],
          [L.lblCategory, identity],
          [L.lblBatch, productField('batchNo')],
          [L.lblSerial, productField('serialNo')],
        ]} />

        <h3>2. {L.mfrLong}</h3>
        <InfoTable group={L.mfr} rows={[
          [L.lblName, manufacturerName],
          [L.lblAddress, manufacturerAddress],
          [L.lblPostcode, manufacturer.postalCode],
          [L.lblContact, manufacturerContact],
          [L.lblEmail, manufacturer.email],
          [L.lblPhone, manufacturer.phone],
          [L.lblWebsite, manufacturer.website],
        ]} />
        {rep.name && <InfoTable group={L.rep} rows={[
          [L.lblName, rep.name],
          [L.lblAddress, rep.address],
        ]} />}
        {rep.contact && <InfoTable group={L.repContact} rows={[
          [L.lblContact, rep.contact],
          [L.lblEmail, rep.email],
          [L.lblPhone, rep.phone],
        ]} />}

        <h3>3. {L.resp}</h3>
        {responsibility && !restatesHeading && <p>{responsibility}</p>}

        <h3>4. {L.obj}</h3>
        <p><b>{text(product.model)}</b>{productField('productName') ? ` — ${text(productField('productName'))}` : ''}{identity ? `; ${identity}` : ''}</p>
        {specs && <p>{specs}</p>}
        {batchSerial && <p>{L.batch}: {batchSerial}</p>}

        <h3>5. {L.reg}</h3>
        <p>{text(clause('docRegulations'))}</p>

        <h3>6. {L.std}</h3>
        <p>{text(clause('docStandards'))}</p>
        {Array.isArray(product.certifications) && product.certifications.length > 0 && <p>{L.cert}: {product.certifications.join(', ')}</p>}

        <h3>7. {L.nb}</h3>
        <p>{text(clause('docNotifiedBody'))}</p>

        <div className="doc-sign-block">
          <p>{L.sign.replace('{name}', manufacturerName)}</p>
          {/* 企业上传了电子章时，电子章居中压在签名上面 */}
          <div className={`doc-sign-ink${doc.stamp?.image ? ' doc-sign-ink-stamped' : ''}`}>
            {sign.image ? <img className="doc-signature" src={sign.image} alt="" /> : <p className="doc-signature-missing">（签名）</p>}
            {doc.stamp?.image && <img className="doc-stamp" src={doc.stamp.image} alt="" />}
          </div>
          <p>{L.name}: <b>{text(signerName)}</b>{signerTitle ? ` · ${L.job}: ${text(signerTitle)}` : ''}</p>
          <p>{L.place}: {text(signPlace)}　{L.date}: {String(sign.signedAt || '').slice(0, 10)}</p>
        </div>
      </article>
    </div>
  );
}
