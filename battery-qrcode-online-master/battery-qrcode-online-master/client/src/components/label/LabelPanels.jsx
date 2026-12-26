import React, { useMemo, useState } from 'react';
import { Alert, Button, Dropdown, Input, InputNumber, Modal, Popover, Select, Tooltip, Upload } from 'antd';
import {
  AlignCenterOutlined, AlignLeftOutlined, AlignRightOutlined, AppstoreOutlined, ArrowDownOutlined, ArrowUpOutlined,
  BoldOutlined, BorderOutlined, ColumnWidthOutlined, CopyOutlined, DeleteOutlined, FilePdfOutlined, FontSizeOutlined,
  MoreOutlined, PictureOutlined, PlusOutlined, PrinterOutlined, QrcodeOutlined, SaveOutlined, ScanOutlined,
} from '@ant-design/icons';
import IconGlyph from '../IconGlyph.jsx';
import {
  LIMITS, LAYOUT_PRESETS, MIN_QR_MM, MIN_SYMBOL_MM, PLACEHOLDERS, PLACEHOLDER_GROUPS, PLACEHOLDER_NAMES, PX_PER_MM, QR_CONTENT_OPTIONS, QR_CUSTOM,
  SIZE_PRESETS, TRACE_TYPES, elementLabel, elementSummary, minSizeOf, qrContentOf, qrOptionOf, qrPatchOf, traceTypeLabel,
} from '../../../../shared/labelModel.js';

const disabledProps = (disabled) => (disabled ? { disabled: true } : {});

/**
 * 顶栏右侧的工具区：标签尺寸、套用版式，以及保存、打印 / 导出、排版操作（新建 / 复制 / 改名 / 删除）。
 * 标签尺寸与套用版式从左侧栏挪到这里，左侧栏留给最常用的符号图标与新增元素；改名在标签名称旁的画笔图标。
 */
export function TopBarTools({
  size, editable, busy, currentId,
  onSize, onApplyLayout, onSave, onPrint, onExportPdf, onExportBatch, onNew, onCopy, onDelete,
}) {
  const presetKey = SIZE_PRESETS.some((item) => item.width === size.width && item.height === size.height)
    ? `${size.width}x${size.height}` : 'custom';
  const changePreset = (key) => {
    const preset = SIZE_PRESETS.find((item) => `${item.width}x${item.height}` === key);
    if (preset) onSize({ width: preset.width, height: preset.height });
  };
  const changeMm = (key) => (value) => { if (value != null) onSize({ ...size, [key]: value }); };
  const locked = !editable || !currentId;
  return (
    <div className="ld-top-tools">
      <Popover
        trigger="click" placement="bottomRight" overlayClassName="ld-size-popover"
        content={(
          <div className="ld-size-fields">
            <Select
              value={presetKey} onChange={changePreset} disabled={!editable} aria-label="标签尺寸预设"
              options={[...SIZE_PRESETS.map((item) => ({ value: `${item.width}x${item.height}`, label: item.label })), { value: 'custom', label: '自定义尺寸' }]}
            />
            <div className="ld-inline">
              <InputNumber aria-label="宽度（毫米）" min={10} max={300} step={0.5} precision={2} value={size.width} disabled={!editable} onChange={changeMm('width')} />
              <span>×</span>
              <InputNumber aria-label="高度（毫米）" min={10} max={300} step={0.5} precision={2} value={size.height} disabled={!editable} onChange={changeMm('height')} />
              <span>mm</span>
            </div>
            <p className="ld-tip">打印尺寸 10–300 mm，按实际标签纸的宽度 × 高度填写。</p>
          </div>
        )}
      >
        <Button icon={<ColumnWidthOutlined />} aria-label="标签尺寸">{size.width} × {size.height} mm</Button>
      </Popover>
      <Dropdown
        trigger="click" disabled={!editable} placement="bottomRight"
        menu={{ items: LAYOUT_PRESETS.map((item) => ({ key: item.key, label: item.label })), onClick: ({ key }) => onApplyLayout?.(key) }}
      >
        <Button icon={<AppstoreOutlined />} disabled={!editable}>套用版式</Button>
      </Dropdown>
      <Button type="primary" icon={<SaveOutlined />} disabled={!editable} loading={busy} onClick={onSave}>保存排版</Button>
      <Dropdown
        trigger="click" placement="bottomRight"
        menu={{
          items: [
            { key: 'print', icon: <PrinterOutlined />, label: '打印', disabled: busy },
            { key: 'pdf', icon: <FilePdfOutlined />, label: '导出 PDF', disabled: busy },
            { type: 'divider' },
            { key: 'batch', icon: <ScanOutlined />, label: '按流水号批量导出', disabled: busy },
          ],
          onClick: ({ key }) => {
            if (key === 'print') onPrint();
            else if (key === 'pdf') onExportPdf();
            else if (key === 'batch') onExportBatch();
          },
        }}
      >
        <Button icon={<PrinterOutlined />} disabled={busy}>打印 / 导出</Button>
      </Dropdown>
      <Dropdown
        trigger="click" placement="bottomRight"
        menu={{
          items: [
            { key: 'new', icon: <PlusOutlined />, label: '新建' },
            { key: 'copy', icon: <CopyOutlined />, label: '复制', disabled: locked || busy },
            { type: 'divider' },
            { key: 'delete', icon: <DeleteOutlined />, label: '删除', danger: true, disabled: locked },
          ],
          onClick: ({ key }) => {
            if (key === 'new') onNew();
            else if (key === 'copy') onCopy();
            else if (key === 'delete') onDelete();
          },
        }}
      >
        <Button aria-label="排版操作" icon={<MoreOutlined />} />
      </Dropdown>
    </div>
  );
}

