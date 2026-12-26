import React, { useEffect, useState } from 'react';
import {
  ArrowRightOutlined, BarChartOutlined, CheckOutlined, CloseOutlined, CopyOutlined, DashboardOutlined,
  DownloadOutlined, EditOutlined, EyeOutlined, FileTextOutlined, GlobalOutlined, MailOutlined, PauseOutlined,
  PlayCircleOutlined, PlusOutlined, ProductOutlined, QrcodeOutlined, ReloadOutlined, SafetyCertificateOutlined,
  SaveOutlined, TeamOutlined,
} from '@ant-design/icons';
import './guide-demos.css';

/* ---------- 通用播放器框架 ---------- */
function Mouse({ x, y, click }) {
  return (
    <span className={`gd-mouse${click ? ' is-click' : ''}`} style={{ left: x, top: y }}>
      <svg width="20" height="24" viewBox="0 0 20 24"><path d="M2 2 L2 19 L6.6 14.8 L10.2 22.6 L13.2 21.2 L9.7 13.6 L16.8 13.2 Z" fill="#1c2b22" stroke="#fff" strokeWidth="1.3" strokeLinejoin="round" /></svg>
      {click && <i className="gd-ripple" />}
    </span>
  );
}

export function DemoPlayer({ title, subtitle, steps, stage, height = 372 }) {
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(true);
  const total = steps.length;
  const cur = steps[step];

  useEffect(() => {
    if (!playing) return undefined;
    const timer = setTimeout(() => setStep((s) => (s + 1) % total), cur.duration || 1900);
    return () => clearTimeout(timer);
  }, [step, playing, total, cur.duration]);

  const goTo = (i) => { setStep(i); setPlaying(true); };

  return (
    <div className="gd-demo">
      <div className="gd-head">
        <div className="gd-head-title"><b>{title}</b><span>{subtitle}</span></div>
        <div className="gd-controls">
          <button type="button" onClick={() => setPlaying((p) => !p)} aria-label={playing ? '暂停' : '播放'}>
            {playing ? <PauseOutlined /> : <PlayCircleOutlined />}{playing ? '暂停' : '播放'}
          </button>
          <button type="button" onClick={() => goTo(0)} aria-label="重播"><ReloadOutlined /> 重播</button>
        </div>
      </div>
      <div className="gd-stage" style={{ height }}>
        {stage(step)}
        {cur.cursor && <Mouse x={cur.cursor[0]} y={cur.cursor[1]} click={Boolean(cur.click)} />}
        <span className="gd-stage-step" key={`lab-${step}`}>{cur.label}</span>
      </div>
      <div className="gd-timeline">
        {steps.map((s, i) => (
          <button type="button" key={i} className={i === step ? 'active' : i < step ? 'done' : ''} onClick={() => goTo(i)} title={s.label}>
            <i /> <span>{s.short || s.label}</span>
          </button>
        ))}
        <div className="gd-progress"><span key={`p-${step}`} style={{ animationDuration: `${cur.duration || 1900}ms`, animationPlayState: playing ? 'running' : 'paused' }} /></div>
      </div>
    </div>
  );
}

/* ---------- 通用舞台元素 ---------- */
function StageSide({ active }) {
  const items = [['工作台', DashboardOutlined], ['产品信息', ProductOutlined], ['产品模板', FileTextOutlined], ['访问统计', BarChartOutlined], ['线索收集', MailOutlined], ['成员与企业', TeamOutlined]];
  return <aside className="gd-side">
    <div className="gd-brand"><span className="gd-mark">B</span><span>硬蚂电池追溯<small>电池法规追溯服务</small></span></div>
    {items.map(([label, Icon]) => <div key={label} className={`gd-side-item${active === label ? ' active' : ''}`}><Icon /><span>{label}</span></div>)}
  </aside>;
}

function Btn({ children, kind = '', highlight, small }) {
  return <button type="button" className={`gd-btn ${kind}${highlight ? ' hl' : ''}${small ? ' sm' : ''}`}>{children}</button>;
}

