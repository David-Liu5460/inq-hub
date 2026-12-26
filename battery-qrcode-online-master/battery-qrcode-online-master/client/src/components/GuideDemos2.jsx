import React from 'react';
import {
  BarChartOutlined, BellOutlined, CheckOutlined, CloseOutlined, CopyOutlined, DownloadOutlined,
  GlobalOutlined, MailOutlined, SafetyCertificateOutlined, SearchOutlined, SettingOutlined, TeamOutlined,
} from '@ant-design/icons';
import { DemoPlayer } from './GuideDemos';
import './guide-demos.css';
import './guide-demos2.css';

/* 复用基础元件（与 GuideDemos 视觉一致） */
const Btn = ({ children, kind = '', highlight, small }) => <button type="button" className={`gd-btn ${kind}${highlight ? ' hl' : ''}${small ? ' sm' : ''}`}>{children}</button>;
function Field({ label, value, filled, typing, wide }) {
  return <div className={`gd-field${wide ? ' wide' : ''}`}>
    <label>{label}</label>
    <div className={`gd-input${filled ? ' filled' : ''}`}>{filled ? <span className={typing ? 'gd-typing' : ''}>{value}</span> : <em>{value}</em>}</div>
  </div>;
}
function Toast({ text }) { return <div className="gd-toast"><span><CheckOutlined /></span>{text}</div>; }
function Check({ on, children }) { return <div className="gd2-check"><span className={on ? 'on' : ''}><CheckOutlined /></span>{children}</div>; }

/* ---------- 演示：创建企业 ---------- */
export function DemoCreateCompany() {
  const steps = [
    { label: '登录后进入引导页，点击「创建企业」', short: '创建企业', duration: 2100, cursor: ['50%', '55%'], click: true },
    { label: '打开「创建企业协作空间」弹窗，企业用于隔离产品、成员、报告与二维码数据', short: '填写弹窗', duration: 2300, cursor: ['50%', '45%'] },
    { label: '填写企业中文名称（必填，自动查重）与联系人、邮箱等信息', short: '填写资料', duration: 2600, cursor: ['40%', '58%'] },
    { label: '点击「创建企业」提交', short: '提交', duration: 2000, cursor: ['80%', '88%'], click: true },
    { label: '创建成功，自动获得 7 天免费试用并进入企业工作台', short: '创建成功', duration: 2600, cursor: ['50%', '50%'] },
  ];
  const stage = (s) => (
    <div className="gd-plain gd2-onboard">
      {s === 0 ? <div className="gd2-onboarding">
        <div className="gd-brand gd2-brand-dark"><span className="gd-mark">B</span><span>硬蚂电池追溯</span></div>
        <div className="gd2-onboard-card"><span className="gd2-onboard-ico">▣</span><h4>从您的企业空间开始</h4><p>创建企业后即可维护电池产品、邀请成员并生成法规追溯二维码。</p><button type="button" className={`gd-btn kind-primary${s === 0 ? ' hl' : ''}`}>＋ 创建企业</button></div>
      </div> : <>
        {s < 4 && <div className="gd2-company-modal">
          <div className="gd-modal-head"><b>创建企业协作空间</b><CloseOutlined /></div>
          <div className="gd-modal-body">
            <div className="gd-notice">企业用于隔离产品、成员、报告与二维码数据。创建后自动获得 7 天免费试用，并可邀请其他账号加入。</div>
            <div className="gd2-form-two">
              <Field label="企业中文名称" value={s >= 2 ? '示例电池制造有限公司' : '例如：示例电池制造有限公司'} filled={s >= 2} typing={s === 2} />
              <Field label="企业英文名称" value={s >= 2 ? 'Demo Battery Manufacturing Co., Ltd.' : 'Company name in English'} filled={s >= 2} />
              <Field label="统一社会信用代码" value={s >= 2 ? '91440300MA5XXXXX3D' : ''} filled={s >= 2} />
              <Field label="联系电话" value={s >= 2 ? '0755-8888 8888' : ''} filled={s >= 2} />
              <Field label="联系人" value={s >= 2 ? '张工' : ''} filled={s >= 2} />
              <Field label="企业邮箱" value={s >= 2 ? 'contact@example.com' : ''} filled={s >= 2} />
            </div>
          </div>
          <div className="gd-modal-foot"><Btn small kind="primary" highlight={s === 3}>创建企业</Btn></div>
        </div>}
        {s >= 4 && <div className="gd2-success"><div className="gd2-success-ico"><CheckOutlined /></div><h4>企业创建成功</h4><p>已获得 7 天免费试用，可邀请成员并开始建立产品档案</p><div className="gd2-trial-pill">🎁 7 天免费试用已开启</div></div>}
      </>}
    </div>
  );
  return <DemoPlayer title="演示 · 创建企业" subtitle="从引导页到开通 7 天免费试用" steps={steps} stage={stage} />;
}