/** 左侧：符号图标、新增元素、我的排版。 */
export function LeftPanel({
  templates, currentId, icons, editable,
  onOpen, onAddIcon, onAddText, onAddQrcode, onAddBox, onUploadImage,
}) {
  const toolButton = (icon, label, onClick) => (
    <Button {...disabledProps(!editable)} icon={icon} onClick={onClick}>{label}</Button>
  );
  return (
    <aside className="ld-panel ld-left">
      <section>
        <h4 className="ld-title">符号图标 <span className="ld-sub">点击插入</span></h4>
        <div className="ld-icons">
          {icons.map((item) => (
            <Tooltip key={item.key} title={item.label}>
              <button type="button" className="ld-icon" aria-label={`插入${item.label}`} disabled={!editable} onClick={() => onAddIcon(item)}>
                <IconGlyph item={{ type: 'builtin', key: item.key }} size={22} />
              </button>
            </Tooltip>
          ))}
        </div>
        <p className="ld-tip">内置法规符号为矢量图形，导出时按 300dpi 输出，打印不虚。</p>
      </section>
      <section>
        <h4 className="ld-title">新增元素</h4>
        <div className="ld-btn-grid">
          {toolButton(<FontSizeOutlined />, '文字', onAddText)}
          {toolButton(<QrcodeOutlined />, '二维码', onAddQrcode)}
          {toolButton(<BorderOutlined />, '方框', onAddBox)}
          <Upload
            accept="image/png,image/jpeg,image/webp" showUploadList={false} disabled={!editable}
            beforeUpload={(file) => { onUploadImage(file); return false; }}
          >
            <Button {...disabledProps(!editable)} icon={<PictureOutlined />}>上传图片</Button>
          </Upload>
        </div>
        <p className="ld-tip">图片支持透明底 PNG，建议不低于 300dpi。</p>
      </section>
      <section>
        <h4 className="ld-title">我的排版 <b>{templates.total} / {templates.limit}</b></h4>
        <div className="ld-tpl-list">
          {templates.items.map((item) => (
            <button
              key={item.id} type="button" className={`ld-tpl${item.id === currentId ? ' is-active' : ''}`}
              title={item.name} onClick={() => onOpen(item.id)}
            >
              <span className="ld-tpl-name">{item.name}</span>
              <span className="ld-tpl-meta">{item.widthMm} × {item.heightMm} mm · {item.elementCount} 个元素</span>
            </button>
          ))}
          {!templates.items.length && <p className="ld-tip">还没有保存的排版，从右上角「⋯」里新建。</p>}
        </div>
      </section>
    </aside>
  );
}