function Field({ label, value, shared, filled, typing }) {
  return <div className="gd-field">
    <label>{label}{shared && <i>共享</i>}</label>
    <div className={`gd-input${filled ? ' filled' : ''}`}>
      {filled && <span className={typing ? 'gd-typing' : ''}>{value}</span>}
      {!filled && <em>{value}</em>}
    </div>
  </div>;
}

function Toast({ text }) {
  return <div className="gd-toast"><span><CheckOutlined /></span>{text}</div>;
}

function Provider() {
  return <div className="gd-provider"><SafetyCertificateOutlined /> 硬蚂电池追溯 · 电池法规追溯服务</div>;
}

/* ---------- 演示 1：创建产品 ---------- */
export function DemoCreateProduct() {
  const steps = [
    { label: '进入「产品信息」页，点击右上角「新建产品」', short: '点击新建', duration: 2100, cursor: ['79%', '30%'], click: true },
    { label: '编辑抽屉滑入，顶部可预览、查看版本历史', short: '抽屉打开', duration: 1900, cursor: ['50%', '40%'] },
    { label: '从模板快速开始，一键填入大部分通用内容', short: '选择模板', duration: 2300, cursor: ['55%', '43%'], click: true },
    { label: '模板内容已填入，重点补齐产品名称、型号与批次', short: '填写字段', duration: 2600, cursor: ['67%', '62%'] },
    { label: '编辑过程中内容暂存在表单，不会自动写入服务器', short: '编辑中', duration: 2000, cursor: ['50%', '88%'] },
    { label: '核对无误后点击「保存产品」，一次性写入后台', short: '保存产品', duration: 2100, cursor: ['93%', '18%'], click: true },
    { label: '产品已保存为草稿，随后即可发布并生成二维码', short: '保存成功', duration: 2400, cursor: ['50%', '50%'] },
  ];
  const stage = (s) => (
    <div className="gd-ui">
      <StageSide active="产品信息" />
      <div className="gd-main">
        <div className="gd-page-head"><b>产品信息</b><div><Btn>Excel 导入模板</Btn><Btn>批量导入</Btn><Btn kind="primary" highlight={s === 0}>＋ 新建产品</Btn></div></div>
        <div className="gd-filter"><span>🔍 搜索型号、名称、批次…</span><span>状态 ▾</span><Btn small>查询</Btn></div>
        <table className="gd-table"><thead><tr><th>型号 / 产品</th><th>批次</th><th>状态</th></tr></thead><tbody>
          <tr><td>磷酸铁锂电池<small>601662</small></td><td>20261102-004</td><td><span className="gd-pill">已发布</span></td></tr>
          <tr><td>钴酸锂电池<small>802440</small></td><td>20261120-003</td><td><span className="gd-pill gray">草稿</span></td></tr>
        </tbody></table>
      </div>
      {s >= 1 && <div className={`gd-drawer${s === 1 ? ' gd-slide' : ''}`}>
        <div className="gd-drawer-head"><b>新建产品信息</b><div><Btn small>版本历史</Btn><Btn small>预览发布效果</Btn><Btn small>取消</Btn><Btn small kind="primary" highlight={s === 5}>保存产品</Btn></div></div>
        <div className="gd-drawer-body">
          <div className={`gd-tpl${s === 2 || s === 3 ? ' active' : ''}`}><span>从产品模板快速开始</span><span className="gd-select">{s >= 3 ? '聚合物锂电池模板' : '选择模板，自动填写… ▾'}</span>{s === 3 && <CheckOutlined className="gd-ok" />}</div>
          <div className="gd-lang">内容语言 <span className="gd-select sm">中文 ▾</span></div>
          <div className="gd-tabs"><span className="active">识别与制造</span><span>规格与运行</span><span>材料与环境</span><span>安全与合规</span><span>检测报告…</span></div>
          <div className="gd-form">
            <Field label="对内命名" value="主产品" filled={s >= 3} />
            <Field label="产品名称" value="聚合物锂离子电池" filled={s >= 3} typing={s === 3} />
            <Field label="产品型号" value="1260110" filled={s >= 3} />
            <Field label="生产批次" shared value="20261123-001" filled={s >= 4} />
          </div>
        </div>
        <div className="gd-drawer-foot">{s >= 5 ? '✓ 已保存到服务器 · 10:24' : '编辑后请点击「保存产品」'}</div>
      </div>}
      {s === 6 && <Toast text="产品已保存为草稿" />}
    </div>
  );
  return <DemoPlayer title="演示 · 创建产品" subtitle="从新建到保存草稿的完整操作" steps={steps} stage={stage} />;
}

