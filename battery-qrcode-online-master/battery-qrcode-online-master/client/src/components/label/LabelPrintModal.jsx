import React, { useEffect, useState } from 'react';
import { Button, Modal, Select, Spin, message } from 'antd';
import { PrinterOutlined, TagOutlined } from '@ant-design/icons';
import api from '../../api';
import { LABEL_LANGUAGE_OPTIONS, exportTemplate, loadTemplateDetail, renderTemplateImages } from '../../label/labelRender.js';
import '../../label/labelManager.css';

/**
 * 二维码列表里的「打印标签」：给这一张二维码临时选一个版式，预览后打印或导出 PDF。
 * 标签按这张二维码渲染：型号、名称、企业信息等取所属产品与企业资料，批次号 / 客户单号按二维码自己的维度值，
 * 「产品追溯链接」固定编码这张二维码的链接。只用于打印，不在二维码或产品上保存任何关联。
 * @param traceId 二维码 id
 */
export default function LabelPrintModal({ traceId, onClose }) {
  const [options, setOptions] = useState([]);
  // 这张二维码的标签数据来源：{ product, company, trace, title, overviewTemplateId }
  const [source, setSource] = useState(null);
  const [failed, setFailed] = useState(false);
  const [templateId, setTemplateId] = useState(null);
  // 标签的语言：产品信息、企业名称与地址按所选语言填入标签；切换时按该语言重新取这张二维码的产品资料
  const [language, setLanguage] = useState('zh');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState({ loading: false, src: '', size: null });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [list, data] = await Promise.all([
          api.get('/labels/options', { silent: true }),
          api.get(`/labels/traces/${traceId}`, { params: { language }, silent: true }),
        ]);
        if (cancelled) return;
        const items = Array.isArray(list) ? list : [];
        setOptions(items);
        setSource(data);
        // 默认选用所属产品在「信息总览」里展示的版式；没有就选最近编辑的一个
        const preferred = [data.overviewTemplateId, items[0]?.id].find((id) => items.some((item) => item.id === id));
        // 切换语言后保留已选的版式，只在还没选过时取默认的
        setTemplateId((current) => current ?? preferred ?? null);
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => { cancelled = true; };
  }, [traceId, language]);

  const template = options.find((item) => item.id === templateId) || null;

  // 选中哪个版式、哪种语言，就按这张二维码的信息预览哪个，切换时实时更新
  useEffect(() => {
    if (!templateId || !source) {
      setPreview({ loading: false, src: '', size: null });
      return undefined;
    }
    let cancelled = false;
    // 切换版式时先保留上一张并显示加载中，避免预览区闪成空白
    setPreview((current) => ({ loading: true, src: current.size?.id === templateId ? current.src : '', size: current.size }));
    (async () => {
      try {
        const detail = await loadTemplateDetail(templateId);
        const [image] = await renderTemplateImages(detail, { product: source.product, company: source.company, traces: [source.trace], dpi: 200, language });
        if (!cancelled) setPreview({ loading: false, src: image, size: detail });
      } catch {
        if (!cancelled) setPreview((current) => ({ ...current, loading: false, src: '' }));
      }
    })();
    return () => { cancelled = true; };
  }, [templateId, source, language]);

  const run = async (mode) => {
    if (!templateId || !source) return;
    setBusy(true);
    try {
      await exportTemplate(await loadTemplateDetail(templateId), { product: source.product, company: source.company, traces: [source.trace], mode, language });
      if (mode === 'pdf') message.success(`已导出「${template?.name || '标签'}」`);
    } catch (error) {
      message.error(error?.friendlyMessage || error?.message || '生成标签失败，请重试');
    } finally { setBusy(false); }
  };

  const designerUrl = templateId ? `/labels/designer?template=${templateId}&trace=${traceId}` : '';

  return (
    <Modal
      title={<><TagOutlined /> 打印标签{source ? ` · ${source.product.model || '未填写型号'} · ${source.title}` : ''}</>}
      open onCancel={onClose} width={640}
      footer={[
        <Button key="cancel" onClick={onClose}>关闭</Button>,
        <Button key="print" icon={<PrinterOutlined />} disabled={!templateId} loading={busy} onClick={() => run('print')}>打印</Button>,
        <Button key="pdf" type="primary" disabled={!templateId} loading={busy} onClick={() => run('pdf')}>导出 PDF</Button>,
      ]}
    >
      {failed ? (
        <p className="form-hint">取不到这张二维码的信息，它可能已被删除。请刷新列表后重试。</p>
      ) : (
        <>
          <div className="label-ref-row">
            <Select
              className="label-ref" aria-label="标签版式" showSearch optionFilterProp="label" placeholder="选择要打印的标签版式"
              value={templateId ?? undefined} loading={!source && !options.length}
              options={options.map((item) => ({ value: item.id, label: `${item.name}（${item.widthMm} × ${item.heightMm} mm）` }))}
              onChange={setTemplateId}
              notFoundContent={<span className="muted">还没有标签版式，请先到「标签管理」里新建</span>}
            />
            <Select
              className="label-ref-language" aria-label="标签语言" showSearch optionFilterProp="label" value={language}
              options={LABEL_LANGUAGE_OPTIONS} onChange={setLanguage}
            />
          </div>
          <p className="form-hint">标签按这张二维码的信息生成：型号、名称、企业信息等取所属产品与企业资料，批次号 / 客户单号按二维码自己的维度值填充，标签上的「产品追溯链接」编码这张二维码的链接。产品名称、类别、原材料等可翻译的内容随「标签语言」切换；版式里自己填写的固定文字不会自动翻译。</p>
          <Spin spinning={preview.loading}>
            <div className="label-ref-preview">
              {preview.src
                ? <img src={preview.src} alt="标签预览" style={{ width: `${preview.size?.widthMm || 60}mm` }} />
                : !preview.loading && <span className="muted">{templateId ? '预览生成失败，请重试' : '选择版式后自动预览'}</span>}
            </div>
          </Spin>
          {template && (
            <div style={{ marginTop: 12 }}>
              <Button href={designerUrl} target="_blank" rel="noopener noreferrer">去排版页修改版式 / 按流水号批量导出</Button>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
