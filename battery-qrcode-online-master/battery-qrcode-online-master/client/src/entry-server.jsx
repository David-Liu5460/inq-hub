import React, { Suspense } from 'react';
import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { Route, Routes } from 'react-router-dom';
import { ConfigProvider, Spin } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import LandingPage from './pages/LandingPage';
import PublicTrace from './pages/PublicTrace';
import FaqPage from './pages/FaqPage';
import { antdTheme } from './theme';
import globalStyles from './styles.css?inline';
import landingStyles from './pages/landing.css?inline';
import faqStyles from './pages/faq.css?inline';

export const criticalStyles = { global: globalStyles, landing: landingStyles, faq: faqStyles };

export function render({ url, data = null, language = 'zh' }) {
  return renderToString(
    <ConfigProvider locale={zhCN} theme={antdTheme}>
      <StaticRouter location={url}>
        {/* 与客户端 App 保持同样的 Suspense 边界，否则 hydrate 时边界标记不匹配 */}
        <Suspense fallback={<div className="page-loading"><Spin size="large" /></div>}>
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/faq" element={<FaqPage />} />
            <Route path="/demo" element={<PublicTrace demo initialLang={language} />} />
            <Route path="/trace/:token" element={<PublicTrace initialData={data} initialLang={language} />} />
          </Routes>
        </Suspense>
      </StaticRouter>
    </ConfigProvider>,
  );
}