/* ---------- 演示 2：预览产品 ---------- */
export function DemoPreviewProduct() {
  const steps = [
    { label: '在产品列表点击「预览」，不保存也不发布', short: '点击预览', duration: 2100, cursor: ['88%', '31%'], click: true },
    { label: '预览弹窗打开，用真实公开页样式展示当前内容', short: '打开预览', duration: 2000, cursor: ['50%', '45%'] },
    { label: '切换语言到 English，查看多语言公开效果', short: '切换语言', duration: 2300, cursor: ['64%', '24%'], click: true },
    { label: '英文档案按当前语言正确展示', short: '英文效果', duration: 2000, cursor: ['50%', '50%'] },
    { label: '切换到手机视口，检查移动端阅读体验', short: '手机视口', duration: 2400, cursor: ['78%', '24%'], click: true },
  ];
  const stage = (s) => (
    <div className="gd-plain">
      <div className="gd-list-mini">
        <b>产品信息</b>
        <table className="gd-table"><thead><tr><th>型号 / 产品</th><th>状态</th><th>操作</th></tr></thead><tbody>
          <tr><td>聚合物锂离子电池<small>1260110</small></td><td><span className="gd-pill">已发布</span></td><td className="gd-link"><span className={s === 0 ? 'hl' : ''}>预览</span> · 编辑 · 复制</td></tr>
        </tbody></table>
      </div>
      {s >= 1 && <div className={`gd-modal-preview${s === 1 ? ' gd-pop' : ''}${s === 4 ? ' is-phone' : ''}`}>
        <div className="gd-modal-head"><b>发布效果预览（不会保存或发布）</b><div className="gd-preview-tools">
          <span className="gd-select sm">{s >= 3 ? 'English ▾' : '中文 ▾'}</span><span className="gd-select sm">风格 ▾</span>
          <button type="button" className={s === 4 ? 'on' : ''}>▣ 电脑</button><button type="button" className={s === 4 ? '' : 'on'}>▯ 手机</button><CloseOutlined />
        </div></div>
        <div className="gd-preview-body">
          {s < 4 ? <div className="gd-passport">
            <div className="gd-passport-hero"><span className="gd-mark">B</span><b>{s >= 3 ? 'Polymer Li-ion Battery' : '聚合物锂离子电池'}</b><h4>1260110</h4><p>{s >= 3 ? 'Li-ion · Portable battery' : '锂离子电池 · 便携式电源'}</p></div>
            <div className="gd-passport-row"><small>{s >= 3 ? 'MANUFACTURER' : '制造商'}</small><b>示例电池制造有限公司</b></div>
            <div className="gd-passport-row"><small>{s >= 3 ? 'CAPACITY' : '额定容量'}</small><b>4000 mAh</b></div>
          </div> : <div className="gd-phone"><div className="gd-phone-notch" /><div className="gd-phone-hero"><span className="gd-mark">B</span><b>聚合物锂离子电池</b><h4>1260110</h4></div><div className="gd-phone-sec"><small>01 · 制造商</small><b>示例电池制造有限公司</b></div><div className="gd-phone-sec"><small>02 · 额定容量</small><b>4000 mAh</b></div></div>}
        </div>
      </div>}
    </div>
  );
  return <DemoPlayer title="演示 · 预览产品" subtitle="电脑 / 手机视口与 26 语言即时预览" steps={steps} stage={stage} />;
}