function NumberField({ label, value, min, step = 1, precision = 0, onChange }) {
  return (
    <label className="ld-field">
      <span>{label}</span>
      <InputNumber aria-label={label} size="small" min={min} step={step} precision={precision} value={Math.round(value * 100) / 100} onChange={(next) => { if (next != null) onChange(next); }} />
    </label>
  );
}

/** 位置与尺寸：文字高度由内容自动撑开，只提供宽度。 */
function GeometryFields({ element, onUpdate }) {
  const sized = element.type !== 'text';
  // 印得出来的最小尺寸：二维码 9mm、合规符号图形 6mm，拖不小也填不小
  const min = minSizeOf(element);
  const minHint = !min ? ''
    : (element.type === 'qrcode'
        ? `二维码不能小于 ${MIN_QR_MM} × ${MIN_QR_MM} mm，再小印出来扫不出。`
        : `符号图形不能小于 ${MIN_SYMBOL_MM} mm（当前宽高比下最小 ${(min.width / PX_PER_MM).toFixed(1)} × ${(min.height / PX_PER_MM).toFixed(1)} mm）。`);
  const setSize = (key) => (value) => {
    // 图片与二维码保持等比：改一边时另一边跟着变
    if ((element.type === 'image' || element.type === 'qrcode') && element[key] > 0) {
      const otherKey = key === 'width' ? 'height' : 'width';
      onUpdate({ [key]: value, [otherKey]: Math.round((value * element[otherKey]) / element[key] * 100) / 100 });
      return;
    }
    onUpdate({ [key]: value });
  };
  return (
    <>
      <div className="ld-fields">
        <NumberField label="X" value={element.x} min={-2000} onChange={(x) => onUpdate({ x })} />
        <NumberField label="Y" value={element.y} min={-2000} onChange={(y) => onUpdate({ y })} />
        <NumberField label="宽" value={element.width} min={min?.width ?? 4} onChange={setSize('width')} />
        {sized && <NumberField label="高" value={element.height} min={min?.height ?? 2} onChange={setSize('height')} />}
      </div>
      {minHint && <p className="ld-tip">{minHint}</p>}
    </>
  );
}

/**
 * 插入字段：按产品信息 / 企业信息 / 联系方式分组，点击把占位符追加到内容末尾。
 * onInsert(key) 由调用方决定追加到哪一段内容（文字元素的内容，或二维码的自定义内容）。
 */
function PlaceholderChips({ onInsert }) {
  return (
    <div className="ld-chips">
      <span className="ld-chips-label">插入字段</span>
      {PLACEHOLDER_GROUPS.map((group) => (
        <span key={group} className="ld-chip-group">
          <span className="ld-chip-group-name">{group}</span>
          {PLACEHOLDERS.filter((item) => item.group === group).map((item) => (
            <button
              key={item.key} type="button" className="ld-chip" onClick={() => onInsert(item.key)}
              title={`${item.desc}；点击追加到末尾`}
            >
              {PLACEHOLDER_NAMES[item.key]}
            </button>
          ))}
        </span>
      ))}
    </div>
  );
}

