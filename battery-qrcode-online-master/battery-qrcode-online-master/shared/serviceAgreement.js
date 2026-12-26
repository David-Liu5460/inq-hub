// 服务购买协议模板与电子章：纯函数，前后端共用（服务端签署时生成快照，前端预览与打印）。
// 改协议措辞只需要改这个文件；已签署的协议保存的是当时的正文快照，不受影响。

/** 服务提供商（平台运营方），协议中的乙方。这里是工商注册全称。 */
export const SERVICE_PROVIDER = Object.freeze({
  name: '硬蚂数字科技（深圳）有限公司',
  creditCode: '91440300MAKFECR67T',
  address: '深圳市宝安区西乡街道固兴社区固戍一路38号固戍华庭B区2F275',
  // 对公收款账户不在这里：账户信息只保存在服务端（server/src/services/bankAccount.js），按企业开关通过接口下发，
  // 生成协议时由调用方传入 bankAccount。这个文件会被打进前端脚本包，任何敏感信息都不能放在这里。
});

/**
 * 对公收款账户是否可用（账号为空视为不可用，界面与协议都不显示）。
 * @param bankAccount { accountName, accountNumber, bankName } | null，来自服务端按企业开关下发的内容
 */
export const hasBankAccount = (bankAccount) => Boolean(bankAccount?.accountNumber);

/** 可在线选购的付费套餐代码；顺序即选择列表的顺序。 */
export const SIGNABLE_PLAN_CODES = Object.freeze(['monthly', 'yearly', 'three_year', 'five_year']);

/** 协议后台审核状态：签署后待审核，通过后才下发带电子章的正文；驳回后允许重新签署。 */
export const AGREEMENT_REVIEW_STATUSES = Object.freeze(['pending', 'approved', 'rejected']);
export const AGREEMENT_REVIEW_STATUS_LABELS = Object.freeze({ pending: '待审核', approved: '已通过', rejected: '已驳回' });

/** 自定义套餐：由签署人自行填写价格与服务期限，不对应系统内的标准套餐。 */
export const CUSTOM_PLAN_CODE = 'custom';
export const CUSTOM_PLAN_NAME = '定制';
/** 服务期限单位；拼接后的文字（如「6 个月」）直接写进协议第二、三条。 */
export const CUSTOM_DURATION_UNITS = Object.freeze(['天', '个月', '年']);
const CUSTOM_PRICE_MAX = 9999999.99;
const CUSTOM_DURATION_MAX = 999;

/**
 * 把签署人填写的自定义价格与服务期限整理成与标准套餐同构的协议用套餐。
 * 任一项不合法（价格为空/负数/超过两位小数、期限不是 1~999 的整数、单位不在列表内）时返回 null。
 */
export function buildCustomPlan({ price, durationValue, durationUnit } = {}) {
  const priceText = String(price ?? '').trim();
  const durationText = String(durationValue ?? '').trim();
  // 空字符串不能当成 0 放行（Number('') === 0）
  const priceNumber = Number(priceText);
  const duration = Number(durationText);
  const priceValid = priceText !== '' && Number.isFinite(priceNumber) && priceNumber >= 0 && priceNumber <= CUSTOM_PRICE_MAX
    && Math.round(priceNumber * 100) / 100 === priceNumber;
  const durationValid = durationText !== '' && Number.isInteger(duration) && duration >= 1 && duration <= CUSTOM_DURATION_MAX;
  if (!priceValid || !durationValid || !CUSTOM_DURATION_UNITS.includes(durationUnit)) return null;
  return { code: CUSTOM_PLAN_CODE, name: CUSTOM_PLAN_NAME, price: priceNumber, unit: `${duration} ${durationUnit}` };
}

/** 甲方在线手写签名（PNG 图片的 data URL）的最大长度。 */
export const SIGNATURE_MAX_LENGTH = 400000;
const SIGNATURE_PATTERN = /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/;

