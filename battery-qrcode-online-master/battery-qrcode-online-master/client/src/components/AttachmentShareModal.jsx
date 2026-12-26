import React, { useEffect, useRef, useState } from 'react';
import { Alert, Button, Input, Modal, Space, Spin, Switch, Typography, message } from 'antd';
import { CopyOutlined, ExportOutlined, LinkOutlined, LockOutlined } from '@ant-design/icons';
import api from '../api';

/** 复制文本：优先用剪贴板 API，不可用时（非安全上下文、旧浏览器）退回选中文本让用户手动复制。 */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * 附件「单独分享」：给这份文件生成一条可以单独发给客户的链接，文件在公开追溯页照常显示。
 * 链接页在线预览；是否提供下载由附件的「允许下载」决定。
 * publicPage：在公开追溯页上使用（连点预览标题三下调出）。不需要登录，凭据是这家企业的分享密码
 * （企业管理员在「成员与企业 → 企业资料」里设置）：输入密码后才能生成或查看链接；企业没设置分享密码时不允许分享。
 * 管理后台里的分享设置（publicPage=false）由登录成员直接操作，不需要密码。
 * 密码只保存在弹窗内存里，随每次设置请求提交，由服务端校验。
 */
export default function AttachmentShareModal({ item, productId, onChange, onClose, publicPage = false }) {
  // loading 读取中 / notSet 企业未设置分享密码（仅公开页）/ password 需要输入分享密码 / ready 可以设置 / failed 读取失败（无权限等）
  const [step, setStep] = useState('loading');
  const [shareEnabled, setShareEnabled] = useState(Boolean(item?.shareEnabled || item?.sharePath));
  const [sharePath, setSharePath] = useState(item?.sharePath || null);
  const [saving, setSaving] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [passwordInput, setPasswordInput] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  // 输入过的分享密码：之后开关分享时一并提交给服务端校验
  const passwordRef = useRef('');

  // 打开弹窗时读取分享设置：是否需要分享密码（仅公开页）、现有的分享链接
  const attachmentId = item?.id;
  // 公开页走不需要登录的公开接口；管理后台走登录接口
  const base = publicPage ? `/public/products/${productId}/attachments/${attachmentId}/share` : `/products/${productId}/attachments/${attachmentId}/share`;
  useEffect(() => {
    if (!attachmentId || !productId) return undefined;
    let cancelled = false;
    setStep('loading'); setErrorMessage(''); setPasswordInput(''); passwordRef.current = '';
    api.get(base, { silent: true })
      .then((data) => {
        if (cancelled) return;
        setSharePath(data.sharePath || null);
        setShareEnabled(Boolean(data.shareEnabled));
        // 公开页上企业没设置分享密码：不允许分享，只显示提示
        setStep(data.passwordMissing ? 'notSet' : data.passwordRequired ? 'password' : 'ready');
      })
      .catch((error) => {
        if (cancelled) return;
        setErrorMessage(error.friendlyMessage || '无法读取分享设置，请稍后重试');
        setStep('failed');
      });
    return () => { cancelled = true; };
  }, [base, productId, attachmentId]);

  // 附件列表刷新后（onChange）用列表里的最新状态覆盖：有链接就显示链接
  useEffect(() => {
    if (!item || item.id !== attachmentId) return;
    setShareEnabled(Boolean(item.shareEnabled ?? item.sharePath));
    if (item.sharePath) setSharePath(item.sharePath);
  }, [attachmentId, item]);

  if (!item) return null;
  const url = sharePath ? `${window.location.origin}${sharePath}` : '';
  const downloadable = item.downloadable === undefined ? false : Boolean(Number(item.downloadable));

  const unlock = async () => {
    if (!passwordInput) { message.warning('请输入企业分享密码'); return; }
    setUnlocking(true);
    try {
      const data = await api.post(`${base}/unlock`, { password: passwordInput }, { silent: true });
      passwordRef.current = passwordInput;
      setPasswordInput('');
      setSharePath(data.sharePath || null);
      setShareEnabled(Boolean(data.shareEnabled));
      setErrorMessage('');
      setStep('ready');
    } catch (error) {
      // 不关弹窗：显示服务端的具体原因（密码不正确 / 尝试次数过多）
      setErrorMessage(error.friendlyMessage || '分享密码不正确');
    } finally {
      setUnlocking(false);
    }
  };
  const toggle = async (checked) => {
    setSaving(true);
    try {
      const result = await api.put(base, {
        enabled: checked,
        // 公开页：输入过的分享密码一并提交校验
        ...(publicPage && passwordRef.current ? { password: passwordRef.current } : {}),
      });
      setSharePath(result.sharePath || null);
      setShareEnabled(checked);
      message.success(result.message);
      onChange();
    } catch {
      // 接口封装已提示错误
    } finally {
      setSaving(false);
    }
  };
  const copy = async () => {
    const ok = await copyText(url);
    if (ok) message.success('链接已复制');
    else message.warning('当前浏览器无法自动复制，请手动选中链接复制');
  };

  return (
    <Modal
      open
      title="单独分享"
      onCancel={onClose}
      footer={<Button onClick={onClose}>关闭</Button>}
      width="min(640px, 94vw)"
      destroyOnHidden
    >
      {step === 'loading' && <div className="attachment-share-loading"><Spin /> 正在读取分享设置…</div>}
      {step === 'failed' && <Alert type="error" showIcon message="无法打开分享设置" description={errorMessage} />}
      {step === 'notSet' && (
        <Alert
          type="warning"
          showIcon
          message="企业尚未设置分享密码，暂不能在公开页单独分享"
          description={<span>请企业管理员在「成员与企业 → 企业资料」里设置分享密码；设置后在这里输入密码，即可单独分享。{shareEnabled ? '这份文件已有分享链接，可在管理后台查看或关闭。' : ''}</span>}
        />
      )}
      {step === 'password' && (
        <div className="attachment-share-lock">
          <p><LockOutlined /> 这家企业已设置分享密码。输入企业分享密码后，才能在公开页生成或查看这份文件的分享链接。</p>
          <Space.Compact className="attachment-share-lock-input">
            <Input.Password
              value={passwordInput}
              onChange={(event) => { setPasswordInput(event.target.value); setErrorMessage(''); }}
              placeholder="企业分享密码"
              maxLength={32}
              autoFocus
              onPressEnter={unlock}
            />
            <Button type="primary" loading={unlocking} onClick={unlock}>确定</Button>
          </Space.Compact>
          {errorMessage && <div className="field-error">{errorMessage}</div>}
          <div className="form-hint">不知道密码请联系企业管理员，密码在「成员与企业 → 企业资料」里设置。</div>
        </div>
      )}
      {step === 'ready' && <>
        <Space align="start" size={12} className="attachment-share-toggle">
          <Switch checked={shareEnabled} loading={saving} onChange={toggle} />
          <div>
            <b>通过链接单独分享这份文件</b>
            <div className="form-hint">开启后会生成一条分享链接，可以单独发给客户查看；这份文件在公开追溯页照常显示，不受影响。{downloadable ? '由于这份文件已设置允许下载，访客打开分享链接后也可以下载。' : '这份文件是「仅在线预览」，访客打开链接后只能在线预览，不能下载。'}</div>
          </div>
        </Space>
        {shareEnabled ? (
          <div className="attachment-share-link">
            <Input readOnly value={url} prefix={<LinkOutlined />} onFocus={(event) => event.target.select()} />
            <Button icon={<CopyOutlined />} onClick={copy}>复制链接</Button>
            <Button icon={<ExportOutlined />} href={url} target="_blank" rel="noreferrer">打开</Button>
          </div>
        ) : (
          <Alert type="info" showIcon message="还没有分享链接" description="打开上方开关即可生成。关闭后链接立即失效，再次开启会生成新的链接。" />
        )}
        <Typography.Text type="secondary" className="attachment-share-note">
          链接本身就是访问凭据，请只发给需要的人。删除这份附件、关闭单独分享或企业会员到期后，链接失效。
        </Typography.Text>
      </>}
    </Modal>
  );
}