function TextPanel({ element, onUpdate }) {
  const insertPlaceholder = (key) => onUpdate({ text: `${element.text}${key}`.slice(0, 500) });
  return (
    <>
      <label className="ld-field ld-field-stack">
        <span>内容</span>
        <Input.TextArea aria-label="文字内容" autoSize={{ minRows: 2, maxRows: 5 }} value={element.text} onChange={(event) => onUpdate({ text: event.target.value.slice(0, 500) })} />
      </label>
      <PlaceholderChips onInsert={insertPlaceholder} />
      <div className="ld-fields">
        <NumberField label="字号" value={element.fontSize} min={0.1} max={400} step={0.5} precision={1} onChange={(fontSize) => onUpdate({ fontSize })} />
        <label className="ld-field ld-field-check">
          <span>加粗</span>
          <Button size="small" type={element.bold ? 'primary' : 'default'} icon={<BoldOutlined />} aria-label="加粗" onClick={() => onUpdate({ bold: !element.bold })} />
        </label>
      </div>
      <div className="ld-fields">
        <label className="ld-field">
          <span>对齐</span>
          <span className="ld-segment">
            {[[<AlignLeftOutlined key="l" />, 'left'], [<AlignCenterOutlined key="c" />, 'center'], [<AlignRightOutlined key="r" />, 'right']].map(([icon, align]) => (
              <button key={align} type="button" className={`ld-segment-btn${element.align === align ? ' is-active' : ''}`} aria-label={`对齐方式：${align}`} onClick={() => onUpdate({ align })}>{icon}</button>
            ))}
          </span>
        </label>
        <label className="ld-field">
          <span>颜色</span>
          <input type="color" className="ld-color" aria-label="文字颜色" value={element.color} onChange={(event) => onUpdate({ color: event.target.value })} />
        </label>
      </div>
    </>
  );
}

/**
 * 二维码属性：编码内容用下拉选，操作员不需要手写 {SN} 这类占位符。
 * traceLocked：排版页锁定了某一张二维码（从二维码列表进入），「产品追溯链接」不再按维度选择，固定编码这张二维码的链接。
 */
function QrcodePanel({ element, onUpdate, values, traceUrlById, traceIdByType, hasProduct, traceLocked = false }) {
  const option = qrOptionOf(element);
  const isTrace = element.qrMode === 'trace';
  const issued = TRACE_TYPES.filter((item) => traceIdByType[item.value]);
  const content = qrContentOf(element, { values, traceUrlById, traceIdByType });
  const insertPlaceholder = (key) => onUpdate({ qrText: `${element.qrText}${key}`.slice(0, 500) });
  return (
    <>
      <div className="ld-field ld-field-stack">
        <span>编码内容</span>
        <Select
          aria-label="二维码编码内容" size="small" className="ld-full" value={option}
          options={[
            ...QR_CONTENT_OPTIONS,
            { value: QR_CUSTOM, label: '自定义内容（可组合多个字段）', group: '其它' },
          ]}
          onChange={(next) => onUpdate(qrPatchOf(next))}
        />
      </div>
      {option === QR_CUSTOM && (
        <>
          <label className="ld-field ld-field-stack">
            <span>内容</span>
            <Input aria-label="二维码内容" size="small" value={element.qrText} onChange={(event) => onUpdate({ qrText: event.target.value.slice(0, 500) })} />
          </label>
          <PlaceholderChips onInsert={insertPlaceholder} />
        </>
      )}
      {isTrace ? (
        traceLocked ? (
          <p className="ld-tip">
            {content
              ? <>已锁定二维码：「产品追溯链接」固定编码这张二维码的链接，不用选维度；编码 {content}</>
              : '取不到这张二维码的链接，该二维码不会导出，请回到二维码列表重新进入。'}
          </p>
        ) : (
          <>
            <p className="ld-tip">打印时自动编码该产品已签发的「{traceTypeLabel(element.traceType)}」二维码；同一个标签可被多个产品引用，无需逐个配置。</p>
            <p className="ld-tip">
              {!hasProduct
                ? '在顶部选择预览产品即可预览；取不到链接的二维码不会导出。'
                : content
                  ? <>当前预览产品已签发：{issued.map((item) => item.label).join('、')}二维码；编码 {content}</>
                  : (traceIdByType.model
                      ? `当前预览产品还没有签发「${traceTypeLabel(element.traceType)}」二维码（已签发：${issued.map((item) => item.label).join('、') || '无'}），请先到「产品信息」里签发。`
                      : '当前预览产品还没有签发任何二维码，请先到「产品信息」里签发。取不到链接的二维码不会导出。')}
            </p>
          </>
        )
      ) : <p className="ld-tip">实际编码：{content || '（空）'}；批量导出时「流水号」逐个替换成对应的号。</p>}
    </>
  );
}

