import React from 'react';
import {
  ArrowRightOutlined, BarChartOutlined, BarcodeOutlined, BellOutlined, CheckOutlined, CloseOutlined,
  DashboardOutlined, DeleteOutlined, DownloadOutlined, EditOutlined, FileExcelOutlined, FileProtectOutlined,
  FileTextOutlined, GlobalOutlined, InfoCircleOutlined, MailOutlined, PlusOutlined, ProductOutlined,
  QrcodeOutlined, SafetyCertificateOutlined, SearchOutlined, SettingOutlined, TeamOutlined,
} from '@ant-design/icons';
import './guide-shots.css';

/* 通用浏览器外框：所有界面示意图共用一个"截图"外壳 */
export function ShotFrame({ path, caption, children, className = '' }) {
  return (
    <figure className={`gb-shot ${className}`}>
      <div className="gb-topbar">
        <span className="gb-dots"><i /><i /><i /></span>
        <span className="gb-path">{path}</span>
        <span className="gb-tag">界面示意</span>
      </div>
      <div className="gb-screen">{children}</div>
      {caption && <figcaption><InfoCircleOutlined /> {caption}</figcaption>}
    </figure>
  );
}

const Btn = ({ children, kind = '' }) => <button type="button" className={`gb-btn ${kind}`}>{children}</button>;

function MiniSide({ active }) {
  const items = [
    ['工作台', DashboardOutlined], ['产品信息', ProductOutlined], ['产品模板', FileTextOutlined],
    ['访问统计', BarChartOutlined], ['线索收集', MailOutlined], ['成员与企业', TeamOutlined],
  ];
  return (
    <aside className="gb-side">
      <div className="gb-brand"><span className="gb-mark">B</span><span>硬蚂电池追溯<small>电池法规追溯服务</small></span></div>
      {items.map(([label, Icon]) => (
        <div key={label} className={`gb-side-item${active === label ? ' active' : ''}`}><Icon /><span>{label}</span></div>
      ))}
      <div className="gb-side-foot">EU Battery Regulation<br />2023 / 1542</div>
    </aside>
  );
}

function Stat({ label, value, sub, warn }) {
  return <div className="gb-stat"><small>{label}</small><b className={warn ? 'warn' : ''}>{value}</b><span>{sub}</span></div>;
}

function Field({ label, required, shared, value, placeholder, hint, wide }) {
  return (
    <div className={`gb-field${wide ? ' wide' : ''}`}>
      <label>{label}{required && <em> *</em>}{shared && <i>共享</i>}{hint && <u>{hint}</u>}</label>
      <div className={`gb-input${placeholder ? ' ph' : ''}`}>{value || placeholder}</div>
    </div>
  );
}

/* 1. 工作台 */
export function DashboardShot() {
  return <ShotFrame path="工作台 / 仪表盘" caption="欢迎横幅右侧可直达「管理产品」；报告预警按到期紧迫度排序，点击「去处理」直接跳转到对应产品的高亮附件。">
    <div className="gb-ui">
      <MiniSide active="工作台" />
      <div className="gb-main">
        <div className="gb-welcome"><div><h5>张工，欢迎回来</h5><p>示例电池有限公司 的电池法规信息与客户访问，一目了然。</p></div><Btn kind="primary">管理产品 <ArrowRightOutlined /></Btn></div>
        <div className="gb-stat-grid">
          <Stat label="产品档案" value="128" sub="96 个已发布" />
          <Stat label="追溯二维码" value="246" sub="支持三种生成维度" />
          <Stat label="今日访问" value="1,842" sub="累计 38,291 次" />
          <Stat label="报告预警" value="3" sub="30 天内到期或已过期" warn />
        </div>
        <div className="gb-two-col">
          <div className="gb-panel">
            <div className="gb-panel-head"><b>报告有效期预警</b><span>近 30 天</span></div>
            <table className="gb-table">
              <thead><tr><th>产品</th><th>报告名称</th><th>有效期至</th><th>状态</th><th>操作</th></tr></thead>
              <tbody>
                <tr><td>聚合物锂离子电池 · 1260110</td><td>IEC 62133-2</td><td>2026-11-28</td><td><span className="gb-pill warn">5 天后到期</span></td><td className="gb-link">去处理</td></tr>
                <tr><td>磷酸铁锂电池 · 601662</td><td>UN38.3 测试报告</td><td>2026-12-02</td><td><span className="gb-pill warn">9 天后到期</span></td><td className="gb-link">去处理</td></tr>
                <tr><td>钴酸锂电池 · 802440</td><td>MSDS 安全数据表</td><td>2026-09-30</td><td><span className="gb-pill danger">已过期 54 天</span></td><td className="gb-link">去处理</td></tr>
              </tbody>
            </table>
          </div>
          <div className="gb-panel">
            <div className="gb-panel-head"><b>发布流程引导</b></div>
            <div className="gb-guide-steps">
              <div><i>01</i><div><b>建立产品档案</b><p>使用模板或 Excel 导入，补充批次与检测报告</p></div></div>
              <div><i>02</i><div><b>直接发布</b><p>具有发布权限的成员可立即更新公开档案</p></div></div>
              <div><i>03</i><div><b>生成追溯二维码</b><p>按批次、型号或客户单号生成，并查看访问数据</p></div></div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </ShotFrame>;
}