/* ---------- 演示 3：发布产品 ---------- */
export function DemoPublishProduct() {
  const steps = [
    { label: '档案完善后，在列表点击「直接发布」', short: '点击发布', duration: 2100, cursor: ['90%', '31%'], click: true },
    { label: '确认框说明：立即更新公开档案，仅保留最近 3 个版本', short: '确认弹窗', duration: 2200, cursor: ['50%', '45%'] },
    { label: '可填写版本描述，并勾选首次发布自动生成二维码', short: '填写描述', duration: 2400, cursor: ['52%', '62%'] },
    { label: '点击「确认发布」', short: '确认发布', duration: 2000, cursor: ['80%', '84%'], click: true },
    { label: '发布成功：状态变为「已发布」，公开档案同步更新', short: '发布成功', duration: 2600, cursor: ['50%', '50%'] },
  ];
  const stage = (s) => (
    <div className="gd-plain">
      <div className="gd-list-mini">
        <b>产品信息</b>
        <table className="gd-table"><thead><tr><th>型号 / 产品</th><th>状态</th><th>操作</th></tr></thead><tbody>
          <tr><td>聚合物锂离子电池<small>1260110</small></td><td><span className={s >= 4 ? 'gd-pill' : 'gd-pill gray'}>{s >= 4 ? '已发布' : '草稿'}</span></td><td className="gd-link"><span className={s === 0 ? 'hl' : ''}>直接发布</span> · 预览 · 编辑</td></tr>
        </tbody></table>
      </div>
      {s >= 1 && s < 4 && <div className={`gd-modal-publish${s === 1 ? ' gd-pop' : ''}`}>
        <div className="gd-modal-head"><b>直接发布产品</b><CloseOutlined /></div>
        <div className="gd-modal-body">
          <div className="gd-notice"><SafetyCertificateOutlined /> 当前产品信息将立即发布并更新公开档案，仅保留最近 3 个发布版本；已有二维码自动展示新内容。</div>
          <Field label="版本描述（选填）" value={s >= 2 ? '更新 2026 Q4 检测报告与碳足迹说明' : '例如：更新检测报告…'} filled={s >= 2} typing={s === 2} />
          <div className="gd-check"><span className={s >= 2 ? 'on' : ''}><CheckOutlined /></span> 首次发布时自动按型号生成一张二维码</div>
        </div>
        <div className="gd-modal-foot"><Btn small>取消</Btn><Btn small kind="primary" highlight={s === 3}>确认发布</Btn></div>
      </div>}
      {s >= 4 && <Toast text="发布成功，公开档案已更新" />}
    </div>
  );
  return <DemoPlayer title="演示 · 发布产品" subtitle="草稿一键发布为公开档案" steps={steps} stage={stage} />;
}

/* ---------- 演示 4：创建二维码 ---------- */
export function DemoCreateQr() {
  const steps = [
    { label: '展开产品行，切换到「二维码」标签', short: '展开二维码', duration: 2100, cursor: ['32%', '40%'], click: true },
    { label: '点击「生成追溯二维码」', short: '点击生成', duration: 2000, cursor: ['84%', '31%'], click: true },
    { label: '选择生成维度：按生产批次', short: '选择维度', duration: 2200, cursor: ['60%', '44%'], click: true },
    { label: '填写追溯值，支持一次输入多个批次号', short: '填写批次', duration: 2500, cursor: ['56%', '62%'] },
    { label: '点击「生成二维码」', short: '确认生成', duration: 2000, cursor: ['80%', '86%'], click: true },
    { label: '二维码已生成，可下载 PNG 或复制链接', short: '生成成功', duration: 2600, cursor: ['50%', '50%'] },
  ];
  const stage = (s) => (
    <div className="gd-plain">
      <div className={`gd-family${s >= 1 ? ' shifted' : ''}`}>
        <div className="gd-family-head"><b>聚合物锂离子电池 · 1260110</b><span>展开面板</span></div>
        <div className="gd-family-tabs"><span className={s === 0 ? 'hl' : ''}>二维码</span><span>子产品</span><span>基本信息</span></div>
        {s === 0 && <div className="gd-empty-line">点击右上角「生成二维码」按维度批量创建</div>}
        {s >= 5 && <div className="gd-qr-list">
          {['20261123-001', '20261123-002'].map(v => <div key={v}><span className="gd-qr-box">▦</span><div><b>按批次 · {v}</b><small>累计访问 0 次</small></div><span className="gd-link">下载 PNG · 复制链接</span></div>)}
        </div>}
        {(s === 1 || s >= 2) && s < 5 && <div className="gd-qr-modal">
          <div className="gd-modal-head"><b>生成追溯二维码</b><CloseOutlined /></div>
          <div className="gd-modal-body">
            <Field label="选择产品" value="聚合物锂离子电池 · 1260110" filled />
            <Field label="生成维度" value={s >= 2 ? '按生产批次生成' : '按型号生成 ▾'} filled={s >= 2} />
            <Field label="追溯值（可多个）" value={s >= 3 ? '20261123-001, 20261123-002' : '输入批次号后回车…'} filled={s >= 3} typing={s === 3} />
          </div>
          <div className="gd-modal-foot"><Btn small>取消</Btn><Btn small kind="primary" highlight={s === 4}>生成二维码</Btn></div>
        </div>}
      </div>
      <div className="gd-qr-tip"><QrcodeOutlined /> 二维码始终指向最近一次发布的档案，产品更新后无需重新生成</div>
    </div>
  );
  return <DemoPlayer title="演示 · 创建二维码" subtitle="按型号 / 批次 / 客户单号三种维度生成" steps={steps} stage={stage} />;
}