/** 右侧：元素属性 + 图层列表（最上层在最前）。 */
export function RightPanel({ elements, selectedId, editable, hasProduct, traceUrlById, traceIdByType, values, traceLocked, onSelect, onUpdate, onMove, onCopy, onDelete, onReplaceImage }) {
  const selected = elements.find((item) => item.id === selectedId) || null;
  const layers = useMemo(() => [...elements].reverse(), [elements]);
  const update = (patch) => editable && selected && onUpdate(selected.id, patch);
  return (
    <aside className="ld-panel ld-right">
      <section>
        <h4 className="ld-title">元素属性</h4>
        {!selected && <p className="ld-tip ld-tip-center">还没有选中元素<br />从左侧添加一个，或点击画布上的元素</p>}
        {selected && (
          <div className="ld-props">
            <div className="ld-props-head"><b>{elementLabel(selected)}</b><span className="ld-sub">{elementSummary(selected)}</span></div>
            {selected.type === 'text' && <TextPanel element={selected} onUpdate={update} />}
            {selected.type === 'qrcode' && (
              <QrcodePanel
                element={selected} onUpdate={update} values={values} hasProduct={hasProduct} traceLocked={traceLocked}
                traceUrlById={traceUrlById} traceIdByType={traceIdByType}
              />
            )}
            {selected.type === 'box' && (
              <div className="ld-fields">
                <NumberField label="线宽" value={selected.strokeWidth} min={0} max={20} step={0.5} precision={1} onChange={(strokeWidth) => update({ strokeWidth })} />
              </div>
            )}
            {selected.type === 'image' && (
              <div className="ld-fields">
                <label className="ld-field ld-field-grow">
                  <span>名称</span>
                  <Input aria-label="图片名称" size="small" value={selected.name || ''} onChange={(event) => update({ name: event.target.value.slice(0, 80) })} />
                </label>
                <Upload accept="image/png,image/jpeg,image/webp" showUploadList={false} beforeUpload={(file) => { onReplaceImage(selected.id, file); return false; }}>
                  <Button size="small" disabled={!editable}>替换图片</Button>
                </Upload>
              </div>
            )}
            <GeometryFields element={selected} onUpdate={update} />
            {!editable && <p className="ld-tip">当前账号只有查看权限，不能修改排版。</p>}
          </div>
        )}
      </section>
      <section>
        <h4 className="ld-title">图层 <b>{elements.length} 个</b></h4>
        <p className="ld-tip">上层的元素压在下层上面，用上下箭头调整顺序。</p>
        <div className="ld-layers">
          {layers.map((item, index) => (
            <div key={item.id} className={`ld-layer${item.id === selectedId ? ' is-active' : ''}`} onClick={() => onSelect(item.id)}>
              <span className="ld-layer-text"><b>{elementLabel(item)}</b> {elementSummary(item)}</span>
              <span className="ld-layer-ops" onClick={(event) => event.stopPropagation()}>
                <Tooltip title="上移一层"><Button size="small" type="text" disabled={!editable || index === 0} icon={<ArrowUpOutlined />} aria-label="上移一层" onClick={() => onMove(item.id, 'up')} /></Tooltip>
                <Tooltip title="下移一层"><Button size="small" type="text" disabled={!editable || index === layers.length - 1} icon={<ArrowDownOutlined />} aria-label="下移一层" onClick={() => onMove(item.id, 'down')} /></Tooltip>
                <Tooltip title="复制"><Button size="small" type="text" disabled={!editable} icon={<CopyOutlined />} aria-label="复制元素" onClick={() => onCopy(item.id)} /></Tooltip>
                <Tooltip title="删除"><Button size="small" type="text" danger disabled={!editable} icon={<DeleteOutlined />} aria-label="删除元素" onClick={() => onDelete(item.id)} /></Tooltip>
              </span>
            </div>
          ))}
        </div>
      </section>
    </aside>
  );
}

