import React, { useEffect, useState } from 'react';
import { CloseOutlined } from '@ant-design/icons';

/**
 * 通用底部系统信息条：进入页面 delay 毫秒后从底部滑入，可关闭。
 * 配色完全跟随公开页主题变量（plain 主题用 --ct-*，经典主题回退到 --green 等全局变量），
 * 因此同一套组件可适配所有公开页配色/版式。
 */
export default function TopNoticeBar({
  delay = 3000,
  icon = null,
  message = '',
  actionText = '',
  actionHref = '',
  onAction = null,
  closeLabel = 'Close',
  storageKey = '',
}) {
  const [visible, setVisible] = useState(false);
  const [closed, setClosed] = useState(false);

  // 同一会话内关闭过就不再打扰
  useEffect(() => {
    if (storageKey) {
      try { if (window.sessionStorage.getItem(storageKey) === '1') setClosed(true); } catch (error) { /* 忽略隐私模式异常 */ }
    }
  }, [storageKey]);

  useEffect(() => {
    if (closed) return undefined;
    if (!delay || delay <= 0) { setVisible(true); return undefined; }
    const timer = window.setTimeout(() => setVisible(true), delay);
    return () => window.clearTimeout(timer);
  }, [delay, closed]);

  // 信息条浮出时把右下角悬浮工具栏整体上移，避免遮挡
  useEffect(() => {
    if (!visible || closed) return undefined;
    document.body.classList.add('has-trace-notice-bar');
    return () => document.body.classList.remove('has-trace-notice-bar');
  }, [visible, closed]);

  if (closed || !visible) return null;

  const dismiss = () => {
    setClosed(true);
    if (storageKey) { try { window.sessionStorage.setItem(storageKey, '1'); } catch (error) { /* 忽略隐私模式异常 */ } }
  };

  return (
    <div className="trace-notice-bar" role="status" aria-live="polite">
      <button type="button" className="trace-notice-bar-close" aria-label={closeLabel} onClick={dismiss}>
        <CloseOutlined />
      </button>
      {icon && <span className="trace-notice-bar-icon">{icon}</span>}
      <span className="trace-notice-bar-text">{message}</span>
      {actionText && (
        <a
          className="trace-notice-bar-action"
          href={actionHref || undefined}
          target="_blank"
          rel="noreferrer"
          onClick={onAction || undefined}
        >
          {actionText}
        </a>
      )}
    </div>
  );
}
