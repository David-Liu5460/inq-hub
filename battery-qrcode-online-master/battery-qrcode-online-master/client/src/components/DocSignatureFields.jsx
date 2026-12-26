import React from 'react';
import { Form, Input } from 'antd';
import SignaturePad from './SignaturePad';

/**
 * 新增签名的表单字段（签署人资料 + 签名区），左侧资料、右侧签名区：可以在线手写，也可以上传签名图片。
 * 「DoC 统一配置 → 签名管理」的编辑卡片和产品编辑页的「新增签名」弹窗共用；须放在 antd Form 内。
 */
export const docSignatureEmptyForm = { name: '', nameEn: '', title: '', place: '', signature: '' };

export default function DocSignatureFields() {
  return (
    <div className="doc-signature-editor-grid">
      <div className="form-grid two">
        <Form.Item name="name" label="签署人姓名" rules={[{ required: true, message: '请填写签署人姓名' }]}><Input maxLength={80} placeholder="例如：张三" /></Form.Item>
        <Form.Item name="nameEn" label="姓名（拼音 / 英文）" extra="选填；非中文的声明文件里显示这个名字，不填则显示中文姓名"><Input maxLength={80} placeholder="例如：San Zhang" /></Form.Item>
        <Form.Item name="title" label="签署人职务" extra="各语言自动翻译"><Input maxLength={120} placeholder="例如：总经理" /></Form.Item>
        <Form.Item name="place" label="签署地点" extra="各语言自动翻译"><Input maxLength={190} placeholder="例如：深圳" /></Form.Item>
      </div>
      <Form.Item name="signature" label="签名" rules={[{ required: true, message: '请在线手写签名，或上传签名图片' }]}
        extra="电脑上手写不方便的，可以上传签名图片：默认自动抠出笔迹、去掉背景，上传后先看效果，满意再点「采用抠图」，抠错了可以「改用原图」；不需要抠图可以取消「上传后自动抠图」。纯色浅色背景、笔迹与纸面颜色差别明显的图片抠得最准，上传后还能继续手写补充">
        <SignaturePad key="doc-signature-pad" />
      </Form.Item>
    </div>
  );
}
