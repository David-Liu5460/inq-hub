import React, { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Spin } from 'antd';
import { useApp } from './store';
import AdminLayout from './components/AdminLayout';
import PageErrorBoundary from './components/ErrorBoundary';
// 这三个页面由 SSR 直出完整 HTML，必须静态导入：lazy 首帧会渲染 Suspense fallback，
// 与服务端 DOM 不一致，触发 React #423（水合失败后整根回退客户端渲染）。
import LandingPage from './pages/LandingPage';
import PublicTrace from './pages/PublicTrace';
import FaqPage from './pages/FaqPage';

const Lookup = lazy(() => import('./pages/Lookup'));
const Directory = lazy(() => import('./pages/Directory'));
const AuthPage = lazy(() => import('./pages/AuthPage'));
const InvitePage = lazy(() => import('./pages/InvitePage'));
const GuidePage = lazy(() => import('./pages/GuidePage'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Products = lazy(() => import('./pages/Products'));
const Templates = lazy(() => import('./pages/Templates'));
const CompanyCompliance = lazy(() => import('./pages/CompanyCompliance'));
const CompanyDocConfig = lazy(() => import('./pages/CompanyDocConfig'));
const DocViewPage = lazy(() => import('./pages/DocViewPage'));
const AttachmentSharePage = lazy(() => import('./pages/AttachmentSharePage'));
const LabelManager = lazy(() => import('./pages/LabelManager'));
const LabelDesigner = lazy(() => import('./pages/LabelDesigner'));
const Traces = lazy(() => import('./pages/Traces'));
const SerialRanges = lazy(() => import('./pages/SerialRanges'));
const DynamicRecords = lazy(() => import('./pages/DynamicRecords'));
const DataTransfers = lazy(() => import('./pages/DataTransfers'));
const Members = lazy(() => import('./pages/Members'));
const ApiTokens = lazy(() => import('./pages/ApiTokens'));
const Leads = lazy(() => import('./pages/Leads'));
const Notifications = lazy(() => import('./pages/Notifications'));
const AdminPanel = lazy(() => import('./pages/AdminPanel'));
const RemoteLogs = lazy(() => import('./pages/RemoteLogs'));

function Protected() {
  const { user, loading } = useApp();
  if (loading) return <div className="page-loading"><Spin size="large" /></div>;
  return user ? <AdminLayout /> : <Navigate to="/login" replace />;
}

export default function App() {
  return (
    <Suspense fallback={<div className="page-loading"><Spin size="large" /></div>}>
      <PageErrorBoundary>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/faq" element={<FaqPage />} />
        <Route path="/guide" element={<GuidePage />} />
        <Route path="/login" element={<AuthPage />} />
        <Route path="/forgot-password" element={<AuthPage initialMode="forgot" />} />
        <Route path="/invite/:token" element={<InvitePage />} />
        <Route path="/lookup" element={<Lookup />} />
        <Route path="/directory" element={<Directory />} />
        <Route path="/demo" element={<PublicTrace demo />} />
        <Route path="/trace/:token" element={<PublicTrace />} />
        <Route path="/t/:companyId/:productId/:traceId" element={<PublicTrace />} />
        <Route path="/doc/:token" element={<DocViewPage />} />
        <Route path="/share/:token" element={<AttachmentSharePage />} />
        <Route element={<Protected />}>
          <Route path="/admin" element={<AdminPanel />} />
          <Route path="/admin/remote-logs" element={<RemoteLogs />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/products" element={<Products />} />
          <Route path="/templates" element={<Templates />} />
          <Route path="/compliance" element={<CompanyCompliance />} />
          <Route path="/doc/preview/:productId" element={<DocViewPage preview />} />
          <Route path="/doc-config" element={<CompanyDocConfig />} />
          <Route path="/labels" element={<LabelManager />} />
          <Route path="/labels/designer" element={<LabelDesigner />} />
          <Route path="/traces" element={<Traces />} />
          <Route path="/serial-ranges" element={<SerialRanges />} />
          <Route path="/dynamic-records" element={<DynamicRecords />} />
          <Route path="/data-transfers" element={<DataTransfers />} />
          <Route path="/members" element={<Members />} />
          <Route path="/api-tokens" element={<ApiTokens />} />
          <Route path="/leads" element={<Leads />} />
          <Route path="/notifications" element={<Notifications />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </PageErrorBoundary>
    </Suspense>
  );
}
