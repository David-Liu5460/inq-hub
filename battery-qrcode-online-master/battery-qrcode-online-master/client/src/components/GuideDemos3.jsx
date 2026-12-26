import React from 'react';
import {
  BellOutlined, CheckOutlined, CloseOutlined, CopyOutlined, DeleteOutlined, DownloadOutlined,
  EditOutlined, ExclamationCircleOutlined, FileExcelOutlined, FileProtectOutlined, GlobalOutlined,
  LockOutlined, MailOutlined, PlusOutlined, RollbackOutlined, SafetyCertificateOutlined,
  SettingOutlined, SwapOutlined, TeamOutlined,
} from '@ant-design/icons';
import { DemoPlayer } from './GuideDemos';
import './guide-demos.css';
import './guide-demos3.css';

const Btn = ({ children, kind = '', highlight, small }) => <button type="button" className={`gd-btn ${kind}${highlight ? ' hl' : ''}${small ? ' sm' : ''}`}>{children}</button>;
function Field({ label, value, filled, typing, wide }) {
  return <div className={`gd-field${wide ? ' wide' : ''}`}><label>{label}</label><div className={`gd-input${filled ? ' filled' : ''}`}>{filled ? <span className={typing ? 'gd-typing' : ''}>{value}</span> : <em>{value}</em>}</div></div>;
}
function Toast({ text, warn }) { return <div className={`gd-toast${warn ? ' warn' : ''}`}><span>{warn ? <ExclamationCircleOutlined /> : <CheckOutlined />}</span>{text}</div>; }

/* ---------- 演示：使用产品模板建档 ---------- */
export function DemoUseTemplate() {
  const steps = [
    { label: '在「产品模板」页点击「新建模板」', short: '新建模板', duration: 2100, cursor: ['84%', '24%'], click: true },
    { label: '填写模板名称、说明，并配置通用字段（模板内字段均非必填）', short: '配置模板', duration: 2600, cursor: ['48%', '52%'] },
    { label: '填写完整后点「保存模板」，不会自动写入草稿', short: '保存模板', duration: 2200, cursor: ['50%', '84%'] },
    { label: '保存模板后，新建产品时从模板快速开始', short: '应用模板', duration: 2400, cursor: ['52%', '44%'], click: true },
    { label: '内容自动填入，补齐批次等关键信息后保存即可', short: '建档完成', duration: 2600, cursor: ['50%', '50%'] },
  ];
  const stage = (s) => (
    <div className="gd-plain gd3-template">
      {s < 3 ? <>
        <div className="gd3-head"><b>产品模板</b><Btn small kind="primary" highlight={s === 0}>＋ 新建模板</Btn></div>
        <p className="gd3-lead">沉淀不同电池体系的常用参数，新建产品时一键自动填写。</p>
        <div className="gd3-tpl-cards">
          <div className="gd3-tpl-card"><b>便携式钴酸锂电池</b><small>通用规格与合规说明</small></div>
          {s >= 1 && <div className="gd3-tpl-card new"><b>磷酸铁锂动力电池模板</b><small>适用产品和使用说明</small><div className="gd3-tpl-fields"><Field label="模板名称" value="磷酸铁锂动力电池模板" filled /><Field label="化学体系" value="LiFePO₄ / C" filled /></div></div>}
        </div>
      </> : <>
        <div className="gd3-head"><b>新建产品信息</b><span className="gd3-tag">应用模板</span></div>
        <div className={`gd3-tpl-bar${s >= 4 ? ' applied' : ''}`}><span>从产品模板快速开始</span><span className="gd-select">{s >= 4 ? '磷酸铁锂动力电池模板 ✓' : '选择模板，自动填写… ▾'}</span></div>
        <div className="gd3-form-two">
          <Field label="产品名称" value="磷酸铁锂动力电池" filled={s >= 4} />
          <Field label="产品型号" value="LFP-20261123" filled={s >= 4} />
          <Field label="化学体系" value="LiFePO₄ / C" filled={s >= 4} />
          <Field label="生产批次" value="20261123-001" filled={s >= 4} typing={s === 4} />
        </div>
        <div className="gd3-hint-bar">已应用模板，请填写批次等关键内容</div>
      </>}
    </div>
  );
  return <DemoPlayer title="演示 · 使用产品模板" subtitle="沉淀模板到一键应用建档" steps={steps} stage={stage} />;
}