/** 只接受 PNG data URL 形式的电子签名，其它内容一律丢弃（不进入协议正文）。 */
export function cleanSignature(value) {
  const text = String(value ?? '');
  return text.length <= SIGNATURE_MAX_LENGTH && SIGNATURE_PATTERN.test(text) ? text : '';
}

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]
));
const pad = (value) => String(value).padStart(2, '0');
/** Date / 时间字符串 → 「2026年11月26日」。 */
export function formatCnDate(value) {
  const date = value instanceof Date ? value : new Date(String(value).replace(' ', 'T'));
  if (Number.isNaN(date.getTime())) return String(value ?? '');
  return `${date.getFullYear()}年${pad(date.getMonth() + 1)}月${pad(date.getDate())}日`;
}

const SEAL_FONT = `font-family="'Songti SC','STSong','SimSun',serif"`;
const DEG = Math.PI / 180;

/** 五角星顶点：顶点朝上，外接圆半径 outer、内切圆半径 inner。 */
function starPoints(cx, cy, outer, inner) {
  return Array.from({ length: 10 }, (_, index) => {
    const radius = index % 2 ? inner : outer;
    const angle = (-90 + index * 36) * DEG;
    return `${(cx + radius * Math.cos(angle)).toFixed(2)},${(cy + radius * Math.sin(angle)).toFixed(2)}`;
  }).join(' ');
}

/**
 * 红色电子章（SVG）：外圈 + 沿上方弧线逐字排布的服务提供商名称 + 五角星 + 「电子专用章」。
 * 名称不依赖浏览器沿弧排文（textPath 在名称偏长时会溢出到下半圈、与「电子专用章」叠在一起），
 * 而是按字数算好每个字的圆心角，逐字旋转定位，名称长短都稳定排在上半圈。
 */
export function sealSvg() {
  const center = 80;
  const ringRadius = 73;
  const textRadius = 59;
  // 章内不留空格；每个字占相同圆心角
  const chars = [...SERVICE_PROVIDER.name.replace(/\s+/g, '')];
  // 整个名称占上半圈约 210° 圆心角（约从 8 点钟到 4 点钟方向）；名称很长时自动收紧字距
  const unitAngle = Math.min(15, 210 / chars.length);
  const fontSize = Math.min(13.5, 2 * textRadius * Math.sin((unitAngle * DEG) / 2) * 0.9);
  // 字先放在圆的正上方（0°），再按角度绕圆心顺时针旋转；整个名称以正上方为中心左右对称
  const start = -(unitAngle * (chars.length - 1)) / 2;
  // 角度规范到 (-180, 180] 并去掉多余的零：等价写法，但避开个别渲染器对「-187.50」「15.00」这类写法的解析问题
  const fmt = (value) => String(Math.round(((((value + 180) % 360) + 360) % 360 - 180) * 10) / 10).replace(/\.0$/, '');
  const glyphs = chars.map((char, index) => {
    const angle = start + unitAngle * index;
    return `<text x="${center}" y="${center - textRadius}" transform="rotate(${fmt(angle)} ${center} ${center})" text-anchor="middle" dominant-baseline="central" fill="#d0021b" font-size="${Math.round(fontSize * 10) / 10}" font-weight="700" ${SEAL_FONT}>${escapeHtml(char)}</text>`;
  }).join('');
  return [
    `<svg class="ag-seal" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160" width="150" height="150" role="img" aria-label="${escapeHtml(SERVICE_PROVIDER.name)}电子专用章">`,
    `<circle cx="${center}" cy="${center}" r="${ringRadius}" fill="none" stroke="#d0021b" stroke-width="3.5"/>`,
    glyphs,
    `<polygon points="${starPoints(center, center + 5, 21, 8)}" fill="#d0021b"/>`,
    `<text x="${center}" y="127" text-anchor="middle" fill="#d0021b" font-size="12.5" font-weight="700" letter-spacing="2" ${SEAL_FONT}>电子专用章</text>`,
    '</svg>',
  ].join('');
}

/** 套餐费用文字；免费套餐写明为零。 */
const feeText = (plan) => (Number(plan.price) > 0
  ? `人民币 ${Number(plan.price).toLocaleString('zh-CN')} 元（含税）`
  : '免费（费用为零）');

