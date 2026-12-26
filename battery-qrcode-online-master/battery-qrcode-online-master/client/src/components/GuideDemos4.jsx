import React from 'react';

import {
  CheckOutlined, CloseOutlined, CopyOutlined, DeleteOutlined, FileProtectOutlined,
  GlobalOutlined, KeyOutlined, PrinterOutlined, QrcodeOutlined,
  RobotOutlined, SafetyCertificateOutlined, SearchOutlined, SettingOutlined,
} from '@ant-design/icons';
import { DemoPlayer } from './GuideDemos';
import './guide-demos.css';
import './guide-demos4.css';

const Btn = ({ children, kind = '', highlight, small }) => <button type="button" className={`gd-btn ${kind}${highlight ? ' hl' : ''}${small ? ' sm' : ''}`}>{children}</button>;
function Field({ label, value, filled, typing }) {
  return <div className="gd-field"><label>{label}</label><div className={`gd-input${filled ? ' filled' : ''}`}>{filled ? <span className={typing ? 'gd-typing' : ''}>{value}</span> : <em>{value}</em>}</div></div>;
}
function Toast({ text, warn }) { return <div className={`gd-toast${warn ? ' warn' : ''}`}><span>{warn ? <CloseOutlined /> : <CheckOutlined />}</span>{text}</div>; }
function Tabs({ items, active }) { return <div className="gd4-tabs">{items.map((item, index) => <span key={item} className={index === active ? 'on' : ''}>{item}</span>)}</div>; }

/* ---------- 演示：安全与合规企业统一配置 ---------- */
export function DemoCompliance() {
  const steps = [
    { label: '进入「安全与合规」，选择要统一配置的板块', short: '进入配置', duration: 2000, cursor: ['34%', '28%'], click: true },
    { label: '维护中英文内容，产品型号、企业资料由系统自动填入', short: '填写内容', duration: 2500, cursor: ['50%', '52%'] },
    { label: '中文保存后自动翻译成其它语言，也可逐语言校对', short: '自动翻译', duration: 2400, cursor: ['78%', '56%'] },
    { label: '所有「使用企业统一配置」的产品立即更新，无需重新发布', short: '统一生效', duration: 2300, cursor: ['50%', '76%'] },
    { label: '个别产品可开启自定义内容，覆盖企业统一说明', short: '单独定制', duration: 2500, cursor: ['66%', '82%'], click: true },
  ];
  const stage = (s) => (
    <div className="gd-plain gd4-compliance">
      <div className="gd4-top"><b>安全与合规 · 企业统一配置</b><span><SafetyCertificateOutlined /> 电池法规信息</span></div>
      <Tabs items={['安全警告', '适用与使用说明', '拆解回收说明', '电池法规信息', '符合性声明']} active={3} />
      <div className="gd4-two">
        <div className="gd4-form">
          <Field label="中文内容（共享）" value="本产品符合 EU 2023/1542 法规要求" filled={s >= 2} typing={s === 2} />
          <Field label="English" value="Compliant with Regulation (EU) 2023/1542" filled={s >= 3} typing={s === 3} />
          <Field label="产品型号（自动填入）" value="1260110 / CX-5000" filled />
          {s >= 3 && <div className="gd4-lang"><GlobalOutlined /> 已自动补齐 26 种语言，可逐语言校对</div>}
          <div className={`gd4-custom${s >= 4 ? ' on' : ''}`}><span>{s >= 4 ? <CheckOutlined /> : <SettingOutlined />}</span>产品「CX-5000」已开启自定义内容，将优先于企业统一配置</div>
        </div>
        <div className="gd4-preview">
          <b>公开页预览</b>
          <p>{s >= 2 ? '本产品符合 EU 2023/1542 法规要求' : '等待填写内容…'}</p>
          <small>{s >= 3 ? 'Compliant with Regulation (EU) 2023/1542' : '多语言内容自动填充'}</small>
          {s >= 4 && <em className="gd4-pop">已应用产品自定义说明</em>}
        </div>
      </div>
    </div>
  );
  return <DemoPlayer title="演示 · 安全与合规统一配置" subtitle="一次维护，全部产品共用" steps={steps} stage={stage} />;
}