/** 按流水号批量导出：扫码枪或手动录入流水号，每个流水号生成一张标签。 */
export function BatchModal({ open, busy, elementCount, usesSn, onClose, onExport }) {
  const [text, setText] = useState('');
  const [prefix, setPrefix] = useState('SN');
  const [start, setStart] = useState(1);
  const [digits, setDigits] = useState(6);
  const [count, setCount] = useState(10);
  const serials = useMemo(() => [...new Set(text.split(/[\s,，;；]+/).map((item) => item.trim()).filter(Boolean))].slice(0, LIMITS.maxSerials), [text]);
  const generate = () => {
    const total = Math.min(Math.max(Number(count) || 0, 1), LIMITS.maxSerials);
    const from = Math.max(Number(start) || 1, 0);
    const width = Math.min(Math.max(Number(digits) || 1, 1), 12);
    const lines = Array.from({ length: total }, (item, index) => `${prefix}${String(from + index).padStart(width, '0')}`);
    setText((current) => [current.trim(), ...lines].filter(Boolean).join('\n'));
  };
  return (
    <Modal
      title="按流水号批量导出" open={open} onCancel={onClose} width={560}
      footer={(
        <>
          <Button onClick={onClose}>取消</Button>
          <Button icon={<PrinterOutlined />} loading={busy} onClick={() => onExport('print', serials)}>打印</Button>
          <Button type="primary" icon={<FilePdfOutlined />} loading={busy} onClick={() => onExport('pdf', serials)}>导出 PDF</Button>
        </>
      )}
    >
      <p className="ld-tip">用扫码枪逐个扫描或在下方粘贴流水号（换行、空格、逗号分隔均可），每个流水号生成一张标签；文字和二维码里选了「流水号」的位置会被替换成对应的号。超过 {LIMITS.pdfPagesPerFile} 张会自动分成多个文件，文件名带首尾号。</p>
      <label className="ld-field ld-field-stack">
        <span>流水号（已识别 {serials.length} 个，单次最多 {LIMITS.maxSerials} 个）</span>
        <Input.TextArea aria-label="流水号" rows={6} value={text} onChange={(event) => setText(event.target.value)} placeholder={'SN000001\nSN000002\nSN000003'} />
      </label>
      <div className="ld-gen">
        <span className="ld-sub">或按规则生成：</span>
        <Input aria-label="前缀" size="small" style={{ width: 90 }} value={prefix} onChange={(event) => setPrefix(event.target.value)} placeholder="前缀" addonBefore="前缀" />
        <InputNumber aria-label="起始号" size="small" min={0} precision={0} value={start} onChange={(value) => value != null && setStart(value)} addonBefore="起始" />
        <InputNumber aria-label="位数" size="small" min={1} max={12} precision={0} value={digits} onChange={(value) => value != null && setDigits(value)} addonBefore="位数" />
        <InputNumber aria-label="数量" size="small" min={1} max={LIMITS.maxSerials} precision={0} value={count} onChange={(value) => value != null && setCount(value)} addonBefore="数量" />
        <Button size="small" icon={<ScanOutlined />} onClick={generate}>生成</Button>
      </div>
      {!elementCount && <Alert className="ld-alert" type="warning" showIcon message="当前排版没有任何元素，导出会是空白标签。" />}
      {elementCount > 0 && !usesSn && <Alert className="ld-alert" type="info" showIcon message="排版里没有用到「流水号」，导出的每张标签内容相同。" />}
      {serials.length > 0 && <p className="ld-tip">将导出 {serials.length} 张标签：{serials.slice(0, 3).join('、')}{serials.length > 3 ? ' 等' : ''}</p>}
    </Modal>
  );
}
