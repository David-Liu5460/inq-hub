import { useEffect, useRef } from 'react';
import { CloseOutlined } from '@ant-design/icons';

const MOBILE_BREAKPOINT = 800;

/**
 * 官网移动端导航：从左侧滑出的抽屉侧栏（遮罩 + 侧栏 + Esc/滚动锁）。
 * 桌面横排导航仍由各页面 header 内的 <nav> 承担，这里只负责 ≤800px 的抽屉。
 * 抽屉渲染在 header 之外：header 的毛玻璃背景会成为 fixed 子元素的包含块，
 * 放在里面会让侧栏被限制在顶栏高度内。
 */
export default function LandingMobileNav({ open, onClose, brand, footer, label = '导航菜单', closeLabel = '关闭导航', children }) {
  const closeRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKey = (event) => { if (event.key === 'Escape') onCloseRef.current(); };
    const handleResize = () => { if (window.innerWidth > MOBILE_BREAKPOINT) onCloseRef.current(); };
    document.addEventListener('keydown', handleKey);
    window.addEventListener('resize', handleResize);
    closeRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', handleResize);
    };
  }, [open]);

  return (
    <>
      <div className={`landing-nav-backdrop${open ? ' is-open' : ''}`} onClick={onClose} aria-hidden="true" />
      <aside
        className={`landing-nav-drawer${open ? ' is-open' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        aria-hidden={!open}
      >
        <div className="landing-nav-drawer-head">
          {brand}
          <button ref={closeRef} type="button" className="landing-nav-drawer-close" aria-label={closeLabel} onClick={onClose}>
            <CloseOutlined />
          </button>
        </div>
        {/* 事件委托：点到任意链接即收起抽屉，各页面无需逐个绑定 onClick */}
        <nav className="landing-nav-drawer-links" onClick={(event) => { if (event.target.closest('a')) onClose(); }}>
          {children}
        </nav>
        {footer && <div className="landing-nav-drawer-actions">{footer}</div>}
      </aside>
    </>
  );
}
