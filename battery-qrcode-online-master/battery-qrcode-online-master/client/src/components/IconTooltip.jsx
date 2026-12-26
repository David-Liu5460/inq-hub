import React, { useRef, useState } from 'react';
import { Tooltip } from 'antd';

/**
 * 图标按钮专用的悬浮提示。
 * 非受控 Tooltip 在按钮点击后打开弹窗/抽屉时，遮罩会吞掉 mouseleave，
 * 浮层会一直留在页面上；这里改为受控显隐，并在点击、失焦、移出时主动关闭。
 * 触发元素是一个带 ref 的 span（而不是直接包 Button）：Tooltip 直接拿到 DOM 节点，
 * 不需要再对子组件调用 findDOMNode（React 18 StrictMode 下会报弃用警告）。
 */
export default function IconTooltip({ title, children, ...rest }) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef(null);
  const close = () => setOpen(false);
  return (
    <Tooltip
      {...rest}
      title={title}
      open={open}
      onOpenChange={setOpen}
      trigger="hover"
      mouseLeaveDelay={0}
      destroyOnHidden
    >
      <span
        ref={triggerRef}
        className="icon-tooltip-trigger"
        style={{ display: 'inline-flex' }}
        onMouseLeave={close}
        onBlurCapture={close}
        onClickCapture={close}
      >
        {children}
      </span>
    </Tooltip>
  );
}
