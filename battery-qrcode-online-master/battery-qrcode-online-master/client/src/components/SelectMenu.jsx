import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Popover } from 'antd';
import { CheckOutlined, CloseOutlined, DownOutlined, SearchOutlined } from '@ant-design/icons';
import './selectMenu.css';

/**
 * 系统自研下拉框：支持键盘操作、搜索、清空与禁用，可直接在 antd Form.Item 中受控使用。
 * options 支持 { value, label, description }，也允许直接传入字符串或数字。
 * zIndex 默认不指定：交给 antd 按父容器（Modal / Drawer / Popover）自动累加层级，
 * 避免硬编码数值低于浮层容器导致下拉被遮罩压住。
 */
export default function SelectMenu({
  value, onChange, options = [], placeholder = '请选择', allowClear = false, searchable = false,
  disabled = false, ariaLabel = '', className = '', style, placement = 'bottomLeft', emptyText = '未找到匹配项',
  zIndex,
}) {
  const [open, setOpen] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [panelWidth, setPanelWidth] = useState(0);
  const triggerRef = useRef(null);
  const searchRef = useRef(null);
  const panelRef = useRef(null);
  const wasOpen = useRef(false);

  const normalizedOptions = useMemo(() => options.map((item) => (item && typeof item === 'object'
    ? item
    : { value: item, label: String(item) })), [options]);
  const filteredOptions = useMemo(() => {
    const query = keyword.trim().toLowerCase();
    if (!query || !searchable) return normalizedOptions;
    return normalizedOptions.filter((item) => `${item.label || ''} ${item.description || ''} ${item.value ?? ''}`.toLowerCase().includes(query));
  }, [keyword, normalizedOptions, searchable]);
  const selected = normalizedOptions.find((item) => item.value === value);
  const emptyLabel = normalizedOptions.length ? emptyText : '暂无可选项';
  const hasValue = value !== undefined && value !== null && value !== '';

  useEffect(() => {
    if (open === wasOpen.current) return;
    wasOpen.current = open;
    if (!open) { setKeyword(''); return; }
    setPanelWidth(triggerRef.current?.offsetWidth || 0);
    const selectedIndex = normalizedOptions.findIndex((item) => item.value === value);
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const timer = window.setTimeout(() => {
      if (searchable) searchRef.current?.focus();
      else panelRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [open, searchable]);

  const toggle = () => { if (!disabled) setOpen((current) => !current); };
  const select = (nextValue) => {
    if (disabled || nextValue === undefined && !allowClear) return;
    setOpen(false);
    setKeyword('');
    onChange?.(nextValue);
  };
  const clear = (event) => {
    event.stopPropagation();
    if (disabled) return;
    setOpen(false);
    onChange?.(undefined);
  };
  const moveActive = (step) => {
    if (!filteredOptions.length) return;
    setActiveIndex((index) => (index + step + filteredOptions.length) % filteredOptions.length);
  };
  const onPanelKeyDown = (event) => {
    if (event.key === 'Escape') { event.preventDefault(); setOpen(false); return; }
    if (!filteredOptions.length) return;
    if (event.key === 'ArrowDown') { event.preventDefault(); moveActive(1); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); moveActive(-1); }
    else if (event.key === 'Enter') { event.preventDefault(); select(filteredOptions[activeIndex]?.value); }
    else if (event.key === 'Home') { event.preventDefault(); setActiveIndex(0); }
    else if (event.key === 'End') { event.preventDefault(); setActiveIndex(filteredOptions.length - 1); }
  };

  const panel = <div className="select-menu-panel" ref={panelRef} tabIndex={-1} role="listbox" aria-label={ariaLabel || placeholder} style={{ width: Math.max(220, panelWidth) }} onKeyDown={onPanelKeyDown}>
    {searchable && <label className="select-menu-search"><SearchOutlined /><input ref={searchRef} value={keyword} onChange={(event) => { setKeyword(event.target.value); setActiveIndex(0); }} placeholder="搜索选项" aria-label="搜索选项" /></label>}
    <div className="select-menu-options">
      {filteredOptions.map((item, index) => <button
        type="button" key={String(item.value)} role="option" aria-selected={item.value === value}
        className={`select-menu-option${item.value === value ? ' active' : ''}${index === activeIndex ? ' is-active' : ''}`}
        onMouseEnter={() => setActiveIndex(index)} onClick={() => select(item.value)}
      >
        <span className="select-menu-option-text"><span className="select-menu-option-label">{item.label}</span>{item.description && <small>{item.description}</small>}</span>
        {item.value === value && <CheckOutlined className="select-menu-option-check" />}
      </button>)}
      {!filteredOptions.length && <div className="select-menu-empty">{emptyLabel}</div>}
    </div>
  </div>;

  return <Popover content={panel} open={open} onOpenChange={(nextOpen) => { if (disabled && nextOpen) return; setOpen(nextOpen); if (!nextOpen) setKeyword(''); }} trigger="click" placement={placement} arrow={false} overlayClassName="select-menu-popover" zIndex={zIndex}>
    <div className={`select-menu${disabled ? ' is-disabled' : ''}${hasValue && allowClear ? ' has-clear' : ''}${className ? ` ${className}` : ''}`} style={style} ref={triggerRef}>
      <button
        type="button" className="select-menu-trigger" disabled={disabled} aria-haspopup="listbox" aria-expanded={open}
        aria-label={ariaLabel || placeholder} onClick={toggle}
        onKeyDown={(event) => { if (event.key === 'ArrowDown') { event.preventDefault(); if (!disabled) setOpen(true); } }}
      >
        <span className={`select-menu-text${hasValue ? '' : ' is-placeholder'}`}>{hasValue ? selected?.label ?? String(value) : placeholder}</span>
        <DownOutlined className="select-menu-arrow" />
      </button>
      {hasValue && allowClear && !disabled && <button type="button" className="select-menu-clear" aria-label="清空选择" onClick={clear}><CloseOutlined /></button>}
    </div>
  </Popover>;
}