/* ---------- 演示：Excel 批量导入 ---------- */
export function DemoExcelImport() {
  const steps = [
    { label: '点击「Excel 导入模板」下载多语言导入模板', short: '下载模板', duration: 2200, cursor: ['24%', '24%'], click: true },
    { label: '点击「批量导入」，必须先选择产品模板（共用内容由模板提供）', short: '选择模板', duration: 2400, cursor: ['46%', '48%'], click: true },
    { label: '按模板填写：说明 + 26 个语言 Sheet，用 productKey 合并同一产品', short: '填写 Excel', duration: 2600, cursor: ['50%', '50%'] },
    { label: '上传 .xlsx，系统按模板校验', short: '上传校验', duration: 2300, cursor: ['52%', '72%'] },
    { label: '校验通过后逐条导入，结果逐条反馈', short: '导入完成', duration: 2600, cursor: ['50%', '50%'] },
  ];
  const stage = (s) => (
    <div className="gd-plain gd3-import">
      <div className="gd3-head"><b>产品信息</b><div><Btn small highlight={s === 0}><DownloadOutlined /> Excel 导入模板</Btn><Btn small kind="primary">＋ 新建产品</Btn></div></div>
      <div className="gd3-excel">
        <div className="gd3-excel-bar"><FileExcelOutlined /> 电池产品导入模板.xlsx <span className="gd3-dl">{s >= 1 ? '已下载 ✓' : '下载'}</span></div>
        <div className="gd3-excel-tabs"><span>说明</span><span className="on">中文</span><span>English</span><span>Deutsch</span><span>Français</span><span>…</span></div>
        <div className="gd3-excel-grid">
          {['productKey', '产品型号', '产品名称', '额定容量', '批次'].map((h, i) => <div key={h} className="head">{h}</div>)}
          {['P001', '1260110', '聚合物锂离子电池', '4000', '20261123-001'].map((v, i) => <div key={i} className={s >= 2 ? 'filled' : ''}>{s >= 2 ? v : ''}</div>)}
        </div>
      </div>
      {(s >= 1 && s < 4) && <div className="gd3-import-modal">
        <div className="gd-modal-head"><b>批量导入产品</b><CloseOutlined /></div>
        <div className="gd-modal-body">
          <div className="gd-notice"><FileExcelOutlined /> Excel 填写每个产品的识别、规格信息及有害物质、关键原材料明细；其它共用内容默认由所选产品模板提供，Excel 填了会覆盖。</div>
          <Field label="选择产品模板" value={s >= 2 ? '聚合物锂电池模板 ✓' : '请先选择产品模板'} filled={s >= 2} />
          <div className="gd3-upload">📄 点击或拖拽上传 .xlsx 文件</div>
        </div>
        <div className="gd-modal-foot"><Btn small kind="primary" highlight={s === 3}>开始导入</Btn></div>
      </div>}
      {s >= 4 && <Toast text="校验通过，成功导入 24 个产品" />}
    </div>
  );
  return <DemoPlayer title="演示 · Excel 批量导入" subtitle="下载模板到多语言批量建档" steps={steps} stage={stage} />;
}

