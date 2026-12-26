import React, { useEffect, useRef, useState } from 'react';
import { Form, Upload, message } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import api from '../api';
import { MAX_PRODUCT_IMAGES, MAX_PRODUCT_IMAGE_BYTES } from '../../../shared/productOptions.js';

const acceptTypes = ['image/jpeg', 'image/png', 'image/webp'];

/**
 * 产品图片上传：选填，最多 5 张，URL 保存到表单 images 字段（所有语言共享）。
 * 缩略图列表保存在组件内部 state 里，因此必须与产品一一对应：
 * 各子产品 / 主产品的图片互不共享，切换编辑对象时列表清空后按新产品回显。
 */
export default function ProductImageUploader({ productId }) {
  const form = Form.useFormInstance();
  // images 必须作为已注册表单字段，否则 useWatch / getFieldsValue 取不到值，编辑时无法回填
  const watched = Form.useWatch('images', form);
  const [items, setItems] = useState([]);
  // 当前编辑对象：上一个产品还没传完的图，不能在切换产品后写进新产品的表单
  const ownerRef = useRef(productId ?? 'new');
  ownerRef.current = productId ?? 'new';

  // 表单回显（编辑产品 / 应用模板 / 切换产品）后同步缩略图；
  // 上传中的临时项保留，不会被回显覆盖
  useEffect(() => {
    const urls = (Array.isArray(watched) ? watched : []).filter(Boolean);
    if (!urls.length) {
      // 表单值为空（新产品 / 切换到没有图片的产品）：清空已完成的缩略图，只保留还在上传中的临时项
      setItems((prev) => (prev.some((item) => item.status !== 'done') ? prev.filter((item) => item.status !== 'done') : []));
      return;
    }
    setItems((prev) => {
      const doneUrls = prev.filter((item) => item.status === 'done').map((item) => item.url);
      const same = doneUrls.length === urls.length && doneUrls.every((url, index) => url === urls[index]);
      if (same) return prev;
      const pending = prev.filter((item) => item.status !== 'done');
      return [...urls.map((url, index) => ({ uid: `init-${index}-${url}`, url, name: `图片 ${index + 1}`, status: 'done' })), ...pending];
    });
  }, [watched]);

  const syncForm = (next) => form.setFieldsValue({ images: next.filter((item) => item.status === 'done' && item.url).map((item) => item.url) });

  const beforeUpload = (file) => {
    if (!acceptTypes.includes(file.type)) { message.error('仅支持 PNG、JPG、WEBP 图片'); return Upload.LIST_IGNORE; }
    if (file.size > MAX_PRODUCT_IMAGE_BYTES) { message.error('图片大小不能超过 5MB'); return Upload.LIST_IGNORE; }
    if (items.length >= MAX_PRODUCT_IMAGES) { message.warning(`最多上传 ${MAX_PRODUCT_IMAGES} 张产品图片`); return Upload.LIST_IGNORE; }
    const uid = `upload-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setItems((prev) => {
      const next = [...prev, { uid, url: '', name: file.name, status: 'uploading' }];
      return next;
    });
    const body = new FormData();
    body.append('file', file);
    const owner = ownerRef.current;
    api.post('/uploads/product-image', body).then((result) => {
      // 上传完成前用户可能已切换到其它产品：这张图属于原产品，不能写进当前表单
      if (ownerRef.current !== owner) return;
      setItems((prev) => {
        const next = prev.map((item) => (item.uid === uid ? { ...item, url: result.url, status: 'done' } : item));
        syncForm(next);
        return next;
      });
    }).catch(() => {
      if (ownerRef.current !== owner) return;
      setItems((prev) => prev.filter((item) => item.uid !== uid));
    });
    return Upload.LIST_IGNORE;
  };

  return (
    <Upload
      listType="picture-card"
      accept={acceptTypes.join(',')}
      fileList={items}
      beforeUpload={beforeUpload}
      onRemove={(file) => setItems((prev) => {
        const next = prev.filter((item) => item.uid !== file.uid);
        syncForm(next);
        return next;
      })}
      onPreview={(file) => { if (file.url) window.open(file.url, '_blank', 'noopener'); }}
    >
      {items.length < MAX_PRODUCT_IMAGES && <div><PlusOutlined /><div style={{ marginTop: 8 }}>上传图片</div></div>}
    </Upload>
  );
}