/* ---------- 演示：邀请成员 ---------- */
export function DemoInviteMember() {
  const steps = [
    { label: '在「成员与企业」页点击「邀请成员」（需管理成员权限）', short: '点击邀请', duration: 2100, cursor: ['86%', '22%'], click: true },
    { label: '弹窗说明：系统识别邮箱是否已注册', short: '邀请弹窗', duration: 2100, cursor: ['50%', '45%'] },
    { label: '填写成员邮箱', short: '填写邮箱', duration: 2400, cursor: ['50%', '58%'] },
    { label: '点击「发送邀请」', short: '发送邀请', duration: 2000, cursor: ['50%', '80%'], click: true },
    { label: '系统区分已注册 / 未注册邮箱，并生成可复制的邀请链接', short: '邀请已发送', duration: 2800, cursor: ['50%', '50%'] },
  ];
  const stage = (s) => (
    <div className="gd-plain gd2-members">
      <div className="gd2-members-head"><b>成员与企业</b><div><Btn small>转移创建人</Btn><Btn small kind="primary" highlight={s === 0}>＋ 邀请成员</Btn></div></div>
      <div className="gd2-tabs"><span className={s === 0 ? '' : 'muted'}>成员与权限（3）</span><span className="muted">企业资料</span><span className="muted">线索设置</span></div>
      <table className="gd-table gd2-member-table"><thead><tr><th>成员</th><th>角色</th><th>操作权限</th></tr></thead><tbody>
        <tr><td>张工<small>zhang@example.com</small></td><td>创建人</td><td>拥有全部权限</td></tr>
        <tr><td>李工<small>li@example.com</small></td><td>成员</td><td>编辑 · 发布</td></tr>
        <tr className={s >= 4 ? 'gd2-newrow' : ''}><td>王工<small>wang@example.com</small></td><td>成员</td><td>{s >= 4 ? '待接受邀请' : '—'}</td></tr>
      </tbody></table>
      {(s >= 1 && s < 4) && <div className="gd2-invite-modal">
        <div className="gd-modal-head"><b>邀请成员加入企业</b><CloseOutlined /></div>
        <div className="gd-modal-body">
          <div className="gd-notice">系统会识别邮箱是否已注册。已注册用户通过站内信或链接接受；未注册用户可快速注册。</div>
          <Field label="成员邮箱" value={s >= 2 ? 'wang@example.com' : 'name@company.com'} filled={s >= 2} typing={s === 2} />
          <Btn small kind="primary" highlight={s === 3}>发送邀请</Btn>
        </div>
      </div>}
      {s >= 4 && <div className="gd2-invite-result"><b>邀请已发送</b><p>该邮箱已注册，对方可在站内信中接受邀请。</p><div className="gd2-linkbox">https://.../invite/8f3a9c2b... <CopyOutlined /></div></div>}
    </div>
  );
  return <DemoPlayer title="演示 · 邀请成员" subtitle="邮箱邀请与邀请链接" steps={steps} stage={stage} />;
}

/* ---------- 演示：成员权限设置 ---------- */
export function DemoMemberPermission() {
  const permissions = ['编辑信息', '删除信息', '发布信息', '企业资料', '线索收集', '管理成员', 'AI 访问令牌'];
  const steps = [
    { label: '成员与权限列表中，每位成员的操作权限以复选框展示，勾选即时保存', short: '权限列表', duration: 2200, cursor: ['70%', '52%'] },
    { label: '为成员勾选「发布信息」权限', short: '勾选权限', duration: 2200, cursor: ['70%', '58%'], click: true },
    { label: '系统提示「权限已更新」并即时生效', short: '权限已更新', duration: 2400, cursor: ['50%', '50%'] },
    { label: '创建人始终拥有全部权限，无需单独配置', short: '创建人全权限', duration: 2200, cursor: ['40%', '50%'] },
  ];
  const stage = (s) => (
    <div className="gd-plain gd2-members">
      <div className="gd2-members-head"><b>成员与权限（3）</b><Btn small kind="primary">＋ 邀请成员</Btn></div>
      <table className="gd-table gd2-member-table gd2-perm-table"><thead><tr><th>成员</th><th>企业角色</th><th>操作权限</th><th>操作</th></tr></thead><tbody>
        <tr><td>张工<small>zhang@example.com</small></td><td><span className="gd2-role owner">创建人</span></td><td className="muted">拥有全部权限</td><td>—</td></tr>
        <tr><td>李工<small>li@example.com</small></td><td><span className="gd2-role">成员</span></td><td><div className="gd2-perm-checks">{permissions.map((p, i) => <span key={p} className={(i === 0 || i === 2 || (s >= 2 && i === 4)) ? 'on' : ''}><CheckOutlined />{p}</span>)}</div></td><td className="gd-link">···</td></tr>
      </tbody></table>
      <div className="gd2-perm-tip"><SafetyCertificateOutlined /> 7 项权限独立分配：编辑、删除、发布、企业资料、线索收集、管理成员、AI 访问令牌</div>
      {s >= 2 && <Toast text="权限已更新" />}
    </div>
  );
  return <DemoPlayer title="演示 · 成员权限设置" subtitle="7 项权限独立分配、勾选即时生效" steps={steps} stage={stage} />;
}

/* ---------- 演示：产品风格设置 ---------- */
export function DemoThemeSettings() {
  const themes = [['classic', '经典墨绿', 'gd2-th-green'], ['minimal', '极简文档', 'gd2-th-cream'], ['tech', '科技深蓝', 'gd2-th-navy'], ['aurora', '极光流光', 'gd2-th-aurora']];
  const steps = [
    { label: '在「企业资料」标签找到「公开档案风格」，作用于全部已发布产品', short: '风格设置', duration: 2200, cursor: ['50%', '40%'] },
    { label: '从 9 种主题中选择，例如「科技深蓝」', short: '选择主题', duration: 2300, cursor: ['40%', '58%'], click: true },
    { label: '点击「保存企业资料」，所有产品公开页立即生效', short: '保存生效', duration: 2300, cursor: ['50%', '82%'], click: true },
    { label: '可点「预览当前风格」查看公开档案效果；水印也可在此统一开启', short: '预览效果', duration: 2600, cursor: ['78%', '40%'] },
  ];
  const stage = (s) => (
    <div className="gd-plain gd2-theme">
      <div className="gd2-members-head"><b>企业资料 · 公开档案风格</b><Btn small>预览当前风格</Btn></div>
      <div className="gd2-theme-note">作用于本企业全部已发布产品的追溯页，保存后所有产品立即生效</div>
      <div className="gd2-theme-options">{themes.map(([key, label, cls], i) => (
        <button type="button" key={key} className={`gd2-theme-opt${(s >= 1 && i === 2) ? ' selected' : ''}${s === 1 && i === 2 ? ' hl' : ''}`}>
          <span className={`gd2-swatch ${cls}`}><i /><i /><i /></span><b>{label}</b>
        </button>
      ))}</div>
      <div className="gd2-watermark"><span>公开档案水印</span><span className={s >= 3 ? 'on' : ''}>◯ 开启水印（防复制）</span></div>
      {s >= 3 && <div className="gd2-theme-preview"><span className="gd-mark">B</span><div><b>示例电池公开档案</b><small>科技深蓝主题 · 已应用</small></div><CheckOutlined /></div>}
      {s === 2 && <Toast text="企业资料已更新，风格已生效" />}
    </div>
  );
  return <DemoPlayer title="演示 · 产品风格设置" subtitle="企业统一主题、配色、版式与水印" steps={steps} stage={stage} />;
}

/* ---------- 演示：语言翻译 ---------- */
export function DemoTranslation() {
  const steps = [
    { label: '保存草稿默认只自动补齐英文，不影响人工译文', short: '补英文', duration: 2200, cursor: ['40%', '50%'] },
    { label: '首次发布自动翻译其余 24 种语言，也可点「主动翻译」', short: '自动翻译', duration: 2300, cursor: ['78%', '45%'], click: true },
    { label: '按当前中文内容生成译文，保留人工英文', short: '确认翻译', duration: 2400, cursor: ['52%', '62%'] },
    { label: '后台逐语言生成，列表进度更新为「已翻译 N 种语言」', short: '翻译完成', duration: 2800, cursor: ['50%', '50%'] },
  ];
  const langs = ['English', 'Deutsch', 'Français', 'Español', 'Italiano', '日本語'];
  const stage = (s) => (
    <div className="gd-plain gd2-translate">
      <div className="gd2-members-head"><b>产品信息</b><span className="gd2-head-tip">26 种语言的公开档案</span></div>
      <table className="gd-table gd2-trans-table"><thead><tr><th>产品</th><th>语言翻译</th><th>操作</th></tr></thead><tbody>
        <tr><td>聚合物锂离子电池<small>1260110</small></td><td><span className={s >= 3 ? 'gd-pill' : 'gd2-trans-pending'}>{s >= 3 ? '已翻译 25 种语言' : s >= 1 ? '英文已就绪' : '补齐英文中…'}</span></td><td className="gd-link"><span className={s === 1 ? 'hl' : ''}>主动翻译</span></td></tr>
      </tbody></table>
      {(s >= 2 && s < 3) && <div className="gd2-trans-modal">
        <div className="gd-modal-head"><b>主动翻译多语言内容</b><CloseOutlined /></div>
        <div className="gd-modal-body"><div className="gd-notice"><GlobalOutlined /> 首次发布会自动翻译其余 24 种语言；也可点击按当前中文内容重新翻译，英文人工译文会保留。</div><div className="gd2-lang-chips">{langs.map(l => <span key={l}>{l}</span>)}</div></div>
        <div className="gd-modal-foot"><Btn small>取消</Btn><Btn small kind="primary">开始翻译</Btn></div>
      </div>}
      {s >= 3 && <div className="gd2-trans-result"><b>翻译完成</b><div className="gd2-progress"><i /></div><span>中文 ✓ · 英文 ✓ · 其余 24 种语言已生成 ✓</span></div>}
    </div>
  );
  return <DemoPlayer title="演示 · 语言翻译" subtitle="首次发布自动翻译 26 语种" steps={steps} stage={stage} />;
}

/* ---------- 演示：访问统计 ---------- */
export function DemoAnalytics() {
  const steps = [
    { label: '「访问统计」页展示公开档案的浏览量与趋势', short: '访问统计', duration: 2200, cursor: ['50%', '40%'] },
    { label: '切换周期（近 7 / 30 / 90 天、半年、1 年）并按产品筛选', short: '切换周期', duration: 2300, cursor: ['40%', '30%'], click: true },
    { label: '查看周期访问量、日均与趋势图', short: '趋势数据', duration: 2300, cursor: ['50%', '55%'] },
    { label: '查看来源地区分布，并可导出 CSV', short: '来源与导出', duration: 2600, cursor: ['82%', '30%'], click: true },
  ];
  const stage = (s) => (
    <div className="gd-plain gd2-analytics">
      <div className="gd2-members-head"><b>访问统计</b><Btn small><DownloadOutlined /> 导出 CSV</Btn></div>
      <div className="gd2-chart-head"><span>周期 <b className={s === 1 ? 'hl' : ''}>{s >= 1 ? '近 7 天 ▾' : '近 30 天 ▾'}</b></span><span>产品 <b>全部产品 ▾</b></span><span className="gd2-refresh">刷新</span></div>
      <div className="gd2-chart-stats"><div><small>周期访问量</small><b>{s >= 1 ? '1,286' : '5,842'}</b></div><div><small>日均访问量</small><b>{s >= 1 ? '184' : '195'}</b></div><div><small>有访问天数</small><b>{s >= 1 ? '7' : '28'}</b></div></div>
      <svg className="gd2-chart" viewBox="0 0 560 90" preserveAspectRatio="none">
        <defs><linearGradient id="gd2fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#4f9a70" stopOpacity="0.35" /><stop offset="1" stopColor="#4f9a70" stopOpacity="0" /></linearGradient></defs>
        <path d="M0,72 L50,58 L100,64 L150,40 L200,48 L250,28 L300,36 L350,20 L400,30 L450,12 L500,24 L560,8 L560,90 L0,90 Z" fill="url(#gd2fill)" />
        <polyline points="0,72 50,58 100,64 150,40 200,48 250,28 300,36 350,20 400,30 450,12 500,24 560,8" fill="none" stroke="#2f7a53" strokeWidth="2" />
      </svg>
      <div className="gd2-regions"><span><b>来源地区</b></span><div>德国 <i style={{ width: '82%' }} /> 2,148</div><div>法国 <i style={{ width: '58%' }} /> 1,520</div><div>中国 <i style={{ width: '41%' }} /> 1,076</div></div>
    </div>
  );
  return <DemoPlayer title="演示 · 访问统计" subtitle="访问趋势、来源地区与 CSV 导出" steps={steps} stage={stage} />;
}

/* ---------- 演示：线索收集 ---------- */
export function DemoLeads() {
  const steps = [
    { label: '客户在公开追溯页点击「立即咨询」提交咨询', short: '客户提交', duration: 2200, cursor: ['60%', '30%'] },
    { label: '咨询汇入「线索收集」列表，记录联系人、企业与内容', short: '线索入库', duration: 2300, cursor: ['50%', '50%'] },
    { label: '邮件状态显示是否已发送通知到接收账号', short: '邮件通知', duration: 2300, cursor: ['78%', '58%'] },
    { label: '接收账号由管理员在「成员与企业 → 线索设置」中维护', short: '接收设置', duration: 2600, cursor: ['50%', '82%'] },
  ];
  const stage = (s) => (
    <div className="gd-plain gd2-leads">
      {s === 0 && <div className="gd2-public-cta"><span>公开追溯页 · 电池数字档案</span><button type="button" className={`gd-btn kind-primary${s === 0 ? ' hl' : ''}`}><MailOutlined /> 立即咨询</button></div>}
      {s >= 1 && <div className="gd2-leads-head"><b>线索收集 <span className="gd2-count">共 12 条</span></b><span>接收账号由管理员在「成员与企业 → 线索设置」维护</span></div>}
      {s >= 1 && <table className="gd-table gd2-lead-table"><thead><tr><th>产品 / 追溯</th><th>联系人</th><th>咨询内容</th><th>邮件状态</th><th>提交时间</th></tr></thead><tbody>
        <tr className={s === 1 ? 'gd2-newrow' : ''}><td>聚合物锂离子电池<small>1260110</small></td><td>王先生<small>wang@client.com</small></td><td>请问有 UN38.3 报告？</td><td><span className={s >= 2 ? 'gd-pill' : 'gd2-mail-pending'}>{s >= 2 ? '已发邮件' : '邮件待发'}</span></td><td>10:24</td></tr>
        <tr><td>磷酸铁锂电池<small>601662</small></td><td>Sophie<small>sophie@eu.com</small></td><td>Please send the CE certificate.</td><td><span className="gd-pill">已发邮件</span></td><td>09:47</td></tr>
      </tbody></table>}
      {s === 3 && <div className="gd2-lead-setting"><SettingOutlined /> 管理员可指定线索接收账号，默认使用企业创建人</div>}
    </div>
  );
  return <DemoPlayer title="演示 · 线索收集" subtitle="公开咨询入库、邮件通知与接收账号" steps={steps} stage={stage} />;
}