/* ---------- 演示：报告上传与到期提醒 ---------- */
export function DemoReportReminder() {
  const steps = [
    { label: '在产品报告 Tab 上传 PDF，填写编号并设置有效期', short: '上传报告', duration: 2500, cursor: ['48%', '56%'] },
    { label: '保存并发布后，报告在公开档案可在线预览 / 下载', short: '发布生效', duration: 2300, cursor: ['50%', '50%'] },
    { label: '到期前 30 / 7 / 3 / 1 天系统自动发邮件提醒企业成员', short: '邮件提醒', duration: 2400, cursor: ['50%', '40%'] },
    { label: '工作台「报告预警」区显示即将到期 / 已过期报告', short: '工作台预警', duration: 2400, cursor: ['50%', '52%'] },
    { label: '点击「去处理」直达产品高亮附件，更新有效期或换报告后重新发布', short: '去处理', duration: 2800, cursor: ['82%', '62%'], click: true },
  ];
  const stage = (s) => (
    <div className="gd-plain gd3-report">
      {s < 3 ? <>
        <div className="gd3-head"><b>检测报告与合规附件</b><span className="gd3-tag">产品编辑抽屉</span></div>
        <div className="gd3-report-card">
          <div className="gd3-report-file"><FileProtectOutlined /><div><b>IEC 62133 测试报告.pdf</b><small>检测报告 · IEC-2026-001</small></div><CheckOutlined /></div>
          <div className="gd3-form-two"><Field label="展示名称" value="IEC 62133 测试报告" filled /><Field label="有效期至" value={s >= 2 ? '2026-12-15' : ''} filled={s >= 2} /><Field label="允许下载" value="仅在线预览" filled /><Field label="附件类型" value="检测报告" filled /></div>
        </div>
        {s >= 2 && <div className="gd3-mail-hint"><MailOutlined /> 将在有效期前 30 / 7 / 3 / 1 天发送邮件提醒</div>}
      </> : <>
        <div className="gd3-head"><b>工作台 · 报告有效期预警</b><span className="gd3-tag">近 30 天</span></div>
        <table className="gd-table gd3-warn-table"><thead><tr><th>产品</th><th>报告名称</th><th>有效期至</th><th>状态</th><th>操作</th></tr></thead><tbody>
          <tr><td>聚合物锂离子电池<small>1260110</small></td><td>IEC 62133 测试报告</td><td>2026-12-15</td><td><span className="gd2-mail-pending">22 天后到期</span></td><td className="gd-link"><span className={s === 4 ? 'hl' : ''}>去处理</span></td></tr>
        </tbody></table>
        {s >= 4 && <div className="gd3-process"><b>已跳转到对应产品的附件 Tab 并高亮</b><p>更新有效期或上传新报告后，需重新发布才会对外更新。</p><span className="gd-pill">已定位并高亮附件 ✓</span></div>}
      </>}
    </div>
  );
  return <DemoPlayer title="演示 · 报告与到期提醒" subtitle="上传报告到预警处理的完整链路" steps={steps} stage={stage} />;
}

/* ---------- 演示：产品版本与生命周期 ---------- */
export function DemoProductLifecycle() {
  const steps = [
    { label: '修改已发布产品后，公开页仍是上一次已发布版本，需重新发布', short: '修改待发布', duration: 2400, cursor: ['50%', '46%'] },
    { label: '点击「直接发布」生成新快照，仅保留最近 3 个发布版本', short: '发布新版本', duration: 2300, cursor: ['78%', '30%'], click: true },
    { label: '「回退公开版本」只切换对外快照，不影响正在编辑的内容', short: '回退公开版', duration: 2400, cursor: ['50%', '52%'] },
    { label: '「下架发布」关闭公开页，产品信息保留为草稿可再发布', short: '下架发布', duration: 2300, cursor: ['50%', '52%'] },
    { label: '删除的产品进入回收站；在状态筛选勾选「已删除」可恢复', short: '删除与恢复', duration: 2800, cursor: ['50%', '50%'] },
  ];
  const stage = (s) => (
    <div className="gd-plain gd3-lifecycle">
      <div className="gd3-head"><b>产品信息 · 生命周期</b><span className={`gd-pill ${s >= 4 ? 'gd2-mail-pending' : ''}`}>{s >= 4 ? '已删除（回收站）' : s === 3 ? '已下架' : '已发布'}</span></div>
      <div className="gd3-ver-flow">
        <div className={s >= 1 ? 'on' : ''}><b>发布版本 v3</b><small>最近发布 · 对外在线</small></div>
        <div className={s >= 1 ? 'on' : ''}><b>发布版本 v2</b><small>历史快照</small></div>
        <div className={s >= 1 ? 'on' : ''}><b>发布版本 v1</b><small>历史快照</small></div>
        <div className="dim"><b>更早版本</b><small>超出 3 个自动清理</small></div>
      </div>
      <div className="gd3-actions">
        <button type="button" className={s === 2 ? 'hl' : ''}><RollbackOutlined /> 回退公开版本</button>
        <button type="button" className={s === 3 ? 'hl' : ''}><CloseOutlined /> 下架发布</button>
        <button type="button" className={s === 4 ? 'hl' : ''}><DeleteOutlined /> 删除产品</button>
      </div>
      <div className="gd3-note">
        {s === 0 && '公开页仍展示上次已发布内容，未发布修改不会直接对外生效。'}
        {s === 1 && '✓ 已生成新公开快照，已有二维码自动展示新内容，无需重新生成。'}
        {s === 2 && '✓ 已切换到选中的公开版本，当前编辑内容完整保留。'}
        {s === 3 && '✓ 公开页已关闭，产品保留为草稿，可修改后重新发布。'}
        {s === 4 && '✓ 已移入回收站，附件 / 二维码 / 统计保留，公开页立即关闭；勾选「已删除」即可恢复。'}
      </div>
    </div>
  );
  return <DemoPlayer title="演示 · 版本与生命周期" subtitle="发布、回退、下架、删除与恢复" steps={steps} stage={stage} />;
}

