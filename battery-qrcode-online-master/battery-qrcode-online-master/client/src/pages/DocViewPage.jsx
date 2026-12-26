import React, { useEffect, useState } from 'react';
import { Alert, Spin } from 'antd';
import { PrinterOutlined } from '@ant-design/icons';
import { useParams, useSearchParams } from 'react-router-dom';
import api from '../api';
import DocDocument from '../components/DocDocument';
import { docLabels } from '../../../shared/docLabels.js';

/**
 * 声明文件（DoC）查看页：按产品数据实时生成，可切换语言、打印 / 另存为 PDF。
 * - 公开访问 /doc/:token：匿名，内容取已发布快照，与访客看到的公开页一致
 * - 后台预览 /doc/preview/:productId：需登录，内容取产品当前保存值
 * 页面外壳（标题、说明、按钮）跟随声明文件所选的语言。
 */
export default function DocViewPage({ preview = false }) {
  const { token, productId } = useParams();
  const [searchParams] = useSearchParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [language, setLanguage] = useState(searchParams.get('lang'));
  const url = preview ? `/products/${encodeURIComponent(productId || '')}/doc` : `/public/doc/${encodeURIComponent(token || '')}`;

  useEffect(() => {
    setData(null);
    setError('');
    api.get(url, { silent: true })
      .then(setData)
      .catch((err) => setError(err?.friendlyMessage || '声明文件加载失败'));
  }, [url]);

  // 外壳语言：已加载时跟随文件当前语言；加载前用链接带过来的语言，中文界面作为后台兜底
  const L = docLabels(data ? language : (preview ? 'zh' : (language || 'en')));
  return (
    <div className="page-container doc-view-page" lang={data ? language : undefined}>
      <div className="page-heading">
        <div>
          <span className="eyebrow">DECLARATION OF CONFORMITY</span>
          <h1>{L.page}</h1>
          <p>{L.intro}</p>
        </div>
      </div>
      {error && <Alert type="error" showIcon message={error} />}
      {!error && !data && <Spin size="large" />}
      {/* 打印是纯图标胶囊按钮，和带国旗的语言切换放在声明文件顶部的同一行 */}
      {data && <DocDocument doc={data} initialLanguage={language} onLanguageChange={setLanguage}
        actions={<button type="button" className="floating-language-button" aria-label={L.print} title={L.print} onClick={() => window.print()}><PrinterOutlined /></button>} />}
    </div>
  );
}
