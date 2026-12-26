import React, { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Input, Modal, Select, Spin, Tag, Tooltip, message } from 'antd';
import { EditOutlined, EyeOutlined, LockOutlined, MinusOutlined, PlusOutlined, RollbackOutlined, TranslationOutlined } from '@ant-design/icons';
import { can, useApp } from '../store';
import { ICON_GROUPS } from '../components/iconLibrary.js';
import { BatchModal, LeftPanel, RightPanel, TopBarTools } from '../components/label/LabelPanels.jsx';
import { useLabelStudio } from '../label/useLabelStudio.js';
import { LABEL_LANGUAGE_OPTIONS, productOptionLabel } from '../label/labelRender.js';
import { PX_PER_MM } from '../../../shared/labelModel.js';
import '../label/labelDesigner.css';

// 面板里的图标项没有 type，这里统一标成「内置符号」：插入、套用版式时才能取到七牛上的规范图形
const BUILTIN_ICONS = ICON_GROUPS.flatMap((group) => group.items).map((item) => ({ ...item, type: 'builtin' }));

/**
 * 进入排版页时要打开的排版 / 产品 / 二维码：
 * ?template=排版 id，&product=产品 id（用该产品填充占位符），&trace=二维码 id（锁定这张二维码），?new=1 新建。
 */
function readEntry() {
  const params = new URLSearchParams(window.location.search);
  const id = Number(params.get('template'));
  const productId = Number(params.get('product'));
  const traceId = Number(params.get('trace'));
  return {
    templateId: Number.isSafeInteger(id) && id > 0 ? id : null,
    productId: Number.isSafeInteger(productId) && productId > 0 ? productId : null,
    traceId: Number.isSafeInteger(traceId) && traceId > 0 ? traceId : null,
    fresh: params.get('new') === '1',
  };
}

