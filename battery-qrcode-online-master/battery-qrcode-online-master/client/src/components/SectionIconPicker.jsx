import React, { useEffect, useMemo, useState } from 'react';
import { Button, Empty, Input, Modal, Spin, Tabs, Upload, message } from 'antd';
import { InboxOutlined, SearchOutlined } from '@ant-design/icons';
import api from '../api';
import { ICON_GROUPS } from './iconLibrary';
import IconGlyph from './IconGlyph';

const ACCEPT = ['image/jpeg', 'image/png', 'image/webp'];
const ICON_MAX_BYTES = 2 * 1024 * 1024;

/**
 * 板块图标选择器：从内置图标库 / 企业图标库中挑选，或直接上传图片。
 * 取值结构：{ type:'builtin', key } 或 { type:'upload', url, name }。
 */
export default function SectionIconPicker({ value, onChange, defaultKey, title = '板块图标' }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState('builtin');
  const [keyword, setKeyword] = useState('');
  const [assets, setAssets] = useState([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);

  const loadAssets = async () => {
    setLoading(true);
    try {
      const result = await api.get('/uploads/icons');
      setAssets(result.items || []);
    } catch { setAssets([]); } finally { setLoading(false); }
  };

  useEffect(() => {
    if (!open) return;
    setKeyword('');
    loadAssets();
  }, [open]);

  const groups = useMemo(() => {
    const normalized = keyword.trim().toLowerCase();
    return ICON_GROUPS.map((group) => ({
      ...group,
      items: group.items.filter((item) => !normalized
        || item.label.toLowerCase().includes(normalized)
        || item.key.includes(normalized)),
    })).filter((group) => group.items.length > 0);
  }, [keyword]);

  const pick = (icon) => { onChange(icon); setOpen(false); };

  const uploadIcon = async (file) => {
    if (!ACCEPT.includes(file.type)) { message.error('图标仅支持 PNG、JPG、WEBP'); return Upload.LIST_IGNORE; }
    if (file.size > ICON_MAX_BYTES) { message.error('图标大小不能超过 2MB'); return Upload.LIST_IGNORE; }
    setUploading(true);
    try {
      const body = new FormData();
      body.append('file', file);
      const result = await api.post('/uploads/image', body);
      loadAssets();
      pick({ type: 'upload', url: result.url, name: file.name });
      message.success('图标已上传');
    } catch (error) {
      message.error(error?.friendlyMessage || '图标上传失败，请重试');
    } finally {
      setUploading(false);
    }
    return Upload.LIST_IGNORE;
  };

  const current = value || (defaultKey ? { type: 'builtin', key: defaultKey } : null);

  return (
    <>
      <Button size="small" icon={<InboxOutlined />} onClick={() => setOpen(true)}>
        {current ? '更换图标' : '自定义图标'}
      </Button>
      {current && (
        <span className="section-icon-preview">
          <IconGlyph item={current} size={20} />
          <Button size="small" type="link" onClick={() => onChange(null)}>恢复默认</Button>
        </span>
      )}
      <Modal title={title} open={open} onCancel={() => setOpen(false)} footer={null} width="min(720px, 94vw)">
        <Tabs
          activeKey={tab}
          onChange={setTab}
          items={[
            {
              key: 'builtin',
              label: '内置图标',
              children: (
                <div className="rt-icon-library">
                  <Input allowClear prefix={<SearchOutlined />} placeholder="搜索图标，例如：CE、回收、防火" value={keyword} onChange={(event) => setKeyword(event.target.value)} />
                  <div className="rt-icon-groups">
                    {groups.map((group) => (
                      <div key={group.key}>
                        <div className="rt-icon-group-label">{group.label}</div>
                        <div className="rt-icon-grid">
                          {group.items.map((item) => (
                            <button
                              type="button"
                              key={item.key}
                              className={`rt-icon-option${current?.type === 'builtin' && current?.key === item.key ? ' selected' : ''}`}
                              title={item.label}
                              onClick={() => pick({ type: 'builtin', key: item.key })}
                            >
                              <IconGlyph item={{ type: 'builtin', key: item.key }} size={26} />
                              <span>{item.label}</span>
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
              key: 'assets',
              label: '企业图标库',
              children: (
                <div className="rt-icon-library">
                  <Upload beforeUpload={uploadIcon} showUploadList={false} accept={ACCEPT.join(',')} maxCount={1}>
                    <Button size="small" loading={uploading}>上传图标</Button>
                  </Upload>
                  {loading ? (
                    <div className="rt-icon-empty"><Spin size="small" /> 加载中…</div>
                  ) : assets.length ? (
                    <div className="rt-icon-grid">
                      {assets.map((asset) => (
                        <button
                          type="button"
                          key={asset.id}
                          className={`rt-icon-option${current?.type === 'upload' && current?.url === asset.url ? ' selected' : ''}`}
                          title={asset.name || '企业图标'}
                          onClick={() => pick({ type: 'upload', url: asset.url, name: asset.name })}
                        >
                          <IconGlyph item={{ type: 'upload', url: asset.url, name: asset.name }} size={26} />
                          <span>{asset.name || '企业图标'}</span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <Empty description="还没有企业图标，先上传一个" />
                  )}
                </div>
              ),
            },
          ]}
        />
      </Modal>
    </>
  );
}