/* ---------- 演示 5：创建子产品 ---------- */
export function DemoCreateChild() {
  const steps = [
    { label: '展开主产品行，切换到「子产品」标签', short: '展开子产品', duration: 2100, cursor: ['36%', '40%'], click: true },
    { label: '点击「添加子产品」', short: '点击添加', duration: 2000, cursor: ['84%', '31%'], click: true },
    { label: '填写对内命名，仅后台可见，不会对外展示', short: '填写命名', duration: 2400, cursor: ['54%', '58%'] },
    { label: '点击「创建并编辑」，以主产品为模板复制独立草稿', short: '创建并编辑', duration: 2200, cursor: ['78%', '84%'], click: true },
    { label: '子产品已创建，可单独编辑、发布并生成自己的二维码', short: '创建成功', duration: 2600, cursor: ['50%', '50%'] },
  ];
  const stage = (s) => (
    <div className="gd-plain">
      <div className="gd-family">
        <div className="gd-family-head"><b>主产品 · 聚合物锂离子电池</b><span>展开面板</span></div>
        <div className="gd-family-tabs"><span>二维码</span><span className={s === 0 ? 'hl' : ''}>子产品（{s >= 4 ? 1 : 0}）</span><span>基本信息</span></div>
        {s < 4 ? <div className="gd-empty-line">暂无子产品，点击「添加子产品」为不同客户创建独立的公开内容</div> : <div className="gd-child-list"><span className="gd-mark">B</span><div><b>客户 A · 欧盟版</b><small>独立草稿 · 刚创建</small></div><span className="gd-link">编辑 · 发布</span></div>}
        {(s === 1 || s === 2) && <div className="gd-child-modal">
          <div className="gd-modal-head"><b>添加子产品</b><CloseOutlined /></div>
          <div className="gd-modal-body">
            <div className="gd-notice"><CopyOutlined /> 将以主产品当前内容与附件为模板创建一份独立草稿，修改后单独发布即可对应不同客户的公开页。</div>
            <Field label="对内命名" value={s >= 2 ? '客户 A · 欧盟版' : '例如：客户 A · 欧盟版'} filled={s >= 2} typing={s === 2} />
            <div className="gd-hint-line">对内命名仅用于后台区分，不会出现在公开页或二维码中。</div>
          </div>
          <div className="gd-modal-foot"><Btn small>取消</Btn><Btn small kind="primary" highlight={s === 3}>创建并编辑</Btn></div>
        </div>}
      </div>
      {(s === 1 || s === 2) && <div className="gd-child-tip"><TeamOutlined /> 每个子产品都是独立档案，修改不会影响主产品或其他子产品</div>}
    </div>
  );
  return <DemoPlayer title="演示 · 创建子产品" subtitle="一份主产品派生多个客户的独立档案" steps={steps} stage={stage} />;
}