/* ---------- 演示：在线 DoC 声明文件 ---------- */
export function DemoDoc() {
  const steps = [
    { label: '在「DoC 统一配置」维护声明条款与欧盟联系人', short: '声明条款', duration: 2300, cursor: ['32%', '32%'] },
    { label: '在签名库新增手写签名，并设为默认签名', short: '签名库', duration: 2400, cursor: ['32%', '46%'] },
    { label: '上传透明底 PNG 电子章，全企业声明文件自动盖章', short: '上传电子章', duration: 2500, cursor: ['32%', '60%'] },
    { label: '产品开启在线 DoC，选择签名与盖章方式', short: '产品开启', duration: 2500, cursor: ['70%', '58%'], click: true },
    { label: '公开页「查看声明文件」实时生成带签名盖章的 PDF', short: '查看声明', duration: 2700, cursor: ['70%', '76%'] },
  ];
  const nav = ['DoC 统一配置', '签名管理', '盖章', '产品端开关', '查看声明文件'];
  const stage = (s) => (
    <div className="gd-plain gd4-doc">
      <div className="gd4-doc-side">{nav.map((item, index) => <div key={item} className={index === Math.min(s, 4) ? 'on' : ''}>{index + 1}. {item}</div>)}</div>
      <div className="gd4-doc-main">
        <div className="gd4-top"><b>欧盟电池符合性声明（DoC）</b><span>{s >= 4 ? '公开页 / 声明文件' : '后台配置'}</span></div>
        <div className="gd4-doc-paper">
          <h4>EC DECLARATION OF CONFORMITY</h4>
          <p>Product: {s >= 4 ? 'Lithium-ion Battery Pack 5000mAh' : '……'}</p>
          <p>Regulation: EU 2023/1542, Annex IX</p>
          <p>Authorised representative: {s >= 1 ? 'EU Rep GmbH, Germany' : '……'}</p>
          <div className="gd4-doc-sign">
            <span>Signature: {s >= 2 ? '✍️ 默认签名' : '待选择'}</span>
            {s >= 3 && <span className="gd4-stamp">COMPLIANCE<br />SEAL</span>}
          </div>
        </div>
        {s >= 4 && <Toast text="声明文件按当前资料实时生成，可直接打印 / 另存为 PDF" />}
      </div>
    </div>
  );
  return <DemoPlayer title="演示 · 在线 DoC 声明文件" subtitle="条款、签名、电子章一次维护，实时生成" steps={steps} stage={stage} />;
}

/* ---------- 演示：标签管理与打印 ---------- */
export function DemoLabels() {
  const steps = [
    { label: '进入「标签管理」，选择已发布产品', short: '选择产品', duration: 2100, cursor: ['24%', '40%'], click: true },
    { label: '编辑标签模板：Logo、产品型号、批次与二维码', short: '编辑模板', duration: 2600, cursor: ['56%', '36%'] },
    { label: '保存为模板，后续产品可一键套用', short: '套用模板', duration: 2300, cursor: ['56%', '62%'], click: true },
    { label: '填写数量与起始流水，预览确认排版', short: '设置流水', duration: 2400, cursor: ['56%', '78%'] },
    { label: '批量打印或导出 PDF，每张标签对应一个二维码', short: '打印导出', duration: 2500, cursor: ['82%', '24%'], click: true },
  ];
  const stage = (s) => (
    <div className="gd-plain gd4-labels">
      <div className="gd4-label-list">
        <b>标签管理</b>
        <div className={s >= 1 ? 'on' : ''}>CX-5000 · 5000mAh</div>
        <div>1260110 · 4000mAh</div>
        <div>PB-20000 · 20000mAh</div>
      </div>
      <div className="gd4-label-main">
        <div className="gd4-top"><b>标签预览 · 40×20mm</b><div><Btn small highlight={s === 2}>保存为模板</Btn><Btn small kind="primary" highlight={s === 4}><PrinterOutlined /> 打印 / 导出</Btn></div></div>
        <div className={`gd4-label-canvas${s >= 1 ? ' ready' : ''}`}>
          <div className="gd4-label-brand">HARDMA · 硬蚂</div>
          <div className="gd4-label-line"><b>{s >= 2 ? 'CX-5000' : '产品型号'}</b><span>{s >= 2 ? '5000mAh / 3.7V' : '规格容量'}</span></div>
          <div className="gd4-label-line"><small>{s >= 3 ? '批次 20261218-001 · 流水 000001 起' : '批次与流水'}</small></div>
          {s >= 3 && <div className="gd4-label-qr" aria-label="标签二维码" />}
        </div>
        <div className="gd4-label-tip">{s >= 4 ? '已生成 500 张标签，每张二维码对应一个独立编码' : s >= 3 ? '预览确认后可按数量批量打印或导出 PDF' : '先在左侧选择产品，再编辑标签模板'}</div>
        {s >= 4 && <Toast text="标签 PDF 已生成，包含 500 个独立二维码" />}
      </div>
    </div>
  );
  return <DemoPlayer title="演示 · 标签管理与打印" subtitle="模板复用、流水编号与批量打印" steps={steps} stage={stage} />;
}