/**
 * 协议第二条的收款账户：仅付费套餐、且该企业被允许查看对公账户时显示，免费套餐不出现。
 * @param bankAccount { accountName, accountNumber, bankName } | null
 */
const paymentAccountHtml = (plan, bankAccount) => {
  if (!(Number(plan.price) > 0) || !hasBankAccount(bankAccount)) return '';
  const { accountName, accountNumber, bankName } = bankAccount;
  return `<p>甲方应将上述套餐费用支付至乙方以下对公账户，付款后可在平台「付费凭证」中上传付款凭证：</p>
<table class="ag-parties ag-bank">
  <tr><th>账户名称</th><td>${escapeHtml(accountName)}</td></tr>
  <tr><th>账户号码</th><td>${escapeHtml(accountNumber)}</td></tr>
  <tr><th>开户银行</th><td>${escapeHtml(bankName)}</td></tr>
</table>`;
};

/**
 * 生成服务购买协议正文。甲方为购买方（企业），乙方为服务提供商。
 * @param customer    企业资料 { name, creditCode, address, contactPerson, phone, email }
 * @param plan        套餐 { code, name, price, unit }
 * @param signing     签署信息 { signerName（仅用于平台内签署记录，不打印在协议正文）, signature（甲方手写签名的 PNG data URL，签署前预览可为空）, signedAt, agreementNo, offline（线下签署打印版：签名与日期留空待手写） }
 * @param bankAccount 对公收款账户 { accountName, accountNumber, bankName }；该企业未被允许查看时传 null，协议里不出现收款账户
 * @returns {{ title: string, html: string }} title 为带日期的协议文件名（未签署取当天，已签署取签署日期）
 */
