import React, { useMemo, useRef, useState } from 'react';
import { Popover } from 'antd';
import { CheckOutlined, DownOutlined, SearchOutlined } from '@ant-design/icons';

/** 语言触发按钮：统一展示当前语言国旗，供公开页悬浮入口等复用。 */
export function LanguageTrigger({ flag, code, nativeName, className = '', label, showName = false, loading = false }) {
  return <span className={`language-trigger${className ? ` ${className}` : ''}`} aria-label={label} title={label}>
    <span className="language-trigger-flag" role="img" aria-hidden="true">{flag || '🌐'}</span>
    {showName && <span className="language-trigger-name">{nativeName || code?.toUpperCase()}</span>}
    <DownOutlined className="language-trigger-caret" />
    {loading && <i className="language-trigger-loading" />}
  </span>;
}

// zIndex 默认不指定：由 antd 按父容器自动累加层级，避免在 Modal / Drawer 内被遮罩压住
export default function LanguageDropdown({ value, onChange, options, children, placement = 'topRight', label = '选择语言', zIndex }) {
  const [open, setOpen] = useState(false);
  const [keyword, setKeyword] = useState('');
  const triggerRef = useRef(null);
  const filteredOptions = useMemo(() => {
    const query = keyword.trim().toLowerCase();
    if (!query) return options;
    return options.filter((item) => `${item.code} ${item.label} ${item.nativeName} ${item.flag || ''}`.toLowerCase().includes(query));
  }, [keyword, options]);
  const selectLanguage = (code) => {
    onChange(code);
    setOpen(false);
    setKeyword('');
  };
  const content = <div className="language-dropdown-panel" style={{ height: Math.min(380, 132 + options.length * 44) }}>
    <div className="language-dropdown-heading"><strong>{label}</strong><span>{options.length} languages</span></div>
    <label className="language-dropdown-search"><SearchOutlined /><input value={keyword} onChange={(event) => setKeyword(event.target.value)} placeholder="搜索语言 / Search" aria-label="搜索语言 / Search language" /></label>
    <div className="language-dropdown-options" role="listbox" aria-label={label} onWheel={(event) => event.stopPropagation()}>
      {filteredOptions.map((item) => <button type="button" role="option" aria-selected={value === item.code} className={`language-dropdown-option${value === item.code ? ' active' : ''}`} key={item.code} onClick={() => selectLanguage(item.code)}>
        <span className="language-option-flag" role="img" aria-hidden="true">{item.flag || '🌐'}</span><span className="language-option-name"><b>{item.nativeName}</b><small>{item.label} · {item.code.toUpperCase()}</small></span>{value === item.code && <CheckOutlined />}
      </button>)}
      {!filteredOptions.length && <div className="language-dropdown-empty">未找到匹配语言 / No matches</div>}
    </div>
  </div>;
  // 弹层挂载到触发器所在文档（手机预览是 iframe，挂到主文档会错位且拿不到注入样式）
  const getPopupContainer = (triggerNode) => (triggerNode?.ownerDocument || document).body;
  // Popover 的子元素固定用一个带 ref 的 span：直接把外部传入的按钮当子元素时，弹层定位要靠 findDOMNode 取 DOM，
  // 严格模式下会报警告。点击、悬停事件加在这个 span 上，照样能从里面的按钮冒泡上来
  return <Popover content={content} open={open} onOpenChange={(nextOpen) => { setOpen(nextOpen); if (!nextOpen) setKeyword(''); }} trigger="click" placement={placement} arrow={false} overlayClassName="language-dropdown-popover" zIndex={zIndex} getPopupContainer={getPopupContainer}>
    <span ref={triggerRef} className="language-dropdown-trigger">{children}</span>
  </Popover>;
}
