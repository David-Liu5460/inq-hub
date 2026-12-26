import React from 'react';
import { Button, Result } from 'antd';
import { useLocation, useNavigate } from 'react-router-dom';
import { reportClientEvent } from '../api';

/**
 * 错误边界：子组件渲染出错时，只把出错的那一块换成错误提示，不让 React 卸载整棵页面树（否则就是白屏）。
 * 没出错时不产生任何额外的 DOM，公开页的服务端渲染与水合不受影响。
 * resetKey（路由路径）变化后自动清除错误状态：切换到别的页面可以正常使用，不用刷新浏览器。
 */
class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    reportClientEvent('client.render_error', '组件渲染异常', {
      message: String(error?.message || error || '').slice(0, 300),
      stack: String(error?.stack || '').slice(0, 800),
      componentStack: String(info?.componentStack || '').slice(0, 800),
      href: String(globalThis.location?.href || '').slice(0, 200),
    });
  }

  componentDidUpdate(prevProps) {
    const { error } = this.state;
    if (error && prevProps.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return <ErrorPanel error={error} />;
  }
}

function ErrorPanel({ error }) {
  const navigate = useNavigate();
  return (
    <div className="error-boundary" role="alert">
      <Result
        status="error"
        title="页面出错了"
        subTitle="这一块内容没能正常显示，其他功能不受影响。可以刷新页面或返回首页重试；如果反复出现，请把下面的错误信息发给技术支持。"
        extra={[
          <Button key="reload" type="primary" onClick={() => window.location.reload()}>刷新页面</Button>,
          <Button key="home" onClick={() => navigate('/')}>返回首页</Button>,
        ]}
      />
      {error?.message && <pre className="error-boundary-detail">{error.message}</pre>}
    </div>
  );
}

/** 路由页面的错误边界：切换路由时自动恢复。 */
export default function PageErrorBoundary({ children }) {
  const { pathname } = useLocation();
  return <ErrorBoundary resetKey={pathname}>{children}</ErrorBoundary>;
}