/* ---------- 演示：创建人转移 ---------- */
export function DemoTransferOwner() {
  const steps = [
    { label: '创建人在「成员与企业」页点击「转移创建人」', short: '转移创建人', duration: 2200, cursor: ['82%', '24%'], click: true },
    { label: '弹窗提示：转移后自己变为普通成员，需谨慎操作', short: '风险提示', duration: 2300, cursor: ['50%', '44%'] },
    { label: '选择新创建人并输入当前登录密码验证', short: '选择并验证', duration: 2500, cursor: ['48%', '58%'] },
    { label: '点击「验证并转移」', short: '确认转移', duration: 2000, cursor: ['78%', '86%'], click: true },
    { label: '转移完成：目标账号获得全部管理权限', short: '转移完成', duration: 2600, cursor: ['50%', '50%'] },
  ];
  const stage = (s) => (
    <div className="gd-plain gd3-transfer">
      <div className="gd3-head"><b>成员与企业</b><div><Btn small><PlusOutlined /> 邀请成员</Btn><Btn small highlight={s === 0}>转移创建人</Btn></div></div>
      <table className="gd-table gd3-owner-table"><thead><tr><th>成员</th><th>角色</th></tr></thead><tbody>
        <tr><td>张工<small>zhang@example.com</small></td><td><span className="gd2-role owner">创建人{s >= 4 ? '' : '（我）'}</span></td></tr>
        <tr className={s >= 4 ? 'gd2-newrow' : ''}><td>李工<small>li@example.com</small></td><td><span className={`gd2-role ${s >= 4 ? 'owner' : ''}`}>{s >= 4 ? '创建人' : '管理员'}</span></td></tr>
      </tbody></table>
      {(s >= 1 && s < 4) && <div className="gd3-transfer-modal">
        <div className="gd-modal-head"><b>转移企业创建人身份</b><CloseOutlined /></div>
        <div className="gd-modal-body">
          <div className="gd-notice warn"><ExclamationCircleOutlined /> 转移后您将变为普通成员，目标账号获得企业全部管理权限。此操作需要验证您的登录密码。</div>
          <Field label="新创建人" value={s >= 2 ? '李工 · li@example.com' : '请选择成员'} filled={s >= 2} />
          <Field label="当前账号密码" value={s >= 2 ? '••••••••' : '请输入密码'} filled={s >= 2} />
        </div>
        <div className="gd-modal-foot"><Btn small>取消</Btn><Btn small kind="primary" highlight={s === 3}>验证并转移</Btn></div>
      </div>}
      {s >= 4 && <Toast text="创建人身份已转移" />}
    </div>
  );
  return <DemoPlayer title="演示 · 创建人转移" subtitle="密码验证下的所有权交接" steps={steps} stage={stage} />;
}