/* 2. 产品信息列表 */
export function ProductsShot() {
  const rows = [
    ['聚合物锂离子电池', '1260110', '主产品', '20261005-001', '已发布', '628'],
    ['磷酸铁锂电池', '601662', '客户 A · 欧盟版', 'PO-2026070589', '已发布', '517'],
    ['钴酸锂电池', '802440', '主产品', '20261120-003', '草稿', '0'],
  ];
  return <ShotFrame path="产品信息 / 产品列表" caption="页头三个动作：下载 Excel 模板、批量导入、新建产品。点击表格行的空白处可展开，管理该产品的二维码与子产品。">
    <div className="gb-ui">
      <MiniSide active="产品信息" />
      <div className="gb-main">
        <div className="gb-page-head">
          <div><h5>产品信息</h5><p>配置完整电池档案并直接发布至公开追溯页；展开产品行可管理子产品与发布二维码。</p></div>
          <div className="gb-actions"><Btn><FileExcelOutlined /> Excel 导入模板</Btn><Btn><DownloadOutlined /> 批量导入</Btn><Btn kind="primary"><PlusOutlined /> 新建产品</Btn></div>
        </div>
        <div className="gb-filter">
          <span className="gb-input ph"><SearchOutlined /> 搜索型号、名称、批次或客户单号</span>
          <span className="gb-select">状态：草稿 / 待发布 / 已发布 ▾</span>
          <Btn>查询</Btn>
          <div className="gb-filter-right"><Btn>批量发布</Btn><Btn>按中文翻译</Btn><Btn>批量导出</Btn></div>
        </div>
        <table className="gb-table gb-prod-table">
          <thead><tr><th>型号 / 产品</th><th>对内命名</th><th>批次 / 客户单号</th><th>状态</th><th>访问</th><th>操作</th></tr></thead>
          <tbody>
            {rows.map(([name, model, internal, batch, status, views]) => (
              <tr key={model}>
                <td><b>{name}</b><small>{model} · 聚合物锂离子电池</small></td>
                <td>{internal}</td><td>{batch}</td>
                <td><span className={`gb-pill ${status === '已发布' ? 'ok' : 'gray'}`}>{status}</span></td>
                <td>{views}</td>
                <td className="gb-link">预览 · 编辑 · 复制 · 直接发布 · 更多</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="gb-expand-hint"><span>▾</span> 点击行空白处展开：二维码（型号 / 批次 / 客户单号）、子产品、一键补齐</div>
      </div>
    </div>
  </ShotFrame>;
}

/* 3. 新建产品编辑抽屉 */
export function ProductFormShot() {
  return <ShotFrame path="产品信息 / 新建产品信息（编辑抽屉）" caption="抽屉顶部提供「版本历史」与「预览发布效果」；内容语言下拉切换编辑语种，五个标签页依次填写，核对后点「保存产品」写入服务器。">
    <div className="gb-ui gb-drawer-bg">
      <MiniSide active="产品信息" />
      <div className="gb-main gb-dimmed"><div className="gb-page-head"><h5>产品信息</h5></div><div className="gb-filter"><span className="gb-input ph">搜索型号、名称…</span></div></div>
      <div className="gb-drawer">
        <div className="gb-drawer-head">
          <div><b>新建产品信息</b><small>配置完整档案 · 草稿</small></div>
          <div className="gb-actions"><Btn>版本历史</Btn><Btn>预览发布效果</Btn><Btn>取消</Btn><Btn kind="primary">保存产品</Btn></div>
        </div>
        <div className="gb-drawer-body">
          <div className="gb-template-bar"><span>从产品模板快速开始</span><span className="gb-select">选择模板，自动填写大部分内容 ▾</span></div>
          <div className="gb-lang-row"><span>内容语言</span><span className="gb-select sm">中文（简体） ▾</span><span className="gb-hint">切换语言不会清空已填写内容；未翻译字段公开时优先回退英文</span></div>
          <div className="gb-tabs"><span className="active">识别与制造</span><span>规格与运行</span><span>材料与环境</span><span>安全与合规</span><span>检测报告与合规附件</span></div>
          <div className="gb-form-grid">
            <Field label="对内命名（仅内部可见）" value="主产品" />
            <Field label="产品名称（当前语言）" required value="聚合物锂离子电池" />
            <Field label="产品型号" required value="1260110" />
            <Field label="电池类别" value="锂离子电池 ▾" />
            <Field label="生产批次" shared value="20261005-001" />
            <Field label="订单号" shared value="PO-2026070589" />
            <Field label="法规信息版本" shared value="(EU) 2023/1542" />
            <Field label="制造日期" shared placeholder="例如：2026/10" />
          </div>
          <div className="gb-images"><span>产品图片（选填，所有语言共享）</span><div><div className="gb-img-slot"><PlusOutlined /><small>上传图片</small></div><div className="gb-img-slot filled">图 1</div><div className="gb-img-slot filled">图 2</div></div></div>
        </div>
        <div className="gb-drawer-foot"><CheckOutlined /> 已保存到服务器 · 10:24</div>
      </div>
    </div>
  </ShotFrame>;
}

/* 4. 多语言字段 */
export function LanguageShot() {
  const langs = ['中文（简体）', 'English', 'Deutsch', 'Français', 'Español', 'Italiano', 'Português', '한국어', '日本語', 'Русский'];
  return <ShotFrame path="新建产品 / 内容语言与共享字段" caption="标注「共享」的字段所有语言通用；其余字段按当前语言分别维护。公开页回退顺序为「目标语言 → 英文 → 中文」。">
    <div className="gb-flat">
      <div className="gb-lang-row spacious"><span>内容语言</span>
        <div className="gb-dd"><span className="gb-dd-trigger">中文（简体） ▾</span>
          <div className="gb-dd-menu">{langs.map((l, i) => <span key={l} className={i === 1 ? 'active' : ''}>{l}{i === 1 && <CheckOutlined />}</span>)}</div>
        </div>
        <span className="gb-hint">26 种语言：欧盟 24 种官方语言 + 中文 + 挪威语</span>
      </div>
      <div className="gb-notice"><InfoCircleOutlined /> 切换语言不会清空已填写内容；未翻译字段在公开页优先回退为英文，英文也缺失时才显示中文。</div>
      <div className="gb-form-grid two">
        <Field label="产品名称" hint="当前语言" value="聚合物锂离子电池" />
        <Field label="产品名称" hint="English" value="Polymer Li-ion Battery" />
        <Field label="产品型号" shared value="1260110" />
        <Field label="额定容量" shared value="4000 mAh" />
        <Field label="化学体系" hint="当前语言" value="Li-ion / LiCoO₂ / C" />
        <Field label="化学体系" hint="English" value="Li-ion / LCO" />
      </div>
      <div className="gb-translate-row"><span className="gb-pill ok">英文已就绪</span><span className="gb-hint">点击「保存产品」后自动补齐英文；其余 24 种语言在产品列表点击「主动翻译」生成。</span></div>
    </div>
  </ShotFrame>;
}

/* 5. 三模式内容区块 */
export function ContentBlockShot() {
  return <ShotFrame path="内容区块 / 三种编辑模式" caption="自由编排、逐项输入、轮播图 + 文案三种模式的内容同时保留，切换模式不会丢失；非中文语言只需修改文字。">
    <div className="gb-modes">
      <div className="gb-mode active">
        <div className="gb-mode-head"><b>自由编排</b><span>Quill 富文本</span></div>
        <div className="gb-quill-bar"><i>B</i><i>I</i><i>U</i><i>S</i><span>▾ 标题</span><i>≡</i><i>☰</i><i>🔗</i><i>▣</i></div>
        <div className="gb-quill-body"><b>安全警告</b><p>请勿将电池投入火中或自然环境；避免拆解、挤压或短路。电池鼓胀、漏液或异常发热时请立即停止使用。</p></div>
      </div>
      <div className="gb-mode">
        <div className="gb-mode-head"><b>逐项输入</b><span>一行一条 · 可配图标</span></div>
        <div className="gb-items">
          <div><span className="gb-ico">⚠</span><span>远离高温与火源</span><i>↑ ↓ ✕</i></div>
          <div><span className="gb-ico">⚠</span><span>不得拆卸、挤压、刺穿或短路</span><i>↑ ↓ ✕</i></div>
          <div><span className="gb-ico">⚠</span><span>鼓胀、漏液或异常发热时停用</span><i>↑ ↓ ✕</i></div>
          <button type="button">＋ 添加一条</button>
        </div>
      </div>
      <div className="gb-mode">
        <div className="gb-mode-head"><b>轮播图 + 文案</b><span>图文独立排序</span></div>
        <div className="gb-carousel">
          <div className="gb-carousel-imgs"><div className="active">图 1</div><div>图 2</div><div>图 3</div></div>
          <div className="gb-carousel-texts"><div>♻ 通过指定收集点单独回收</div><div>♻ 长期存放保持约 50% 电量</div></div>
        </div>
      </div>
    </div>
  </ShotFrame>;
}

/* 6. 报告上传（Tab 5） */
export function ReportAttachmentShot() {
  return <ShotFrame path="新建产品 / 检测报告与合规附件" caption="每份报告独立配置展示名称、编号、有效期与下载权限；可一次选择多个 PDF，单个不超过 30MB，最多 20 份。">
    <div className="gb-flat">
      <div className="gb-notice"><FileProtectOutlined /> 新建产品也可以直接添加报告：每份独立填写信息并可一次选择多个 PDF，保存产品时自动上传，最多 20 份。</div>
      <div className="gb-attach-intro"><span>附件类型</span><span className="gb-select sm">检测报告 ▾</span><span className="gb-select sm">证书 ▾</span><span className="gb-hint">批量上传后可统一调整类型、下载权限与有效期</span></div>
      <div className="gb-attach-card">
        <div className="gb-attach-head"><b><FileProtectOutlined /> 报告 1 · IEC 62133 测试报告.pdf</b><span className="gb-link"><DeleteOutlined /> 删除</span></div>
        <div className="gb-form-grid three">
          <Field label="展示名称" value="IEC 62133 测试报告" />
          <Field label="英文展示名称" value="IEC 62133 Test Report" />
          <Field label="报告 / 证书编号" value="IEC-2026-001" />
          <Field label="有效期至" value="2027-11-20" />
          <Field label="允许下载" value="◯ 可下载　● 仅在线预览" />
          <Field label="附件状态" value="待上传（保存产品时自动上传）" />
        </div>
        <div className="gb-upload-zone"><FileProtectOutlined /><span>选择这份报告的 PDF 文件</span><small>可一次选择多个 PDF · 单个不超过 30MB</small></div>
      </div>
      <div className="gb-notice warn"><BellOutlined /> 系统会在报告到期前 30 / 7 / 3 / 1 天发送邮件提醒；修改有效期后提醒按新日期重新计算。</div>
    </div>
  </ShotFrame>;
}

/* 7. 二维码生成弹窗 */
export function QrGenerateShot() {
  return <ShotFrame path="产品信息 / 生成追溯二维码" caption="二维码只记录维度值，始终指向最近一次发布的档案；批次与客户单号可一次添加多个（回车或逗号分隔），重复值自动跳过。">
    <div className="gb-modal-bg">
      <div className="gb-modal">
        <div className="gb-modal-head"><b>生成追溯二维码</b><CloseOutlined /></div>
        <div className="gb-modal-body">
          <div className="gb-notice"><QrcodeOutlined /> 二维码链接指向该产品最近一次发布的公开档案；内容更新并重新发布后，所有二维码自动同步新内容，无需重新生成。</div>
          <div className="gb-form-grid two">
            <Field label="选择产品" value="聚合物锂离子电池 · 1260110 ▾" />
            <Field label="生成维度" value="按生产批次生成 ▾" />
          </div>
          <Field label="追溯值（可一次添加多个）" wide value="20261005-001　×　20261102-004　×　20261120-003" />
          <div className="gb-hint">批次号 / 客户单号支持一次填多个；型号维度固定取产品型号。</div>
        </div>
        <div className="gb-modal-foot"><Btn>取消</Btn><Btn kind="primary">生成二维码</Btn></div>
      </div>
      <div className="gb-qr-card">
        <div className="gb-qr-img"><BarcodeOutlined /></div>
        <div><b>按型号 · 1260110</b><p>今日访问 <strong>128</strong>　累计 <strong>3,204</strong></p><div className="gb-link">下载 PNG · 复制链接</div></div>
      </div>
    </div>
  </ShotFrame>;
}

/* 8. 访问统计 */
export function TracesShot() {
  return <ShotFrame path="访问统计 / 趋势与来源" caption="趋势图支持 7 / 30 / 90 天等周期与产品筛选，可导出 CSV；二维码的生成与下载已收口到「产品信息」的展开面板。">
    <div className="gb-ui">
      <MiniSide active="访问统计" />
      <div className="gb-main">
        <div className="gb-page-head"><div><h5>访问统计</h5><p>统计公开档案的浏览量与访问来源。</p></div><Btn kind="primary">前往产品信息 · 发布二维码</Btn></div>
        <div className="gb-chart-panel">
          <div className="gb-chart-head"><span>周期 <b>近 30 天 ▾</b></span><span>产品 <b>全部产品 ▾</b></span><span className="gb-chart-meta">更新于 10:24</span><Btn>导出 CSV</Btn><Btn>刷新</Btn></div>
          <div className="gb-chart-summary"><div><small>周期访问量</small><b>5,842</b></div><div><small>日均访问量</small><b>195</b></div><div><small>有访问天数</small><b>28</b><small>/ 30</small></div></div>
          <svg className="gb-chart" viewBox="0 0 600 120" preserveAspectRatio="none">
            <defs><linearGradient id="gbfill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#4f9a70" stopOpacity="0.35" /><stop offset="1" stopColor="#4f9a70" stopOpacity="0" /></linearGradient></defs>
            <path d="M0,95 L40,80 L80,88 L120,55 L160,62 L200,40 L240,52 L280,30 L320,44 L360,25 L400,38 L440,18 L480,32 L520,12 L560,26 L600,8 L600,120 L0,120 Z" fill="url(#gbfill)" />
            <polyline points="0,95 40,80 80,88 120,55 160,62 200,40 240,52 280,30 320,44 360,25 400,38 440,18 480,32 520,12 560,26 600,8" fill="none" stroke="#2f7a53" strokeWidth="2" />
          </svg>
        </div>
        <div className="gb-two-col">
          <div className="gb-panel"><div className="gb-panel-head"><b>来源地区</b></div>
            <div className="gb-region"><span>德国</span><div><i style={{ width: '82%' }} /></div><b>2,148</b></div>
            <div className="gb-region"><span>法国</span><div><i style={{ width: '58%' }} /></div><b>1,520</b></div>
            <div className="gb-region"><span>中国</span><div><i style={{ width: '41%' }} /></div><b>1,076</b></div>
          </div>
          <div className="gb-panel"><div className="gb-panel-head"><b>最近访问</b></div>
            <table className="gb-table"><thead><tr><th>地区</th><th>IP</th><th>时间</th></tr></thead><tbody>
              <tr><td>德国 · 柏林</td><td>185.***.***.21</td><td>10:22</td></tr>
              <tr><td>法国 · 巴黎</td><td>82.***.***.118</td><td>10:17</td></tr>
              <tr><td>中国 · 深圳</td><td>113.***.***.64</td><td>10:05</td></tr>
            </tbody></table>
          </div>
        </div>
      </div>
    </div>
  </ShotFrame>;
}

/* 9. 发布确认 */
export function PublishShot() {
  return <ShotFrame path="产品信息 / 直接发布（确认）" caption="发布后立即更新公开档案，仅保留最近 3 个发布版本；可填写版本描述，并在首次发布时自动生成一张型号二维码。">
    <div className="gb-modal-bg center">
      <div className="gb-modal narrow">
        <div className="gb-modal-head"><b>直接发布产品</b><CloseOutlined /></div>
        <div className="gb-modal-body">
          <div className="gb-notice"><SafetyCertificateOutlined /> 当前产品信息将立即发布并更新公开档案，仅保留最近 3 个发布版本。已有二维码会自动展示新内容，无需重新生成。</div>
          <Field label="版本描述（选填，≤500 字）" wide placeholder="例如：更新 2026 年 Q4 检测报告与碳足迹说明" />
          <div className="gb-check-line"><span className="gb-check on"><CheckOutlined /></span> 首次发布时自动按型号生成一张二维码</div>
          <div className="gb-check-line"><span className="gb-check"><CheckOutlined /></span> 我已核对填写内容与上传报告的准确性</div>
        </div>
        <div className="gb-modal-foot"><Btn>取消</Btn><Btn kind="primary">确认发布</Btn></div>
      </div>
    </div>
  </ShotFrame>;
}