export function buildServiceAgreement({ customer = {}, plan, signing = {}, bankAccount = null }) {
  const provider = escapeHtml(SERVICE_PROVIDER.name);
  const name = escapeHtml(customer.name || '＿＿＿＿＿＿＿＿');
  const text = escapeHtml;
  const offline = Boolean(signing.offline);
  // 线下签署时双方手工填写日期，正文里的日期留空
  const signedDate = offline ? '＿＿＿＿年＿＿月＿＿日' : formatCnDate(signing.signedAt || new Date());
  // 签署前预览时还没有签名，落款处显示提示框；签署后放手写签名图片；线下签署打印版留空白签名框
  const signature = cleanSignature(signing.signature);
  const signatureBlock = signature
    ? `<img class="ag-signature" src="${signature}" alt="甲方电子签名">`
    : (offline
      ? '<span class="ag-signature-blank"></span>'
      : '<span class="ag-signature-blank">甲方在线手写签名</span>');
  const html = `
<h2 class="ag-title">服务购买协议</h2>
<p class="ag-no">协议编号：${text(signing.agreementNo || '')}</p>
<table class="ag-parties">
  <tr><th>甲方</th><td>（购买方）${name}</td></tr>
  <tr><th></th><td>统一社会信用代码：${text(customer.creditCode || '＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿＿')}</td></tr>
  <tr><th></th><td>地址：${text(customer.address || '＿＿＿＿＿＿＿＿＿＿＿＿')}</td></tr>
  <tr><th></th><td>联系人：${text(customer.contactPerson || '＿＿＿＿＿＿')}　电话：${text(customer.phone || '＿＿＿＿＿＿＿＿')}　邮箱：${text(customer.email || '＿＿＿＿＿＿＿＿')}</td></tr>
  <tr><th>乙方</th><td>（服务提供商）${provider}</td></tr>
  <tr><th></th><td>统一社会信用代码：${text(SERVICE_PROVIDER.creditCode)}</td></tr>
  <tr><th></th><td>地址：${text(SERVICE_PROVIDER.address)}</td></tr>
</table>
<p>甲乙双方本着平等自愿、诚实信用的原则，就甲方向乙方购买软件服务事宜，经协商一致，达成如下协议：</p>
<h3>第一条　服务内容</h3>
<p>乙方向甲方提供在线软件服务（SaaS），包括产品信息与合规档案管理、追溯二维码生成与公开档案展示、检测报告与证书管理、标签排版与打印及乙方后续提供的其它相关功能（以下统称“服务”）。具体功能以对应套餐包含的范围为准。</p>
<h3>第二条　套餐与费用</h3>
<p>甲方购买乙方「${text(plan.name)}」套餐，服务期限为 ${text(plan.unit)}，套餐费用为${feeText(plan)}。乙方因提供服务产生的费用均已包含在套餐费用内，乙方不再另行收取其它费用，双方另有约定的除外。</p>
${paymentAccountHtml(plan, bankAccount)}
<h3>第三条　服务期限</h3>
<p>服务期限自套餐开通之日起计算，为期 ${text(plan.unit)}。期限届满前甲方可续费，续费后服务期限顺延；期限届满未续费的，乙方有权按平台规则停止或限制提供服务。</p>
<h3>第四条　乙方的权利与义务</h3>
<p>1. 乙方应保障服务的正常运行，并采取合理措施保障甲方数据的安全。</p>
<p>2. 未经甲方同意，乙方不得向第三方披露、转让甲方的业务数据，法律法规另有规定或有权机关依法要求的除外。</p>
<p>3. 甲方利用服务从事违法违规活动，或严重违反本协议约定的，乙方有权暂停或终止向甲方提供服务。</p>
<h3>第五条　甲方的权利与义务</h3>
<p>1. 甲方应按本协议约定向乙方支付套餐费用（免费套餐除外），并提供真实、准确的企业资料。</p>
<p>2. 甲方应在法律允许的范围内使用服务，不得转售、出租服务，不得对服务进行逆向工程、破解或攻击。</p>
<p>3. 甲方通过服务上传、发布的信息与文件应真实、合法，并已取得必要的授权，由此产生的责任由甲方自行承担。</p>
<h3>第六条　数据与保密</h3>
<p>1. 甲方在使用服务过程中形成的业务数据归甲方所有。</p>
<p>2. 本协议终止或套餐到期后，乙方为甲方保留数据 30 日，以便甲方导出；逾期甲方仍未导出的，乙方有权删除相应数据。</p>
<p>3. 双方对因履行本协议而知悉的对方商业秘密负有保密义务，未经对方书面同意不得向第三方披露。保密义务不因本协议终止而失效。</p>
<h3>第七条　知识产权</h3>
<p>服务所包含的软件、界面设计、文档等的知识产权归乙方所有。甲方上传的内容归甲方或原权利人所有，甲方授予乙方在为提供服务所必需的范围内使用该内容的许可。</p>
<h3>第八条　免责与责任限制</h3>
<p>1. 因不可抗力、公共网络或电力故障、第三方服务中断，或甲方自身操作原因造成的损失，乙方不承担责任。</p>
<p>2. 除故意或重大过失外，乙方就本协议向甲方承担的累计赔偿责任，以甲方就本协议实际支付的套餐费用总额为限。</p>
<h3>第九条　违约责任</h3>
<p>任何一方违反本协议约定，给对方造成损失的，应承担相应的赔偿责任。甲方逾期支付费用的，乙方有权暂停提供服务，待费用付清后恢复。</p>
<h3>第十条　协议的变更与终止</h3>
<p>1. 乙方可根据业务需要调整服务内容与套餐规则，并在平台内提前公示；调整不影响已付费期限内甲方已获得的服务。</p>
<p>2. 甲方可随时停止使用服务，已支付的套餐费用除法律另有规定或双方另有约定外不予退还。</p>
<h3>第十一条　法律适用与争议解决</h3>
<p>本协议的订立、效力、解释与履行适用中华人民共和国法律。因本协议产生的争议，双方应友好协商解决；协商不成的，任何一方可向乙方所在地有管辖权的人民法院提起诉讼。</p>
<h3>第十二条　其它</h3>
<p>1. 本协议以电子方式签署，与纸质协议具有同等法律效力。</p>
<p>2. 本协议自甲方在线电子签名并加盖乙方电子章之日起生效。</p>
<p>3. 本协议未尽事宜，由双方另行协商确定。</p>
<table class="ag-sign">
  <tr>
    <td class="ag-sign-left">
      <p><b>甲方：${name}</b></p>
      <p class="ag-sign-line">${signatureBlock}</p>
      <p>日期：${signedDate}</p>
    </td>
    <td class="ag-sign-right">
      <p><b>乙方：${provider}</b></p>
      <p>日期：${signedDate}</p>
      <div class="ag-seal-slot"><!--AGREEMENT_SEAL--></div>
    </td>
  </tr>
</table>`;
  return { title: agreementTitle(offline ? null : signing.signedAt), html };
}

