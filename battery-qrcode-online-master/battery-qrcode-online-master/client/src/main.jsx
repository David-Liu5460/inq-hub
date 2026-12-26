import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { ConfigProvider } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import dayjs from 'dayjs';
import 'dayjs/locale/zh-cn';
import App from './App';
import { reportClientEvent } from './api';
import { AppProvider } from './store';
import { antdTheme } from './theme';
import './styles.css';

dayjs.locale('zh-cn');

// 全局错误捕获：未处理的脚本异常与 Promise 拒绝都上报，便于事后还原前端故障
window.addEventListener('error', (event) => {
  reportClientEvent('client.window_error', '页面脚本错误', {
    message: String(event.message || '').slice(0, 300),
    filename: String(event.filename || '').slice(0, 200),
    lineno: event.lineno || 0,
    colno: event.colno || 0,
    href: String(window.location?.href || '').slice(0, 200),
  });
});
window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason;
  reportClientEvent('client.unhandled_rejection', '未处理的 Promise 异常', {
    message: String(reason?.message || reason || '').slice(0, 300),
    href: String(window.location?.href || '').slice(0, 200),
  });
});

const rootElement = document.getElementById('root');
const app = (
  <React.StrictMode>
    <ConfigProvider locale={zhCN} theme={antdTheme}>
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <AppProvider><App /></AppProvider>
      </BrowserRouter>
    </ConfigProvider>
  </React.StrictMode>
);

if (rootElement.firstElementChild) {
  ReactDOM.hydrateRoot(rootElement, app);
} else {
  ReactDOM.createRoot(rootElement).render(app);
}