/** 标签排版：拖拽编排标签版式，保存后可打印、下载 PDF、按流水号批量导出。 */
export default function LabelDesigner() {
  const { company } = useApp();
  const navigate = useNavigate();
  const editable = can(company, 'edit');
  // 只在进入时读一次地址栏；之后地址栏改为跟随页面当前状态
  const entry = useMemo(readEntry, []);
  const studio = useLabelStudio({ editable, initial: entry, icons: BUILTIN_ICONS });
  const { elements, selectedId, size, view, busy, busyText, name, dirty } = studio;

  /** 把早期版式里写死的英文说明和示例内容改成占位符，这样切换标签语言时内容才会跟着变。 */
  const placeholderize = () => {
    const { captions } = studio.placeholderizeTexts();
    if (!captions) message.info('没有找到可以转换的固定文字：只识别「说明文字: 内容」的写法，例如 Extinguishing agent:、Importer:');
    else message.success(`已把 ${captions} 处说明文字改成占位符，请检查画布后保存`);
  };

  if (!company) return <div className="page-loading"><Spin size="large" /></div>;

  return (
    <div className="label-designer">
      <header className="ld-top">
        <Button icon={<RollbackOutlined />} onClick={() => studio.switchTo(() => navigate('/labels'))}>标签管理</Button>
        <div className="ld-heading">
          <div className="ld-name-row">
            <h1 className="ld-name" title={name}>{name}{dirty && <i className="ld-dirty">未保存</i>}</h1>
            {editable && studio.currentId && (
              <Tooltip title="改名">
                <Button className="ld-rename" type="text" size="small" icon={<EditOutlined />} aria-label="改名" onClick={() => { studio.setRenameValue(name); studio.setRenameOpen(true); }} />
              </Tooltip>
            )}
          </div>
          <span className="ld-sub">标签排版 · {studio.preview
            ? (studio.lock ? '预览内容按这张二维码的信息填充' : '预览内容按所选产品填充')
            : '文字里的 {…} 是占位符，点「预览」查看实际内容'}</span>
        </div>
        {studio.lock ? (
          <Tooltip title="从二维码列表进入：型号、名称取这张二维码所属的产品，批次号 / 客户单号按它的维度值，「产品追溯链接」固定编码它的链接。解除后可以换产品预览。">
            <Tag icon={<LockOutlined />} color="green" className="ld-lock" closable onClose={studio.releaseTrace}>
              已锁定二维码：{studio.lock.title}
            </Tag>
          </Tooltip>
        ) : (
          <Select
            className="ld-product" allowClear showSearch optionFilterProp="label" placeholder="选择预览产品（不保存）" aria-label="预览产品"
            value={studio.productId ?? undefined}
            options={studio.products.map((item) => ({ value: item.id, label: productOptionLabel(item) }))}
            onChange={studio.changeProduct}
          />
        )}
        <Tooltip title="标签的语言：产品名称、电池类别、原材料、企业名称与地址等按所选语言填入占位符，标签只有中文和英文，没有英文译文的内容显示中文。版式里自己填写的固定文字不会自动翻译。">
          <Select
            className="ld-language" popupMatchSelectWidth={false} showSearch optionFilterProp="label" aria-label="标签语言"
            value={studio.language} options={LABEL_LANGUAGE_OPTIONS} onChange={studio.setLanguage}
          />
        </Tooltip>
        {editable && (
          <Tooltip title={studio.preview
            ? '退出预览后回到编辑状态：文字原样显示（占位符不替换），可以继续拖拽、修改元素'
            : '预览：按所选产品与标签语言把占位符换成实际内容，与打印效果一致；没填写的内容整行不显示。预览时画布不能编辑'}>
            <Button className="ld-preview" icon={<EyeOutlined />} type={studio.preview ? 'primary' : 'default'} aria-pressed={studio.preview}
              onClick={() => studio.changePreview(!studio.preview)}>
              {studio.preview ? '退出预览' : '预览'}
            </Button>
          </Tooltip>
        )}
        {editable && (
          <Tooltip title="把版式里写死的说明文字（如 Extinguishing agent:、Importer:）和示例内容改成占位符。转换后说明文字随「标签语言」显示，内容取当前产品与企业资料，保存后生效；不合适的地方可以再手动修改。">
            <Button className="ld-placeholderize" icon={<TranslationOutlined />} onClick={placeholderize}>固定文字转占位符</Button>
          </Tooltip>
        )}
        <TopBarTools
          size={size} editable={editable} busy={busy} currentId={studio.currentId}
          onSize={studio.applySize} onApplyLayout={studio.applyLayout} onSave={studio.save}
          onPrint={() => studio.runExport([], 'print')} onExportPdf={() => studio.runExport([], 'pdf')}
          onExportBatch={() => studio.setBatchOpen(true)}
          onNew={() => studio.switchTo(studio.newTemplate)} onCopy={studio.copyTemplate}
          onDelete={studio.removeTemplate}
        />
      </header>
      <div className="ld-body">
        <LeftPanel
          templates={studio.templates} currentId={studio.currentId} icons={BUILTIN_ICONS} editable={editable && !studio.preview}
          onOpen={(id) => { if (id !== studio.currentId) studio.switchTo(() => studio.openTemplate(id)); }}
          onAddIcon={studio.addIcon}
          onAddText={studio.addText}
          onAddQrcode={studio.addQrcode}
          onAddBox={studio.addBox}
          onUploadImage={studio.uploadImage}
        />
        <main className="ld-center">
          <div className="ld-stagebar">
            <div className="ld-zoom">
              <Button size="small" icon={<MinusOutlined />} aria-label="缩小" onClick={() => studio.stepZoom(0.8)} />
              <Select
                size="small" className="ld-zoom-select" value={studio.zoomValue} aria-label="缩放比例" popupMatchSelectWidth={false}
                options={[{ value: 'fit', label: '适应窗口' }, ...[0.5, 0.75, 1, 1.5, 2, 3, 4].map((step) => ({ value: String(step), label: `${Math.round(step * 100)}%` }))]}
                onChange={studio.changeZoom}
              />
              <Button size="small" icon={<PlusOutlined />} aria-label="放大" onClick={() => studio.stepZoom(1.25)} />
              <span className="ld-sub">{(view.zoom * PX_PER_MM).toFixed(2)} px/mm</span>
            </div>
            <span className="ld-sub ld-stage-hint" role="status">
              {busy && busyText
                ? busyText
                : (studio.preview
                  ? '预览中：显示的是打印出来的内容，没填写的内容整行不显示；点「退出预览」继续排版'
                  : '点击元素可拖拽，拖四角改大小；方向键微调；Ctrl / ⌘ + 滚轮缩放，滚轮平移')}
            </span>
          </div>
          <div className="ld-stage">
            <div className="ld-canvas-wrap" role="application" aria-label="标签画布">
              <canvas ref={studio.stageRef} />
            </div>
          </div>
        </main>
        <RightPanel
          elements={elements} selectedId={selectedId} editable={editable && !studio.preview} hasProduct={Boolean(studio.productId)}
          traceLocked={Boolean(studio.lock)}
          traceUrlById={studio.ctx.traceUrlById} traceIdByType={studio.ctx.traceIdByType} values={studio.ctx.values}
          onSelect={studio.selectElement} onUpdate={studio.updateElement} onMove={studio.moveLayer}
          onCopy={studio.copyElement} onDelete={studio.removeElement} onReplaceImage={studio.replaceImage}
        />
      </div>
      <BatchModal
        open={studio.batchOpen} busy={busy} elementCount={elements.length} usesSn={studio.usesSn}
        onClose={() => studio.setBatchOpen(false)} onExport={studio.runExport}
      />
      <Modal title="排版改名" open={studio.renameOpen} okText="保存" cancelText="取消" onOk={studio.renameTemplate} onCancel={() => studio.setRenameOpen(false)}>
        <Input aria-label="排版名称" maxLength={120} value={studio.renameValue} onChange={(event) => studio.setRenameValue(event.target.value)} onPressEnter={studio.renameTemplate} />
      </Modal>
    </div>
  );
}