/* ---------- 演示：站内信处理邀请 ---------- */
export function DemoNotification() {
  const steps = [
    { label: '收到企业邀请后，顶栏铃铛显示未读角标', short: '收到邀请', duration: 2200, cursor: ['88%', '16%'], click: true },
    { label: '打开站内信，看到邀请消息', short: '打开站内信', duration: 2300, cursor: ['50%', '44%'] },
    { label: '点击「处理邀请」', short: '处理邀请', duration: 2100, cursor: ['80%', '58%'], click: true },
    { label: '跳转到邀请页，接受后即加入企业协作空间', short: '接受加入', duration: 2600, cursor: ['50%', '52%'] },
    { label: '消息自动标为已读，顶栏未读角标同步清零', short: '已读同步', duration: 2400, cursor: ['50%', '50%'] },
  ];
  const stage = (s) => (
    <div className="gd-plain gd3-notify">
      <div className="gd3-bell-bar"><span>硬蚂电池追溯</span><span className={`gd3-badge ${s >= 4 ? 'clear' : ''}`}><BellOutlined />{s >= 4 ? '' : '1'}</span></div>
      {s === 0 ? <div className="gd3-notify-hint"><BellOutlined /> 顶铃铛出现未读角标，提示您有新的企业邀请</div> : <>
        <div className="gd3-head"><b>站内信</b><Btn small>全部标为已读</Btn></div>
        <div className={`gd3-notify-item${s >= 4 ? ' read' : ''}`}>
          <div><b>企业邀请：示例电池制造有限公司</b><span>邀请您加入企业协作空间</span></div>
          <div><small>今天 10:24</small>{s >= 4 ? <span className="gd2-mail-pending">已读</span> : <Btn small kind="primary" highlight={s === 2}>处理邀请</Btn>}</div>
        </div>
        {s === 3 && <div className="gd3-invite-page"><b>加入企业协作空间</b><p>示例电池制造有限公司 邀请您以「成员」身份加入</p><Btn small kind="primary">接受邀请</Btn></div>}
      </>}
    </div>
  );
  return <DemoPlayer title="演示 · 站内信处理邀请" subtitle="接受邀请到已读同步" steps={steps} stage={stage} />;
}

/* ---------- 演示：企业资料维护 ---------- */
export function DemoCompanyProfile() {
  const steps = [
    { label: '在「成员与企业 → 企业资料」维护品牌、联系人、官网与地址', short: '企业资料', duration: 2400, cursor: ['48%', '48%'] },
    { label: '品牌、邮编、联系人会展示在公开档案的制造商板块', short: '制造商信息', duration: 2300, cursor: ['50%', '50%'] },
    { label: '开启公开档案水印，内容默认取企业中英文名称', short: '水印设置', duration: 2300, cursor: ['52%', '70%'], click: true },
    { label: '点击「保存企业资料」', short: '保存', duration: 2000, cursor: ['50%', '88%'], click: true },
    { label: '全部已发布产品的制造商板块与水印立即更新', short: '公开生效', duration: 2600, cursor: ['50%', '50%'] },
  ];
  const stage = (s) => (
    <div className="gd-plain gd3-profile">
      {s < 4 ? <>
        <div className="gd3-head"><b>企业资料</b><span className="gd3-tag">成员与企业</span></div>
        <div className="gd3-form-two">
          <Field label="企业中文名称" value="示例电池制造有限公司" filled />
          <Field label="企业品牌" value={s >= 1 ? 'INMARK' : '例如：INMARK'} filled={s >= 1} />
          <Field label="联系人" value={s >= 1 ? '张工' : ''} filled={s >= 1} />
          <Field label="官网" value={s >= 1 ? 'https://example.com' : ''} filled={s >= 1} />
        </div>
        <div className={`gd3-watermark-box${s >= 2 ? ' on' : ''}`}><span>公开档案水印</span><span className={s >= 2 ? 'on' : ''}>{s >= 2 ? '◉ 已开启 · 示例电池制造有限公司' : '◯ 开启水印'}</span></div>
        <div className="gd3-save-row"><Btn small kind="primary" highlight={s === 3}>保存企业资料</Btn></div>
      </> : <>
        <div className="gd3-head"><b>公开档案 · 制造商板块</b><span className="gd-pill">已更新 ✓</span></div>
        <div className="gd3-public-card">
          <div className="gd3-public-brand"><span className="gd-mark">B</span><div><b>INMARK</b><small>示例电池制造有限公司</small></div></div>
          <div className="gd3-public-row"><span>联系人</span><b>张工</b></div>
          <div className="gd3-public-row"><span>官网</span><b>https://example.com</b></div>
          <div className="gd3-public-watermark">示例电池制造有限公司 · INMARK</div>
        </div>
        <div className="gd3-hint-bar">全部已发布产品立即生效，水印叠加在追溯页上防复制</div>
      </>}
    </div>
  );
  return <DemoPlayer title="演示 · 企业资料维护" subtitle="制造商信息、水印与公开生效" steps={steps} stage={stage} />;
}
