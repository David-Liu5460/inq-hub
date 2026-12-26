import React, { useEffect, useMemo, useState } from 'react';
import { Button, Empty, Input, Modal, Spin, Tabs, Tag, Upload, message } from 'antd';
import { InboxOutlined, SearchOutlined } from '@ant-design/icons';
import api from '../api';
import { MAX_PRODUCT_IMAGE_BYTES } from '../../../shared/productOptions.js';
import { ICON_GROUPS } from './iconLibrary';
import IconGlyph from './IconGlyph';
import { iconToPngFile } from './iconRaster.jsx';

const ACCEPT = ['image/jpeg', 'image/png', 'image/webp'];
const ICON_MAX_BYTES = 2 * 1024 * 1024;

/**
 * 富文本插图弹窗：上传图片 / 内置图标 / 企业图标库。
 * 先选中再点「插入」确认；内置图标与图标库都会落成图片地址，保证公开页只用 <img>，可与文字混排。
 */
export default function RichTextImageModal({ open, onClose, onInsert }) {
  const [tab, setTab] = useState('upload');
  const [keyword, setKeyword] = useState('');
  const [assets, setAssets] = useState([]);
  const [assetsLoading, setAssetsLoading] = useState(false);
  const [selected, setSelected] = useState(null); // {kind:'url'|'builtin', url?, key?, width, label}
  const [inserting, setInserting] = useState(false);

  const loadAssets = async () => {
    setAssetsLoading(true);
    try {
      const result = await api.get('/uploads/icons');
      setAssets(result.items || []);
    } catch { setAssets([]); } finally { setAssetsLoading(false); }
  };

  useEffect(() => {
    if (!open) return;
    setSelected(null);
    setTab('upload');
    loadAssets();
  }, [open]);

  const upload = async (file) => {
    const body = new FormData();
    body.append('file', file);
    const result = await api.post('/uploads/product-image', body);
    return result.url;
  };

  const pickFile = async (file) => {
    if (!ACCEPT.includes(file.type)) { message.error('图片仅支持 PNG、JPG、WEBP'); return Upload.LIST_IGNORE; }
    if (file.size > MAX_PRODUCT_IMAGE_BYTES) { message.error('图片大小不能超过 5MB'); return Upload.LIST_IGNORE; }
    const key = `rich-image-${Date.now()}`;
    message.loading({ content: '图片上传中…', key, duration: 0 });
    try {
      const url = await upload(file);
      message.destroy(key);
      setSelected({ kind: 'url', url, width: null, label: file.name });
      message.success('上传完成，点击「插入」添加到正文');
    } catch {
      message.destroy(key);
      message.error('图片上传失败，请重试');
    }
    return Upload.LIST_IGNORE;
  };

  const uploadIcon = async (file) => {
    if (!ACCEPT.includes(file.type)) { message.error('图标仅支持 PNG、JPG、WEBP'); return Upload.LIST_IGNORE; }
    if (file.size > ICON_MAX_BYTES) { message.error('图标大小不能超过 2MB'); return Upload.LIST_IGNORE; }
    const key = `rich-icon-asset-${Date.now()}`;
    message.loading({ content: '图标上传中…', key, duration: 0 });
    try {
      const body = new FormData();
      body.append('file', file);
      const result = await api.post('/uploads/image', body);
      message.destroy(key);
      loadAssets();
      setSelected({ kind: 'url', url: result.url, width: 56, label: file.name });
      message.success('上传完成，点击「插入」添加到正文');
    } catch (error) {
      message.destroy(key);
      message.error(error?.friendlyMessage || '图标上传失败，请重试');
    }
    return Upload.LIST_IGNORE;
  };

  const handleOk = async () => {
    if (!selected || inserting) return;
    setInserting(true);
    const key = 'rich-insert';
    try {
      if (selected.kind === 'builtin') {
        message.loading({ content: '图标生成中…', key, duration: 0 });
        const file = await iconToPngFile({ type: 'builtin', key: selected.key });
        const url = await upload(file);
        message.destroy(key);
        onInsert(url, { width: selected.width });
      } else {
        onInsert(selected.url, { width: selected.width });
      }
    } catch (error) {
      message.destroy(key);
      message.error(error?.friendlyMessage || error?.message || '插入失败，请重试');
    } finally {
      setInserting(false);
    }
  };

  const groups = useMemo(() => {
    const normalized = keyword.trim().toLowerCase();
    return ICON_GROUPS.map((group) => ({
      ...group,
      items: group.items.filter((item) => !normalized
        || item.label.toLowerCase().includes(normalized)
        || item.key.includes(normalized)),
    })).filter((group) => group.items.length > 0);
  }, [keyword]);

  return (
    <Modal
      title="插入图片 / 图标"
      open={open}
      onCancel={onClose}
      width={760}
      destroyOnHidden
      okText="插入"
      cancelText="取消"
      okButtonProps={{ disabled: !selected, loading: inserting }}
      onOk={handleOk}
    >
      <Tabs
        activeKey={tab}
        onChange={setTab}
        items={[
          {
            key: 'upload',
            label: '上传图片',
            children: (
              <Upload.Dragger beforeUpload={pickFile} showUploadList={false} accept={ACCEPT.join(',')} maxCount={1}>
                <p className="ant-upload-drag-icon"><InboxOutlined /></p>
                <p className="ant-upload-text">点击或拖拽上传图片</p>
                <p className="ant-upload-hint">支持 PNG / JPG / WEBP，单张不超过 5MB；插入后可拖动右下角调整大小，与文字混排</p>
              </Upload.Dragger>
            ),
          },
          {
            key: 'builtin',
            label: '内置图标',
            children: (
              <div className="rt-icon-library">
                <Input allowClear prefix={<SearchOutlined />} placeholder="搜索图标，例如：CE、回收、防火" value={keyword} onChange={(event) => setKeyword(event.target.value)} />
                <div className="rt-icon-groups">
                  {groups.map((group) => (
                    <div key={group.key}>
                      <div className="rt-icon-group-title">{group.label}</div>
                      <div className="rt-icon-grid">
                        {group.items.map((entry) => (
                          <button
                            type="button"
                            key={entry.key}
                            className={`rt-icon-option${selected?.kind === 'builtin' && selected.key === entry.key ? ' selected' : ''}`}
                            title={entry.label}
                            disabled={inserting}
                            onClick={() => setSelected({ kind: 'builtin', key: entry.key, width: 56, label: entry.label })}
                          >
                            <span className="rt-icon-box"><IconGlyph item={{ type: 'builtin', key: entry.key }} size={26} /></span>
                            <span className="rt-icon-option-label">{entry.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ),
          },
          {
            key: 'library',
            label: '企业图标库',
            children: (
              <div className="rt-icon-library">
                <div className="rt-icon-assets-head">
                  <span>上传过的图标会自动保存，跨产品可重复使用</span>
                  <Upload beforeUpload={uploadIcon} showUploadList={false} accept={ACCEPT.join(',')} maxCount={1}>
                    <Button size="small">上传图标</Button>
                  </Upload>
                </div>
                {assetsLoading ? (
                  <div className="rt-icon-empty"><Spin size="small" /> 加载中…</div>
                ) : assets.length ? (
                  <div className="rt-icon-grid">
                    {assets.map((asset) => (
                      <button
                        type="button"
                        key={asset.id}
                        className={`rt-icon-option${selected?.url === asset.url ? ' selected' : ''}`}
                        title={asset.name}
                        onClick={() => setSelected({ kind: 'url', url: asset.url, width: 56, label: asset.name })}
                      >
                        <span className="rt-icon-box"><img src={asset.url} alt={asset.name} /></span>
                        <span className="rt-icon-option-label">{asset.name}</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无历史图标，上传后可跨产品复用" />
                )}
              </div>
            ),
          },
        ]}
      />
      <div className="rt-selected-bar">
        {selected ? (
          <>
            <Tag color="green">已选择：{selected.label}</Tag>
            <span>点击「插入」添加到正文光标处</span>
          </>
        ) : (
          <span>请先选择图片或图标，再点击「插入」</span>
        )}
      </div>
    </Modal>
  );
}