/* ---------- 演示：合规工具箱 ---------- */
export function DemoComplianceTools() {
  const steps = [
    { label: '一池一码：登记产品 + 批次的合法号段起止', short: '登记号段', duration: 2300, cursor: ['30%', '36%'] },
    { label: '号段自动校验重叠，登记后只能作废、不可恢复', short: '校验号段', duration: 2200, cursor: ['30%', '48%'] },
    { label: '使用后档案：批量导入 SoH、循环与维修记录', short: '使用后档案', duration: 2500, cursor: ['70%', '36%'] },
    { label: '数据出境授权：导出预览核对可输出字段', short: '出境授权', duration: 2400, cursor: ['70%', '48%'] },
    { label: '第三方核验留痕：登记机构、报告与覆盖范围', short: '核验留痕', duration: 2400, cursor: ['50%', '70%'], click: true },
  ];
  const cards = [
    { icon: <QrcodeOutlined />, title: '一池一码号段', detail: '产品 CX-5000 · 批次 20261218\n起 000000001 / 止 000100000\n✓ 未重叠，可登记' },
    { icon: <SafetyCertificateOutlined />, title: '使用后档案', detail: 'SN · 批次 · SoH · 循环次数\n粘贴 120 条，整批校验\n✓ 校验通过，已写入' },
    { icon: <GlobalOutlined />, title: '数据出境授权', detail: '接收方：EU Partner GmbH\n法律依据：合同履行\n导出预览仅含公开字段' },
    { icon: <FileProtectOutlined />, title: '第三方核验留痕', detail: '机构：TÜV · 报告 TUV-2026-11\n覆盖：型号 / 容量 / 安全说明\n✓ 已留痕，可随时撤销' },
  ];
  const stage = (s) => (
    <div className="gd-plain gd4-tools">
      <div className="gd4-top"><b>合规工具箱</b><span>登记、作废、撤销需要「编辑信息」权限</span></div>
      <div className="gd4-cards">
        {cards.map((card, index) => <div key={card.title} className={`gd4-card${index === Math.min(s, 4) ? ' on' : ''}`}>
          <span>{card.icon}</span><b>{card.title}</b>
          {index === Math.min(s, 4) && <pre className="gd4-detail gd4-pop">{card.detail}</pre>}
        </div>)}
      </div>
      {s === 4 && <Toast text="四项配套能力均可按产品追溯与审计" />}
    </div>
  );
  return <DemoPlayer title="演示 · 合规工具箱" subtitle="号段、使用后档案、出境授权与核验留痕" steps={steps} stage={stage} />;
}

/* ---------- 演示：公开查询 ---------- */
export function DemoLookup() {
  const steps = [
    { label: '访客从官网「查询服务」进入编码号段验真', short: '进入查询', duration: 2100, cursor: ['50%', '24%'], click: true },
    { label: '打开公开护照页的「其他信息」板块', short: '其他信息', duration: 2200, cursor: ['50%', '42%'] },
    { label: '输入明码，系统核对是否落在有效号段内', short: '输入明码', duration: 2500, cursor: ['50%', '62%'] },
    { label: '命中有效号段，返回所属产品与批次', short: '验真成功', duration: 2400, cursor: ['50%', '78%'] },
  ];
  const stage = (s) => (
    <div className="gd-plain gd4-lookup">
      <div className="gd4-lookup-page">
        <div className="gd4-lookup-head"><b>硬蚂电池追溯 · 公开查询</b><span><SearchOutlined /> 编码号段验真</span></div>
        {s < 2 ? <div className="gd4-lookup-empty">输入公开页或包装上的明码，核对是否属于有效号段</div> : <>
          <div className="gd4-lookup-input">CX5000261218000000042 <button type="button"><SearchOutlined /> 验真</button></div>
          {s >= 3 ? <div className="gd4-result ok"><CheckOutlined /> 验真成功：产品 CX-5000 · 批次 20261218 · 号段内有效编码</div>
            : <div className="gd4-result">正在核对号段…</div>}
        </>}
      </div>
      {s >= 2 && <div className="gd4-lookup-side"><b>企业目录</b><p>公开企业目录可按企业名称检索已公开产品；公开查询仅核对号段，不生成二维码。</p><div>已公开 · 3 家企业</div></div>}
    </div>
  );
  return <DemoPlayer title="演示 · 公开查询与验真" subtitle="无需登录，号段验真与企业目录" steps={steps} stage={stage} height={340} />;
}

