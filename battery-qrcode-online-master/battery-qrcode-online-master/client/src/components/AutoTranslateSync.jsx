import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Form } from 'antd';
import { TranslationOutlined } from '@ant-design/icons';
import api from '../api';
import {
  AUTO_TRANSLATE_IMMEDIATE_TARGETS, applyAutomaticTranslations, clearTranslationFields,
  hasTranslatableContent, isAutoTranslatableField, pickProductTranslatableSource,
} from '../../../shared/autoTranslate.js';
import { TRANSLATABLE_FIELDS } from '../../../shared/languages.js';

const POLL_INTERVAL_MS = 1000;
const MAX_POLLS = 1800;
const NO_SAVE = { id: 0, fields: {}, changed: [] };

const delay = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** 还没有英文展示名的附件：保存时与产品字段一起翻译。只上传了附件、没改任何中文内容时也要翻译，不能因为「没有改动的字段」跳过。 */
const untranslatedAttachments = (list) => (Array.isArray(list) ? list : [])
  .filter((item) => item.id > 0 && !String(item.displayNameEn || '').trim())
  .map((item) => ({ id: Number(item.id), displayName: String(item.displayName || item.originalName || '').trim() }))
  .filter((item) => item.displayName);

/** 只在点击「保存产品」按钮后翻译英文，且只翻译本次改动的字段；其余语言由后台增量任务按同样字段补齐。 */
export default function AutoTranslateSync({ ready, productId, saveSignal = NO_SAVE, attachments = [], onAttachmentsTranslated, onSynced }) {
  const form = Form.useFormInstance();
  const values = Form.useWatch([], form) || {};
  const source = pickProductTranslatableSource(values);
  const sourceRef = useRef(source);
  sourceRef.current = source;
  const attachmentsRef = useRef(attachments);
  attachmentsRef.current = attachments;
  const saveId = Number(saveSignal?.id || 0);
  const lastSaveRef = useRef(0);
  const pendingRef = useRef(new Set());
  const pendingSourceRef = useRef({});
  const versionRef = useRef(0);
  const runningRef = useRef(false);
  const timerRef = useRef(null);
  const disposedRef = useRef(false);
  const runRef = useRef(null);
  const [status, setStatus] = useState('idle');
  const [progress, setProgress] = useState({ done: 0, total: AUTO_TRANSLATE_IMMEDIATE_TARGETS.length });
  const [queuePosition, setQueuePosition] = useState(0);

  const schedule = useCallback((wait = 0) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      void runRef.current?.();
    }, wait);
  }, []);

  const run = useCallback(async () => {
    if (runningRef.current || disposedRef.current || !ready) return;
    const fields = {};
    for (const field of pendingRef.current) {
      const value = Object.hasOwn(pendingSourceRef.current, field)
        ? pendingSourceRef.current[field]
        : sourceRef.current[field];
      if (value != null) fields[field] = value;
    }
    const fieldNames = Object.keys(fields);
    const attachmentItems = untranslatedAttachments(attachmentsRef.current);
    // 没有改动的中文字段、也没有待翻译的附件文件名：本次保存不需要翻译
    if (!fieldNames.length && !attachmentItems.length) return;
    fieldNames.forEach((field) => {
      pendingRef.current.delete(field);
      delete pendingSourceRef.current[field];
    });
    const runVersion = versionRef.current;
    const requeue = () => fieldNames.forEach((field) => {
      pendingRef.current.add(field);
      // 翻译期间又有新编辑时保留更新后的快照，不能用本轮旧值覆盖。
      if (!Object.hasOwn(pendingSourceRef.current, field)) pendingSourceRef.current[field] = fields[field];
    });
    runningRef.current = true;
    setStatus('queued');
    setQueuePosition(0);
    setProgress({ done: 0, total: AUTO_TRANSLATE_IMMEDIATE_TARGETS.length });
    let failed = false;
    try {
      const created = await api.post('/products/translate', {
        fields,
        targetLanguages: AUTO_TRANSLATE_IMMEDIATE_TARGETS,
        existing: form.getFieldValue('translations') || {},
        overwrite: true,
        productId,
        attachments: attachmentItems,
      }, { silent: true });
      let task = null;
      for (let round = 0; round < MAX_POLLS; round += 1) {
        await delay(POLL_INTERVAL_MS);
        task = await api.get(`/products/translate/${created.taskId}`, { silent: true });
        if (disposedRef.current || runVersion !== versionRef.current) break;
        setProgress(task.progress || { done: 0, total: AUTO_TRANSLATE_IMMEDIATE_TARGETS.length });
        if (task.status === 'queued') {
          setStatus('queued');
          setQueuePosition(Number(task.queuePosition || 0));
        } else if (task.status === 'running') {
          setStatus('running');
          setQueuePosition(0);
        }
        if (task.status === 'done' || task.status === 'failed') break;
      }
      if (runVersion !== versionRef.current || disposedRef.current) {
        requeue();
        return;
      }
      if (task?.status === 'failed') throw new Error(task.error || '翻译失败');
      if (task?.status !== 'done') throw new Error('翻译超时，请继续编辑以重试');
      const merged = applyAutomaticTranslations(
        form.getFieldValue('translations') || {}, task.translations || {}, fieldNames, AUTO_TRANSLATE_IMMEDIATE_TARGETS,
      );
      form.setFieldValue('translations', merged);
      const attachmentNames = task.attachmentTranslations?.en;
      if (attachmentNames && Object.keys(attachmentNames).length) await onAttachmentsTranslated?.(attachmentNames);
      await onSynced?.();
      setStatus(task.warnings?.length ? 'warning' : 'success');
    } catch (error) {
      const stale = disposedRef.current || runVersion !== versionRef.current;
      failed = !stale;
      requeue();
      if (!stale) {
        setStatus('error');
        console.warn('保存后的英文翻译失败', error?.friendlyMessage || error?.message || error);
      }
    } finally {
      runningRef.current = false;
      if (!disposedRef.current && pendingRef.current.size && !failed) schedule(0);
    }
  }, [ready, form, productId, onAttachmentsTranslated, onSynced, schedule]);
  runRef.current = run;

  useEffect(() => {
    disposedRef.current = false;
    return () => {
      disposedRef.current = true;
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  // 编辑内容变化不触发翻译；只有保存按钮递增 saveId 时，按当前中文快照翻译一次。
  useEffect(() => {
    if (!ready) {
      lastSaveRef.current = saveId;
      pendingRef.current.clear();
      pendingSourceRef.current = {};
      versionRef.current += 1;
      if (timerRef.current) clearTimeout(timerRef.current);
      setStatus('idle');
      return;
    }
    if (saveId <= 0 || lastSaveRef.current === saveId) return;
    lastSaveRef.current = saveId;
    // 保存信号自带本次中文快照，避免依赖 Form.useWatch 与 setState 的更新先后。
    const snapshot = { ...sourceRef.current, ...(saveSignal?.fields || {}) };
    const changedFields = (saveSignal?.changed || TRANSLATABLE_FIELDS)
      .filter((field) => TRANSLATABLE_FIELDS.includes(field));
    const cleared = [...(saveSignal?.cleared || [])];
    for (const field of changedFields) {
      const value = snapshot[field];
      // 普通批次号、具体日期不翻译：由说明文字改回编码或日期时沿用 cleared 里的清理，这里不发起翻译
      if (!isAutoTranslatableField(field, value)) continue;
      if (hasTranslatableContent(value)) {
        pendingRef.current.add(field);
        pendingSourceRef.current[field] = value;
      } else {
        pendingRef.current.delete(field);
        delete pendingSourceRef.current[field];
        cleared.push(field);
      }
    }
    // 只清空了字段（没有任何待翻译内容）时：直接删掉各语言旧译文，不需要调用翻译
    if (cleared.length) {
      form.setFieldValue('translations', clearTranslationFields(form.getFieldValue('translations') || {}, cleared));
    }
    if (!pendingRef.current.size && !untranslatedAttachments(attachments).length) return;
    versionRef.current += 1;
    schedule();
  }, [ready, saveId, saveSignal, form, schedule]);

  const text = status === 'queued'
    ? `英文翻译排队中${queuePosition ? `（第 ${queuePosition} 位）` : ''}`
    : status === 'running'
      ? `正在翻译英文 ${progress.done}/${progress.total}`
      : status === 'success' ? '英文已同步，首次发布会自动翻译其余语言'
        : status === 'warning' ? '英文未译出，其他语言暂以中文兜底'
          : status === 'error' ? '英文翻译失败，后台会自动补齐'
            : '保存后翻译英文，首次发布会自动翻译其余语言';
  return <span className={`auto-translate-status is-${status}`} role="status"><TranslationOutlined />{text}</span>;
}