/** 在协议正文的服务提供商落款处盖上电子章。 */
export function withSeal(html) {
  return String(html || '').replace('<!--AGREEMENT_SEAL-->', sealSvg());
}

const DOCUMENT_STYLE = `
  body { margin: 0; background: #f2f4f3; color: #1c2a24; font: 15px/1.9 'PingFang SC','Microsoft YaHei','Noto Sans CJK SC',sans-serif; }
  .ag-paper { box-sizing: border-box; max-width: 820px; margin: 24px auto; padding: 56px 64px; background: #fff; box-shadow: 0 2px 14px rgba(17,37,28,.12); }
  .ag-title { margin: 0 0 8px; text-align: center; font-size: 24px; letter-spacing: 4px; }
  .ag-no { margin: 0 0 20px; text-align: center; color: #5f6b64; font-size: 13px; }
  .ag-parties { width: 100%; border-collapse: collapse; margin: 0 0 18px; font-size: 14px; }
  .ag-parties th { width: 64px; text-align: left; white-space: nowrap; font-weight: 600; vertical-align: top; padding: 2px 0; }
  .ag-parties td { padding: 2px 0; }
  /* 收款账户：紧跟第二条费用说明，缩进对齐正文 */
  .ag-bank { margin: 2px 0 14px 2em; }
  h3 { margin: 20px 0 6px; font-size: 16px; }
  p { margin: 0 0 6px; text-align: justify; }
  .ag-sign { width: 100%; border-collapse: collapse; margin-top: 48px; page-break-inside: avoid; }
  .ag-sign td { width: 50%; vertical-align: top; padding: 0; }
  .ag-sign-right { padding-left: 40px; }
  .ag-sign p { min-height: 30px; }
  /* 甲方落款只放在线手写签名（或待签提示框），不再另印签署人姓名 */
  .ag-sign-line { min-height: 68px; line-height: 68px; white-space: nowrap; }
  .ag-sign-line .ag-signature { vertical-align: middle; height: 52px; }
  .ag-signature-blank { display: inline-block; box-sizing: border-box; width: 190px; height: 58px; margin: 4px 0; border: 1px dashed #b9c2bd; border-radius: 4px; color: #8a948e; font-size: 13px; line-height: 56px; text-align: center; }
  .ag-seal-slot { position: relative; height: 168px; }
  .ag-seal { display: block; margin-left: 36px; opacity: .92; transform: rotate(-8deg); }
  @media print {
    body { background: #fff; }
    .ag-paper { box-shadow: none; margin: 0; max-width: none; padding: 18mm 16mm; }
    h2, h3 { page-break-after: avoid; }
  }
`;

/**
 * 协议文件名，也是打印 / 另存为 PDF 时浏览器采用的默认文件名：带日期，与落款日期口径一致。
 * 已签署传签署时间；未签署不传，取当天。
 */
export function agreementTitle(signedAt) {
  const parsed = signedAt ? new Date(signedAt) : new Date();
  const date = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const pad = (value) => String(value).padStart(2, '0');
  return `服务购买协议_${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
}

/**
 * 供打印 / 另存为 PDF 的独立网页（含样式与甲方电子签名）；网页标题即默认文件名。
 * 乙方电子章只在服务端审核通过后通过 withSeal() 写进正文，这里不再自动盖章，
 * 避免待审核 / 已驳回的协议被前端渲染成看起来已生效的盖章版。
 */
export function agreementDocument(html, title = '服务购买协议') {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>${DOCUMENT_STYLE}</style></head><body><article class="ag-paper">${html}</article></body></html>`;
}