/* ---------- 演示：欧盟电池二维码页面必备信息 ---------- */
export function DemoEuQr() {
  const steps = [
    { label: '扫码进入公开页，无需登录', short: '扫码进入', duration: 2100, cursor: ['50%', '28%'], click: true },
    { label: '查看制造商、电池类别与识别信息', short: '制造商 / 型号', duration: 2400, cursor: ['50%', '46%'] },
    { label: '查看制造地点、制造日期、重量与容量', short: '产地 / 规格', duration: 2400, cursor: ['50%', '60%'] },
    { label: '查看化学体系、有害物质与关键原材料', short: '材料信息', duration: 2500, cursor: ['50%', '74%'] },
    { label: '查看灭火剂、符合性声明与废电池处理信息', short: '安全与回收', duration: 2600, cursor: ['50%', '84%'] },
  ];
  const blocks = [
    ['制造商 / 商标', 'HARDMA · 硬蚂 · 地址 · 网址 · 邮箱'],
    ['电池类别与识别', '便携式电池 · 型号 CX-5000 · 批次 20261218'],
    ['制造与规格', '2026/12 · 中国 · 48g · 5000mAh'],
    ['化学体系 / 材料', 'Li-ion · 有害物质 · 关键原材料 > 0.1%'],
    ['安全与回收', '适用灭火剂 · 符合性声明 · 废电池处理'],
  ];
  const stage = (s) => (
    <div className="gd-plain gd4-euqr">
      <div className="gd4-euqr-phone">
        <div className="gd4-euqr-head"><QrcodeOutlined /> 电池二维码 · 公开页</div>
        <div className="gd4-euqr-brand"><b>CX-5000</b><span>5000mAh · Li-ion</span></div>
        {blocks.map(([title, detail], index) => <div key={title} className={`gd4-euqr-block${index === Math.min(s, 4) ? ' on' : ''}${index <= s ? ' shown' : ''}`}>
          <b>{title}</b><span>{index <= s ? detail : '等待扫码展示…'}</span>
        </div>)}
      </div>
      <div className="gd4-euqr-note"><SafetyCertificateOutlined /><b>四类信息</b><p>身份与制造商、制造与规格、材料与化学物质、安全与回收信息都要能让扫码者查到，并保持完整、最新、准确。</p></div>
    </div>
  );
  return <DemoPlayer title="演示 · 欧盟二维码页面必备信息" subtitle="扫码后公开页逐项展示法规要求信息" steps={steps} stage={stage} height={340} />;
}

/* ---------- 演示：AI 访问令牌（MCP） ---------- */
export function DemoApiTokens() {
  const steps = [
    { label: '在「AI 访问令牌」里新建令牌', short: '新建令牌', duration: 2100, cursor: ['28%', '32%'], click: true },
    { label: '填写名称，选择只读 / 可修改 / 可修改并发布（或按需勾权限）', short: '选择权限', duration: 2500, cursor: ['50%', '50%'] },
    { label: '保存后复制令牌，明文只显示一次', short: '复制令牌', duration: 2300, cursor: ['50%', '62%'], click: true },
    { label: '复制到 WorkBuddy / Claude 的 MCP 配置，连接服务', short: '接入 AI', duration: 2600, cursor: ['76%', '44%'] },
    { label: 'AI 客户端查询或修改产品；停用令牌后立即失效', short: '调用与停用', duration: 2600, cursor: ['76%', '70%'] },
  ];
  const stage = (s) => (
    <div className="gd-plain gd4-token">
      <div className="gd4-token-form">
        <div className="gd4-top"><b>AI 访问令牌</b><Btn small kind="primary" highlight={s === 0}>＋ 新建令牌</Btn></div>
        <div className="gd4-token-row"><span>名称</span><b>{s >= 1 ? 'WorkBuddy 产品查询' : '未填写'}</b></div>
        <div className="gd4-token-row"><span>权限</span><b>{s >= 2 ? '只读 · 可查询产品与二维码' : s >= 1 ? '只读' : '请选择权限'}</b></div>
        {s >= 3 && <div className="gd4-code">{'{ "mcpServers": { "battery": { "url": "https://域名/mcp", "headers": { "Authorization": "Bearer bt_xxx" } } } }'}</div>}
        {s >= 4 && <div className="gd4-response"><CheckOutlined /> MCP 连接成功 · AI 已查询到 24 条产品</div>}
        {s >= 4 && <div className="gd4-revoked"><DeleteOutlined /> 停用后 AI 客户端立即失去访问权限</div>}
      </div>
      <div className="gd4-token-tip">
        <RobotOutlined /><b>高级功能</b>
        <p>需要企业加购「高级功能包」；令牌以创建人身份调用，权限不会超过创建人本人。</p>
        {s === 2 && <div className="gd4-token-copy"><CopyOutlined /> bt_9f3a…c21 <small>仅显示一次</small></div>}
        {s >= 3 && <div className="gd4-token-copy"><KeyOutlined /> WorkBuddy · Claude · 其它 MCP 客户端</div>}
      </div>
    </div>
  );
  return <DemoPlayer title="演示 · AI 访问令牌" subtitle="创建令牌到 AI 客户端调用" steps={steps} stage={stage} />;
}
